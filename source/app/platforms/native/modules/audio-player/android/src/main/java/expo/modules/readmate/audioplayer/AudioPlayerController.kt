@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaSession
import com.google.common.collect.ImmutableList
import java.io.File
import java.util.UUID

/** Thrown to JS with a stable `code` (contract host-audio-service: NOT_FOUND, NO_SESSION, …). */
class AudioPlayerException(val code: String, message: String) : Exception(message)

/** What `audio.open` carries, already validated by the host. */
data class OpenOptions(
  val bookId: String,
  /** Spec 026: a chapter file of a multi-chapter audiobook (validated basename); null = `books/{id}/file`. */
  val trackFile: String? = null,
  val startSeconds: Double,
  val playbackRate: Double,
  val volume: Double,
  val muted: Boolean,
  val skipBackSeconds: Double,
  val skipForwardSeconds: Double,
  val title: String,
  val author: String?,
  val hasCover: Boolean,
  val chapters: List<ChapterMark>,
)

/**
 * The ONE listening session of the app (spec 022 data-model "Listening session"): an ExoPlayer and its media session,
 * owned here (process-wide, main thread only) and published by [AudioPlayerService]. It survives a WebView reload, so the
 * WebView can attach to it again (research R11). State machine: none → opening → ready ⇄ playing → ended, error. Writes the
 * progress checkpoint (R3), runs the sleep timer (R4) and sends events to the module (`time` only in the foreground, R5).
 *
 * Spec 020-6 (research R8): while Read Aloud is on, this session is taken out of [AudioPlayerService]
 * ([suspendSessionForReadAloud]) and put back when it ends ([restoreSessionAfterReadAloud]), so only one media
 * notification shows; the player, its position and the session stay. The service is stopped here only when Read Aloud
 * does not use it either.
 */
object AudioPlayerController {
  private val handler = Handler(Looper.getMainLooper())
  private const val TICK_MS = 250L

  /** Set by the module while it is alive; events are dropped when there is none (the WebView resyncs with `state`). */
  var listener: ((Map<String, Any?>) -> Unit)? = null

  var mediaSession: MediaSession? = null
    private set

  private var context: Context? = null
  private var player: ExoPlayer? = null
  private var session: Session? = null
  private var checkpoint: CheckpointWriter? = null
  private val sleep = SleepTimer()
  private var ticking = false
  private var lastEmitted: List<Any?>? = null
  private var lastChapterTitle: String? = null
  /** Spec 020-6: Read Aloud holds the media service; this session stays unpublished until it ends. */
  private var suspendedForReadAloud = false

  private class Session(
    val sessionId: String,
    val bookId: String,
    val trackFile: String?,
    var skipBackSeconds: Double,
    var skipForwardSeconds: Double,
    var title: String,
    var author: String?,
    var hasCover: Boolean,
    var chapters: List<ChapterMark>,
    var volume: Double,
    var muted: Boolean,
    var labels: Map<String, String>,
    var prepared: Boolean = false,
    var failed: Boolean = false,
    /** Spec 026: whether the WebView has a chapter file before / after this one (system next / previous). */
    var hasPreviousTrack: Boolean = false,
    var hasNextTrack: Boolean = false,
  )

  // ---- requests (main thread) ----

