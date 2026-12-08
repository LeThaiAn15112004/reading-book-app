package expo.modules.readmate.audioplayer

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.UUID

/** Thrown to JS with a stable `code` (contract host-read-aloud: NO_SESSION, INVALID_ARGUMENT, ENGINE_UNAVAILABLE). */
class ReadAloudException(val code: String, message: String) : Exception(message)

/** What `readAloud.start` carries, already validated by the host. */
data class ReadAloudStartOptions(
  val bookId: String,
  val voiceDefault: Boolean,
  val rate: Double,
  val items: List<ReadAloudItem>,
  val endOfBook: Boolean,
  val title: String,
  val author: String?,
  val hasCover: Boolean,
  val labels: Map<String, String>,
)

/**
 * Read Aloud on the phone (spec 020-6, research R1 / R3 / R5 / R6): the ONE read-aloud session of the app, speaking a
 * native queue of sentences with Android's own `TextToSpeech`, so reading goes on while the WebView is suspended. Main
 * thread only (engine callbacks are posted to it). Events go to the module (`onReadAloudEvent`); the WebView resyncs with
 * `state` when it comes back, so a dropped event is never a problem.
 *
 * Speaking: the current item with `QUEUE_FLUSH`, the next one pre-queued with `QUEUE_ADD` (same language only) so there is
 * no gap. Android TTS cannot pause: a pause stops and keeps the last word reached (`onRangeStart`, API 26+; below that
 * the sentence restarts), and resume re-speaks from that word. Every stop bumps `generation`; callbacks of an older
 * generation are ignored.
 *
 * The system side (media session + notification over [ReadAloudPlayer], audio focus and becoming noisy through
 * [ReadAloudFocus], the audiobook session set aside meanwhile, the wake lock) is [ReadAloudSessionGlue]'s: this object
 * calls it on open / close / every state change, and it calls back `systemPlay` / `systemPause` / `systemStop`.
 */
object ReadAloudController {
  private val handler = Handler(Looper.getMainLooper())

  /** Set by the module while it is alive. */
  var listener: ((Map<String, Any?>) -> Unit)? = null

  /** Called on every change the media session must show (status, chapter); set by the session glue. */
  internal var onSessionChanged: (() -> Unit)? = null

  private var context: Context? = null
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private val readyWaiters = mutableListOf<(Boolean) -> Unit>()

  internal var session: Session? = null
    private set
  private var generation = 0
  private var appliedLang: String? = null

  internal class Session(
    val sessionId: String,
    val bookId: String,
    val queue: ReadAloudQueue,
    var rate: Double,
    val voiceDefault: Boolean,
    val title: String,
    val author: String?,
    val hasCover: Boolean,
    val labels: Map<String, String>,
    /** `starting` · `playing` · `paused`. */
    var status: String = "starting",
    var pauseReason: String? = null,
    /** Start of the last word reached in the current item. */
    var wordOffset: Int = 0,
    /** Offset in the current item's text where the utterance being spoken starts (a resume speaks a suffix). */
    var spokenBase: Int = 0,
    /** Key of the item pre-queued after the current one, or null. */
    var queuedAhead: String? = null,
    var chapterTitle: String? = null,
    val warnedLangs: MutableSet<String> = mutableSetOf(),
    var needTextSent: Boolean = false,
  )

  // ---- engine ----

  /** Initialises the engine once (SC-008: called when the Tools panel opens); `done(true)` when it can speak. */
  fun prepare(ctx: Context, done: (Boolean) -> Unit) {
    context = ctx.applicationContext
    if (ttsReady && tts != null) return done(true)
    readyWaiters.add(done)
    if (tts != null) return
    tts = TextToSpeech(ctx.applicationContext) { status ->
      handler.post {
        ttsReady = status == TextToSpeech.SUCCESS
        val engine = tts
        if (ttsReady && engine != null) configure(engine) else tts = null.also { engine?.shutdown() }
        val waiters = readyWaiters.toList()
        readyWaiters.clear()
        waiters.forEach { it(ttsReady) }
      }
    }
  }

