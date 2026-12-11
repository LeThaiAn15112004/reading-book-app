package expo.modules.readmate.audioplayer

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * `ReadmateAudioPlayer` (spec 022, contract `host-audio-service.md`): the JS face of [AudioPlayerController]. The host has
 * already validated every argument (UUIDs, numbers, labels); player calls run on the main thread. Errors reach JS with a
 * stable `code`. No path is ever accepted: a book is named by its id and resolved to `{filesDir}/books/{id}/file` here
 * (spec 026: or, with a validated chapter basename, `{filesDir}/books/{id}/tracks/{trackFile}`).
 */
class AudioPlayerModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private inline fun <T> coded(block: () -> T): T = try {
    block()
  } catch (error: AudioPlayerException) {
    throw CodedException(error.code, error.message, null)
  }

  override fun definition() = ModuleDefinition {
    Name("ReadmateAudioPlayer")
    Events("onAudioEvent")

    OnCreate {
      AudioPlayerController.listener = { body -> sendEvent("onAudioEvent", body) }
    }
    OnDestroy {
      AudioPlayerController.listener = null
    }

    AsyncFunction("probe") { bookId: String, promise: Promise ->
      val file = AudioPlayerController.bookFile(context, bookId)
      if (!file.isFile) {
        promise.reject(CodedException("NOT_FOUND", "The book's audio file is missing", null))
        return@AsyncFunction
      }
      AudioProbe.run(context, file) { duration ->
        if (duration == null) promise.reject(CodedException("NOT_PLAYABLE", "The file does not play on this phone", null))
        else promise.resolve(mapOf("durationSeconds" to duration))
      }
    }.runOnQueue(Queues.MAIN)

    // Spec 026 (research R5): the ZIP import's playability probe of an extracted file (or its first bytes) under
    // `{filesDir}/zip-import/`; the same throw-away player as `probe`. A relative path, re-checked on the canonical file.
    AsyncFunction("probeFile") { rel: String, promise: Promise ->
      val root = java.io.File(context.filesDir, "zip-import").canonicalFile
      val file = java.io.File(context.filesDir, rel).canonicalFile
      if (rel.contains("..") || !file.path.startsWith(root.path + java.io.File.separator) || !file.isFile) {
        promise.reject(CodedException("NOT_FOUND", "No such probe file", null))
        return@AsyncFunction
      }
      AudioProbe.run(context, file) { duration ->
        if (duration == null) promise.reject(CodedException("NOT_PLAYABLE", "The file does not play on this phone", null))
        else promise.resolve(mapOf("durationSeconds" to duration))
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("open") { options: Map<String, Any?> ->
      coded {
        val metadata = options["metadata"] as? Map<*, *> ?: emptyMap<String, Any?>()
        AudioPlayerController.open(
          context,
          OpenOptions(
            bookId = options["bookId"] as String,
            trackFile = options["trackFile"] as? String,
            startSeconds = (options["startSeconds"] as Number).toDouble(),
            playbackRate = (options["playbackRate"] as Number).toDouble(),
            volume = (options["volume"] as Number).toDouble(),
            muted = options["muted"] as Boolean,
            skipBackSeconds = (options["skipBackSeconds"] as Number).toDouble(),
            skipForwardSeconds = (options["skipForwardSeconds"] as Number).toDouble(),
            title = metadata["title"] as? String ?: "",
            author = metadata["author"] as? String,
            hasCover = metadata["hasCover"] as? Boolean ?: false,
            chapters = AudioPlayerController.parseChapters(options["chapters"] as? List<*> ?: emptyList<Any?>()),
          ),
        )
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("play") { sessionId: String -> coded { AudioPlayerController.play(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("pause") { sessionId: String -> coded { AudioPlayerController.pause(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("seek") { sessionId: String, seconds: Double -> coded { AudioPlayerController.seek(sessionId, seconds) } }
      .runOnQueue(Queues.MAIN)
    AsyncFunction("setRate") { sessionId: String, rate: Double -> coded { AudioPlayerController.setRate(sessionId, rate) } }
      .runOnQueue(Queues.MAIN)
    AsyncFunction("setVolume") { sessionId: String, volume: Double, muted: Boolean ->
      coded { AudioPlayerController.setVolume(sessionId, volume, muted) }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("setSessionInfo") { sessionId: String, info: Map<String, Any?> ->
      coded { AudioPlayerController.setSessionInfo(sessionId, info) }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("setSleep") { sessionId: String, option: Map<String, Any?> ->
      coded {
        val parsed = when (option["kind"]) {
          "at" -> SleepOption.At((option["atEpochMs"] as Number).toLong())
          "position" -> SleepOption.Position((option["seconds"] as Number).toDouble())
          else -> SleepOption.Off
        }
        AudioPlayerController.setSleep(sessionId, parsed)
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("close") { sessionId: String -> coded { AudioPlayerController.close(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("state") { -> AudioPlayerController.state(context) }.runOnQueue(Queues.MAIN)

    AsyncFunction("takeCheckpoints") { ->
      val entries = AudioPlayerController.checkpointWriter(context).read().map {
        mapOf(
          "bookId" to it.bookId,
          "positionSeconds" to it.positionSeconds,
          "durationSeconds" to it.durationSeconds,
          "playbackRate" to it.playbackRate,
          "updatedAt" to it.updatedAt,
          "trackFile" to it.trackFile,
        )
      }
      mapOf("entries" to entries)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("ackCheckpoint") { bookId: String, updatedAt: String ->
      AudioPlayerController.checkpointWriter(context).ack(bookId, updatedAt)
      Unit
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("closeIfBook") { bookId: String -> AudioPlayerController.closeIfBook(context, bookId) }.runOnQueue(Queues.MAIN)
  }
}