  fun open(ctx: Context, options: OpenOptions): Map<String, Any?> {
    val app = ctx.applicationContext
    context = app
    val current = session
    if (current != null && current.bookId == options.bookId && current.trackFile == options.trackFile) {
      return mapOf("sessionId" to current.sessionId, "durationSeconds" to durationSeconds(), "attached" to true, "snapshot" to snapshot())
    }
    val file = if (options.trackFile != null) trackFile(app, options.bookId, options.trackFile) else bookFile(app, options.bookId)
    if (!file.isFile) throw AudioPlayerException("NOT_FOUND", "The book's audio file is missing")
    // Spec 026: another chapter of the book already loaded — swap the file on the SAME player and media session (no
    // release, no service restart: the chapter-to-chapter gap was ≈ 5 s on an emulator when everything was rebuilt).
    val exoNow = player
    if (current != null && exoNow != null && current.bookId == options.bookId && options.trackFile != null) {
      return swapTrack(app, exoNow, current, options, file)
    }
    if (current != null) endSession("replaced")

    checkpoint = CheckpointWriter(File(app.filesDir, CheckpointWriter.FILE_NAME))
    sleep.cancel()
    val next = Session(
      sessionId = UUID.randomUUID().toString(),
      bookId = options.bookId,
      trackFile = options.trackFile,
      skipBackSeconds = options.skipBackSeconds,
      skipForwardSeconds = options.skipForwardSeconds,
      title = options.title,
      author = options.author,
      hasCover = options.hasCover,
      chapters = options.chapters,
      volume = options.volume,
      muted = options.muted,
      labels = emptyMap(),
    )
    session = next
    val exo = buildPlayer(app)
    player = exo
    exo.setPlaybackParameters(PlaybackParameters(options.playbackRate.toFloat(), 1f))
    exo.volume = if (options.muted) 0f else options.volume.toFloat()
    lastChapterTitle = SkipMapping.chapterTitleAt(next.chapters, options.startSeconds)
    exo.setMediaItem(mediaItem(app, next, file, lastChapterTitle), (options.startSeconds * 1000).toLong())
    exo.prepare()
    exo.playWhenReady = false

    val forwarding = SkipForwardingPlayer(
      exo,
      skipBackSeconds = { session?.skipBackSeconds ?: 15.0 },
      skipForwardSeconds = { session?.skipForwardSeconds ?: 30.0 },
      onSystemStop = { handler.post { endSession("dismissed") } },
      trackCommand = { command -> trackCommand(command) },
    )
    val builder = MediaSession.Builder(app, forwarding).setId("readmate-audio-${next.sessionId}")
    launchIntent(app)?.let { builder.setSessionActivity(it) }
    val media = builder.build()
    media.setMediaButtonPreferences(buttons(next))
    mediaSession = media
    startService(app, media)
    lastEmitted = null
    return mapOf("sessionId" to next.sessionId, "durationSeconds" to null, "attached" to false, "snapshot" to snapshot())
  }

  /**
   * Spec 026: a new session (new id — the previous element's late events and its `close` no longer match) on the same
   * ExoPlayer and MediaSession, playing [file] from `startSeconds`. Labels, skip lengths, volume and the service carry over.
   */
  private fun swapTrack(app: Context, exo: ExoPlayer, current: Session, options: OpenOptions, file: File): Map<String, Any?> {
    writeCheckpoint()
    sleep.cancel()
    val next = Session(
      sessionId = UUID.randomUUID().toString(),
      bookId = options.bookId,
      trackFile = options.trackFile,
      skipBackSeconds = options.skipBackSeconds,
      skipForwardSeconds = options.skipForwardSeconds,
      title = options.title.ifEmpty { current.title },
      author = options.author ?: current.author,
      hasCover = options.hasCover || current.hasCover,
      chapters = options.chapters,
      volume = options.volume,
      muted = options.muted,
      labels = current.labels,
    )
    session = next
    lastEmitted = null
    exo.setPlaybackParameters(PlaybackParameters(options.playbackRate.toFloat(), 1f))
    exo.volume = if (options.muted) 0f else options.volume.toFloat()
    lastChapterTitle = SkipMapping.chapterTitleAt(next.chapters, options.startSeconds)
    exo.setMediaItem(mediaItem(app, next, file, lastChapterTitle), (options.startSeconds * 1000).toLong())
    exo.prepare()
    exo.playWhenReady = false
    mediaSession?.setMediaButtonPreferences(buttons(next))
    return mapOf("sessionId" to next.sessionId, "durationSeconds" to null, "attached" to false, "snapshot" to snapshot())
  }