  private fun configure(engine: TextToSpeech) {
    // Research R7: media usage (the volume keys are the media volume), speech content.
    engine.setAudioAttributes(
      android.media.AudioAttributes.Builder()
        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
        .build(),
    )
    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(utteranceId: String) {
        handler.post { onUtteranceStart(utteranceId) }
      }

      override fun onDone(utteranceId: String) {
        handler.post { onUtteranceDone(utteranceId) }
      }

      override fun onRangeStart(utteranceId: String, start: Int, end: Int, frame: Int) {
        handler.post { onUtteranceRange(utteranceId, start) }
      }

      @Deprecated("Deprecated in Java")
      override fun onError(utteranceId: String) {
        handler.post { onUtteranceError(utteranceId, "TTS_ERROR") }
      }

      override fun onError(utteranceId: String, errorCode: Int) {
        handler.post { onUtteranceError(utteranceId, "TTS_ERROR_$errorCode") }
      }
    })
  }

  /** `available` (any region of the language counts), `missingData` (listed, not downloaded) or `notSupported`. */
  fun checkVoice(lang: String): String {
    val engine = tts ?: return "notSupported"
    return when (engine.isLanguageAvailable(Locale.forLanguageTag(lang))) {
      TextToSpeech.LANG_AVAILABLE, TextToSpeech.LANG_COUNTRY_AVAILABLE, TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE -> "available"
      TextToSpeech.LANG_MISSING_DATA -> "missingData"
      else -> "notSupported"
    }
  }

  /** The phone's text-to-speech settings; false when no screen for them could be opened. */
  fun openVoiceSettings(ctx: Context): Boolean {
    for (action in listOf("com.android.settings.TTS_SETTINGS", TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)) {
      try {
        ctx.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return true
      } catch (_: Exception) {
        // Not on this phone: try the next screen.
      }
    }
    return false
  }

  // ---- requests (main thread) ----

  fun start(ctx: Context, options: ReadAloudStartOptions, done: (Result<String>) -> Unit) {
    prepare(ctx) { ready ->
      if (!ready) {
        done(Result.failure(ReadAloudException("ENGINE_UNAVAILABLE", "This phone has no text-to-speech engine")))
        return@prepare
      }
      val queue = try {
        ReadAloudQueue(options.items, options.endOfBook)
      } catch (error: IllegalArgumentException) {
        done(Result.failure(ReadAloudException("INVALID_ARGUMENT", error.message ?: "Too much text")))
        return@prepare
      }
      session?.let { endSession("replaced") }
      val next = Session(
        sessionId = UUID.randomUUID().toString(),
        bookId = options.bookId,
        queue = queue,
        rate = options.rate,
        voiceDefault = options.voiceDefault,
        title = options.title,
        author = options.author,
        hasCover = options.hasCover,
        labels = options.labels,
        chapterTitle = options.items.firstOrNull()?.chapterTitle,
      )
      session = next
      appliedLang = null
      ReadAloudSessionGlue.open(ctx.applicationContext, next)
      done(Result.success(next.sessionId))
      emitState()
      if (!ReadAloudSessionGlue.requestFocus()) {
        pauseWith("focusLost")
        return@prepare
      }
      speakCurrent(0)
    }
  }

  fun append(sessionId: String, items: List<ReadAloudItem>, endOfBook: Boolean): Int {
    val s = requireSession(sessionId)
    try {
      s.queue.append(items, endOfBook)
    } catch (error: IllegalArgumentException) {
      throw ReadAloudException("INVALID_ARGUMENT", error.message ?: "Too much text")
    }
    s.needTextSent = false
    if (s.status == "paused" && s.pauseReason == "waitingForText") {
      resumeSpeaking(s)
    } else if (s.status == "playing" && s.queuedAhead == null) {
      queueAhead(s)
    }
    return s.queue.queuedCharsAfterCurrent()
  }

  fun restart(sessionId: String, items: List<ReadAloudItem>, endOfBook: Boolean, play: Boolean): Int {
    val s = requireSession(sessionId)
    try {
      s.queue.restart(items, endOfBook)
    } catch (error: IllegalArgumentException) {
      throw ReadAloudException("INVALID_ARGUMENT", error.message ?: "Too much text")
    }
    silence()
    s.wordOffset = 0
    s.needTextSent = false
    if (play) {
      s.status = "playing"
      s.pauseReason = null
      emitState()
      if (ReadAloudSessionGlue.requestFocus()) speakCurrent(0) else pauseWith("focusLost")
    } else {
      s.status = "paused"
      s.pauseReason = "user"
      // A restart by the reader replaces a `ducked` pause too: nothing resumes by itself, so focus is given back.
      ReadAloudSessionGlue.abandonFocus()
      emitState()
    }
    return s.queue.queuedCharsAfterCurrent()
  }

  fun pause(sessionId: String) {
    requireSession(sessionId)
    pauseWith("user")
  }

  fun resume(sessionId: String) {
    val s = requireSession(sessionId)
    if (s.status != "paused") return
    resumeSpeaking(s)
  }

  fun setRate(sessionId: String, rate: Double) {
    applyRate(requireSession(sessionId), rate)
  }

  private fun applyRate(s: Session, rate: Double) {
    s.rate = rate
    if (s.status == "playing") {
      silence()
      speakCurrent(s.wordOffset)
    }
    // The notification's speed icon follows.
    onSessionChanged?.invoke()
  }

  fun stop(sessionId: String) {
    requireSession(sessionId)
    endSession("stopped")
  }

  fun state(): Map<String, Any?>? {
    val s = session ?: return null
    return mapOf(
      "sessionId" to s.sessionId,
      "bookId" to s.bookId,
      "status" to s.status,
      "pauseReason" to s.pauseReason,
      "currentKey" to s.queue.current()?.key,
      "rate" to s.rate,
      "queuedChars" to s.queue.queuedCharsAfterCurrent(),
      "endOfBook" to s.queue.endOfBook,
    )
  }

  fun isActive(): Boolean = session != null

  // ---- called by the session glue (notification, headset, focus) ----

  internal fun systemPlay() {
    val s = session ?: return
    if (s.status == "paused") resumeSpeaking(s)
  }

  internal fun systemPause(reason: String) = pauseWith(reason)

  /** The notification's speed button: the next step, applied at once; the WebView shows and remembers it (`rate`). */
  internal fun systemCycleRate() {
    val s = session ?: return
    val rate = ReadAloudRates.next(s.rate)
    applyRate(s, rate)
    emit("rate", mapOf("rate" to rate))
  }

  internal fun systemStop(reason: String) {
    if (session != null) endSession(reason)
  }

  /** The app was swiped from the recent apps: keep reading if it reads (as spec 022's audiobook), otherwise end. */
  internal fun onTaskRemoved(): Boolean {
    if (session == null) return false
    if (isPlayingOrStarting() || isWaiting()) return true
    endSession("stopped")
    return false
  }

  /** The service is going away (app removed, process ending): end the session cleanly. */
  internal fun onServiceDestroyed() {
    if (session != null) endSession("stopped")
  }

  // ---- internals ----

  private fun resumeSpeaking(s: Session) {
    if (s.queue.isDrained()) {
      pauseWith("waitingForText")
      return
    }
    if (!ReadAloudSessionGlue.requestFocus()) {
      pauseWith("focusLost")
      return
    }
    s.status = "playing"
    s.pauseReason = null
    emitState()
    speakCurrent(s.wordOffset)
  }

  private fun pauseWith(reason: String) {
    val s = session ?: return
    if (s.status == "paused") {
      // A lasting reason replaces a `ducked` one (a call during a chime, the reader's pause), never the other way round;
      // focus kept for the `ducked` resume is then given back.
      if (s.pauseReason == "ducked" && reason != "ducked") {
        s.pauseReason = reason
        ReadAloudSessionGlue.abandonFocus()
      }
      emitState()
      return
    }
    silence()
    s.status = "paused"
    s.pauseReason = reason
    if (reason != "ducked") ReadAloudSessionGlue.abandonFocus()
    emitState()
  }

  /** Stops the engine and forgets what it had queued; callbacks of what was speaking are ignored from now on. */
  private fun silence() {
    generation++
    session?.queuedAhead = null
    tts?.stop()
  }

  private fun speakCurrent(fromOffset: Int) {
    val s = session ?: return
    val engine = tts ?: return endSession("error", "ENGINE_UNAVAILABLE")
    val item = s.queue.current()
    if (item == null) {
      if (s.queue.endOfBook) endSession("endOfBook") else pauseWith("waitingForText")
      return
    }
    applyVoice(engine, s, item.lang)
    engine.setSpeechRate(s.rate.toFloat())
    val base = ReadAloudQueue.wordStart(item.text, fromOffset)
    s.spokenBase = base
    s.wordOffset = base
    val text = item.text.substring(base)
    s.queuedAhead = null
    engine.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), utteranceId(item.key))
    queueAhead(s)
  }

  /** Pre-queues the next item when it is in the same language (a language switch needs `setLanguage` first). */
  private fun queueAhead(s: Session) {
    val engine = tts ?: return
    val current = s.queue.current() ?: return
    val next = s.queue.next() ?: return
    if (next.lang != current.lang) return
    engine.speak(next.text, TextToSpeech.QUEUE_ADD, Bundle(), utteranceId(next.key))
    s.queuedAhead = next.key
  }

  private fun applyVoice(engine: TextToSpeech, s: Session, lang: String) {
    if (lang == appliedLang) return
    appliedLang = lang
    if (!s.voiceDefault) {
      val result = engine.setLanguage(Locale.forLanguageTag(lang))
      if (result >= TextToSpeech.LANG_AVAILABLE) return
      // FR-019 / research R6: a later section in a language with no voice goes on in the default voice; said once.
      if (s.warnedLangs.add(lang)) emit("voiceFallback", mapOf("lang" to lang))
    }
    engine.defaultVoice?.let { engine.voice = it }
  }

  private fun utteranceId(key: String) = "$generation|$key"

  /** The key of a live utterance id, or null for one of an older generation. */
  private fun liveKey(utteranceId: String): String? {
    val bar = utteranceId.indexOf('|')
    if (bar < 0 || utteranceId.substring(0, bar) != generation.toString()) return null
    return utteranceId.substring(bar + 1)
  }

  private fun onUtteranceStart(utteranceId: String) {
    val s = session ?: return
    val key = liveKey(utteranceId) ?: return
    if (s.queue.current()?.key != key) return
    if (s.status == "starting") {
      s.status = "playing"
      emitState()
    }
    val chapter = s.queue.current()?.chapterTitle
    if (chapter != null && chapter != s.chapterTitle) {
      s.chapterTitle = chapter
      onSessionChanged?.invoke()
    }
    emit("itemStarted", mapOf("key" to key))
  }

  private fun onUtteranceRange(utteranceId: String, start: Int) {
    val s = session ?: return
    val key = liveKey(utteranceId) ?: return
    if (s.queue.current()?.key == key) s.wordOffset = s.spokenBase + start
  }

  private fun onUtteranceDone(utteranceId: String) {
    val s = session ?: return
    val key = liveKey(utteranceId) ?: return
    if (s.queue.current()?.key != key || s.status == "paused") return
    val wasQueuedAhead = s.queuedAhead
    val next = s.queue.advance()
    s.wordOffset = 0
    s.spokenBase = 0
    if (!s.needTextSent && s.queue.needsText(LOW_WATER_CHARS)) {
      s.needTextSent = true
      emit("needText", mapOf("queuedChars" to s.queue.queuedCharsAfterCurrent()))
    }
    when {
      next == null -> if (s.queue.endOfBook) endSession("endOfBook") else pauseWith("waitingForText")
      wasQueuedAhead == next.key -> {
        // Already speaking (pre-queued): queue the one after it.
        s.queuedAhead = null
        queueAhead(s)
      }
      else -> speakCurrent(0)
    }
  }

  private fun onUtteranceError(utteranceId: String, code: String) {
    if (session == null || liveKey(utteranceId) == null) return
    endSession("error", code)
  }

  private fun endSession(reason: String, code: String? = null) {
    val s = session ?: return
    silence()
    session = null
    appliedLang = null
    // A replacement keeps the service and the audiobook set aside: the new session is published right after.
    ReadAloudSessionGlue.close(final = reason != "replaced")
    val body = mutableMapOf<String, Any?>("sessionId" to s.sessionId, "type" to "ended", "reason" to reason)
    if (code != null) body["code"] = code
    listener?.invoke(body)
  }

  private fun requireSession(sessionId: String): Session {
    val s = session
    if (s == null || s.sessionId != sessionId) throw ReadAloudException("NO_SESSION", "No such read-aloud session")
    return s
  }

  private fun emitState() {
    val s = session ?: return
    onSessionChanged?.invoke()
    emit("state", mapOf("status" to s.status, "pauseReason" to s.pauseReason))
  }

  private fun emit(type: String, body: Map<String, Any?>) {
    val s = session ?: return
    listener?.invoke(mapOf("sessionId" to s.sessionId, "type" to type) + body)
  }

  /** core `READ_ALOUD_LOW_WATER_CHARS`. */
  private const val LOW_WATER_CHARS = 10_000

  internal fun isPlayingOrStarting(): Boolean = session?.status.let { it == "playing" || it == "starting" }

  internal fun isWaiting(): Boolean = session?.let { it.status == "starting" || it.pauseReason == "waitingForText" } ?: false
}