  fun play(sessionId: String) {
    val exo = requirePlayer(sessionId)
    if (exo.playbackState == Player.STATE_ENDED) exo.seekTo(0)
    if (exo.playbackState == Player.STATE_IDLE) exo.prepare()
    exo.play()
  }

  fun pause(sessionId: String) {
    requirePlayer(sessionId).pause()
  }

  fun seek(sessionId: String, seconds: Double) {
    val exo = requirePlayer(sessionId)
    val duration = exo.duration.takeIf { it != C.TIME_UNSET && it > 0 }
    exo.seekTo(SkipMapping.target(0, (seconds * 1000).toLong(), duration))
  }

  fun setRate(sessionId: String, rate: Double) {
    requirePlayer(sessionId).setPlaybackParameters(PlaybackParameters(rate.toFloat(), 1f))
  }

  fun setVolume(sessionId: String, volume: Double, muted: Boolean) {
    val exo = requirePlayer(sessionId)
    val s = session ?: return
    s.volume = volume
    s.muted = muted
    exo.volume = if (muted) 0f else volume.toFloat()
  }

  fun setSessionInfo(sessionId: String, info: Map<String, Any?>) {
    requirePlayer(sessionId)
    val s = session ?: return
    (info["skipBackSeconds"] as? Number)?.let { s.skipBackSeconds = it.toDouble() }
    (info["skipForwardSeconds"] as? Number)?.let { s.skipForwardSeconds = it.toDouble() }
    (info["metadata"] as? Map<*, *>)?.let { m ->
      s.title = m["title"] as? String ?: s.title
      s.author = m["author"] as? String
      s.hasCover = m["hasCover"] as? Boolean ?: s.hasCover
    }
    (info["chapters"] as? List<*>)?.let { s.chapters = parseChapters(it) }
    (info["trackNav"] as? Map<*, *>)?.let { nav ->
      s.hasPreviousTrack = nav["hasPrevious"] as? Boolean ?: false
      s.hasNextTrack = nav["hasNext"] as? Boolean ?: false
    }
    (info["labels"] as? Map<*, *>)?.let { m ->
      s.labels = m.entries.mapNotNull { (k, v) -> if (k is String && v is String) k to v else null }.toMap()
    }
    mediaSession?.setMediaButtonPreferences(buttons(s))
    refreshMetadata(force = true)
  }

  fun setSleep(sessionId: String, option: SleepOption) {
    requirePlayer(sessionId)
    sleep.set(option)
  }

  fun close(sessionId: String) {
    requirePlayer(sessionId)
    endSession("closed")
  }

  fun closeIfBook(ctx: Context, bookId: String) {
    if (session?.bookId == bookId) endSession("removed")
    (checkpoint ?: CheckpointWriter(File(ctx.applicationContext.filesDir, CheckpointWriter.FILE_NAME))).drop(bookId)
  }

  fun state(ctx: Context): Map<String, Any?> = mapOf(
    "session" to (if (session != null) snapshot() else null),
    "notificationsEnabled" to NotificationManagerCompat.from(ctx.applicationContext).areNotificationsEnabled(),
  )

  fun checkpointWriter(ctx: Context): CheckpointWriter =
    checkpoint ?: CheckpointWriter(File(ctx.applicationContext.filesDir, CheckpointWriter.FILE_NAME)).also { checkpoint = it }

  // ---- Read Aloud (spec 020-6, research R8) ----

  /** Read Aloud starts: take the audiobook's session out of the service (kept, with its player and position). */
  fun suspendSessionForReadAloud() {
    suspendedForReadAloud = true
    mediaSession?.let { AudioPlayerService.instance?.unpublish(it) }
  }

  /** Read Aloud ended: show the audiobook's session again, if there is one. */
  fun restoreSessionAfterReadAloud(ctx: Context) {
    if (!suspendedForReadAloud) return
    suspendedForReadAloud = false
    mediaSession?.let { startService(ctx.applicationContext, it) }
  }

  /** The session the service publishes for the audiobook: none while Read Aloud has set it aside. */
  fun publishedSession(): MediaSession? = if (suspendedForReadAloud) null else mediaSession

  // ---- service callbacks ----

  /** True when the session keeps playing after the task was removed. */
  fun onTaskRemoved(): Boolean {
    writeCheckpoint()
    val playing = player?.isPlaying == true
    if (!playing) endSession("closed")
    return playing
  }

  fun onServiceDestroyed() {
    if (session != null) endSession("closed")
  }

  // ---- internals ----

  private fun buildPlayer(ctx: Context): ExoPlayer {
    val attributes = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build()
    // Research R6: ExoPlayer handles audio focus (pause on loss, resume after a transient loss) and "becoming noisy"
    // (headphones unplugged / Bluetooth gone → pause, never the loudspeaker).
    val exo = ExoPlayer.Builder(ctx)
      .setAudioAttributes(attributes, true)
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()
    exo.addListener(object : Player.Listener {
      override fun onPlaybackStateChanged(playbackState: Int) {
        val s = session ?: return
        if (playbackState == Player.STATE_READY) s.prepared = true
        if (playbackState == Player.STATE_ENDED) {
          writeCheckpoint()
          sleep.cancel()
          emitState(force = true)
          emit("ended", mapOf("positionSeconds" to positionSeconds()))
          return
        }
        emitState()
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) startTicker() else writeCheckpoint()
        emitState()
      }

      override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) {
        writeCheckpoint()
        emitState()
      }

      override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) {
          writeCheckpoint()
          refreshMetadata(force = false)
          // A seek always tells the WebView where the player is now (its `seeked`).
          emitState(force = true)
        }
      }

      override fun onPlayerError(error: PlaybackException) {
        session?.failed = true
        emitState(force = true)
        emit("error", mapOf("code" to error.errorCodeName))
      }
    })
    return exo
  }

  private fun startTicker() {
    if (ticking) return
    ticking = true
    handler.postDelayed(tick, TICK_MS)
  }

  private val tick = object : Runnable {
    override fun run() {
      val exo = player
      val s = session
      if (exo == null || s == null || !exo.isPlaying) {
        ticking = false
        return
      }
      val position = positionSeconds()
      if (isForeground()) emit("time", mapOf("positionSeconds" to position))
      checkpoint?.onTick(s.bookId, position, durationSeconds(), exo.playbackParameters.speed.toDouble(), s.trackFile)
      refreshMetadata(force = false)
      if (sleep.check(position)) {
        exo.pause()
        writeCheckpoint()
        emit("sleepFired", mapOf("positionSeconds" to positionSeconds()))
      }
      handler.postDelayed(this, TICK_MS)
    }
  }

  private fun endSession(reason: String) {
    val s = session ?: return
    writeCheckpoint()
    sleep.cancel()
    session = null
    handler.removeCallbacks(tick)
    ticking = false
    val media = mediaSession
    mediaSession = null
    media?.let { AudioPlayerService.instance?.unpublish(it) }
    media?.release()
    player?.release()
    player = null
    lastEmitted = null
    // Spec 020-6: Read Aloud may be using the same service.
    if (!ReadAloudController.isActive()) AudioPlayerService.instance?.stopSelf()
    listener?.invoke(mapOf("sessionId" to s.sessionId, "type" to "sessionEnded", "reason" to reason))
  }

  private fun writeCheckpoint() {
    val s = session ?: return
    val exo = player ?: return
    checkpoint?.writeNow(s.bookId, positionSeconds(), durationSeconds(), exo.playbackParameters.speed.toDouble(), s.trackFile)
  }

  private fun requirePlayer(sessionId: String): ExoPlayer {
    val exo = player
    if (session?.sessionId != sessionId || exo == null) throw AudioPlayerException("NO_SESSION", "No such listening session")
    return exo
  }

  private fun positionSeconds(): Double = (player?.currentPosition ?: 0L) / 1000.0

  private fun durationSeconds(): Double? = player?.duration?.takeIf { it != C.TIME_UNSET && it > 0 }?.let { it / 1000.0 }

  private fun stateName(): String {
    val s = session ?: return "none"
    val exo = player ?: return "none"
    return when {
      s.failed -> "error"
      !s.prepared -> "opening"
      exo.playbackState == Player.STATE_ENDED -> "ended"
      exo.isPlaying -> "playing"
      else -> "ready"
    }
  }

  private fun snapshot(): Map<String, Any?> {
    val s = session ?: return emptyMap()
    val exo = player
    return mapOf(
      "sessionId" to s.sessionId,
      "bookId" to s.bookId,
      "trackFile" to s.trackFile,
      "state" to stateName(),
      "positionSeconds" to positionSeconds(),
      "durationSeconds" to durationSeconds(),
      "playbackRate" to (exo?.playbackParameters?.speed?.toDouble() ?: 1.0),
      "volume" to s.volume,
      "muted" to s.muted,
      "buffering" to (exo?.playbackState == Player.STATE_BUFFERING),
    )
  }

  /** `state` on every change of (state, buffering, rate, duration); `force` for seeks and ends. */
  private fun emitState(force: Boolean = false) {
    val exo = player ?: return
    val key = listOf(stateName(), exo.playbackState == Player.STATE_BUFFERING, exo.playbackParameters.speed, durationSeconds())
    if (!force && key == lastEmitted) return
    lastEmitted = key
    emit(
      "state",
      mapOf(
        "state" to stateName(),
        "positionSeconds" to positionSeconds(),
        "durationSeconds" to durationSeconds(),
        "playbackRate" to exo.playbackParameters.speed.toDouble(),
        "buffering" to (exo.playbackState == Player.STATE_BUFFERING),
      ),
    )
  }

  private fun emit(type: String, body: Map<String, Any?>) {
    val s = session ?: return
    listener?.invoke(mapOf("sessionId" to s.sessionId, "type" to type) + body)
  }

  private fun isForeground(): Boolean = ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)

  /** The notification's subtitle follows the chapter at the position (computed here: no JS needed with the screen off). */
  private fun refreshMetadata(force: Boolean) {
    val s = session ?: return
    val exo = player ?: return
    val ctx = context ?: return
    val title = SkipMapping.chapterTitleAt(s.chapters, positionSeconds())
    if (!force && title == lastChapterTitle) return
    lastChapterTitle = title
    val item = exo.currentMediaItem ?: return
    exo.replaceMediaItem(0, item.buildUpon().setMediaMetadata(metadata(ctx, s, title)).build())
  }

  private fun mediaItem(ctx: Context, s: Session, file: File, chapterTitle: String?): MediaItem =
    MediaItem.Builder().setUri(Uri.fromFile(file)).setMediaId(s.bookId).setMediaMetadata(metadata(ctx, s, chapterTitle)).build()

  private fun metadata(ctx: Context, s: Session, chapterTitle: String?): MediaMetadata {
    val builder = MediaMetadata.Builder().setTitle(s.title).setArtist(s.author).setSubtitle(chapterTitle).setAlbumTitle(chapterTitle)
    val cover = File(File(ctx.filesDir, "covers"), "${s.bookId}.png")
    if (s.hasCover && cover.isFile) builder.setArtworkUri(Uri.fromFile(cover))
    return builder.build()
  }

  /** Skip back / forward buttons with the reader's lengths and the app-language labels the WebView sent (FR-021). */
  private fun buttons(s: Session): ImmutableList<CommandButton> {
    val back = CommandButton.Builder(skipBackIcon(s.skipBackSeconds))
      .setPlayerCommand(Player.COMMAND_SEEK_BACK)
      .setDisplayName(s.labels["skipBack"] ?: "Skip back")
      .setSlots(CommandButton.SLOT_BACK)
      .build()
    val forward = CommandButton.Builder(skipForwardIcon(s.skipForwardSeconds))
      .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
      .setDisplayName(s.labels["skipForward"] ?: "Skip forward")
      .setSlots(CommandButton.SLOT_FORWARD)
      .build()
    return ImmutableList.of(back, forward)
  }

  private fun skipBackIcon(seconds: Double): Int = when (seconds.toInt()) {
    5 -> CommandButton.ICON_SKIP_BACK_5
    10 -> CommandButton.ICON_SKIP_BACK_10
    15 -> CommandButton.ICON_SKIP_BACK_15
    30 -> CommandButton.ICON_SKIP_BACK_30
    else -> CommandButton.ICON_SKIP_BACK
  }

  private fun skipForwardIcon(seconds: Double): Int = when (seconds.toInt()) {
    5 -> CommandButton.ICON_SKIP_FORWARD_5
    10 -> CommandButton.ICON_SKIP_FORWARD_10
    15 -> CommandButton.ICON_SKIP_FORWARD_15
    30 -> CommandButton.ICON_SKIP_FORWARD_30
    else -> CommandButton.ICON_SKIP_FORWARD
  }

  private fun startService(ctx: Context, media: MediaSession) {
    // Spec 020-6: while Read Aloud is on, an audiobook opened meanwhile waits to be published until it ends.
    if (suspendedForReadAloud) return
    val running = AudioPlayerService.instance
    if (running != null) {
      running.publish(media)
      return
    }
    try {
      // The WebView opens a book in the foreground, so a plain start is allowed; Media3 moves the service to the
      // foreground (type mediaPlayback) when playback starts.
      ctx.startService(Intent(ctx, AudioPlayerService::class.java))
    } catch (_: IllegalStateException) {
      // Not allowed from the background: the media session still works once the app is in front again.
    }
  }

  private fun launchIntent(ctx: Context): PendingIntent? {
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
    return PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /**
   * Spec 026: system next / previous on a multi-chapter audiobook become a `trackCommand` event; the WebView's player
   * store switches the chapter (one session per chapter file). False when there is no chapter in that direction.
   */
  private fun trackCommand(command: String): Boolean {
    val s = session ?: return false
    val available = if (command == "next") s.hasNextTrack else s.hasPreviousTrack
    if (!available) return false
    writeCheckpoint()
    emit("trackCommand", mapOf("command" to command))
    return true
  }

  /**
   * Spec 026: `{filesDir}/books/{id}/tracks/{name}` — `name` must be a chapter basename and the resolved file must stay
   * inside that folder; anything else is `NOT_FOUND`.
   */
  fun trackFile(ctx: Context, bookId: String, name: String): File {
    val folder = File(File(File(ctx.applicationContext.filesDir, "books"), bookId), "tracks")
    if (!CheckpointWriter.TRACK_FILE.matches(name)) throw AudioPlayerException("NOT_FOUND", "Not a chapter file")
    val file = File(folder, name)
    if (file.canonicalFile.parentFile != folder.canonicalFile) throw AudioPlayerException("NOT_FOUND", "Not a chapter file")
    return file
  }

  fun bookFile(ctx: Context, bookId: String): File = File(File(File(ctx.applicationContext.filesDir, "books"), bookId), "file")

  fun parseChapters(raw: List<*>): List<ChapterMark> = raw.mapNotNull { c ->
    val m = c as? Map<*, *> ?: return@mapNotNull null
    val start = (m["startSeconds"] as? Number)?.toDouble() ?: return@mapNotNull null
    ChapterMark(start, m["title"] as? String ?: "")
  }
}
