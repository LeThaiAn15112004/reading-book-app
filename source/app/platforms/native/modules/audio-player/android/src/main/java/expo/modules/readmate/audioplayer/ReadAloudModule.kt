package expo.modules.readmate.audioplayer

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * `ReadmateReadAloud` (spec 020-6, contract `host-read-aloud.md`): the JS face of [ReadAloudController]. The host has
 * already validated every argument (UUIDs, language tags, speed steps, item keys and lengths); calls run on the main
 * thread, as the controller requires. Errors reach JS as `CodedException` with `NO_SESSION`, `INVALID_ARGUMENT` (incl.
 * over 200 000 queued characters) or `ENGINE_UNAVAILABLE`. Only sentence text crosses: no path, no book bytes.
 */
class ReadAloudModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private inline fun <T> coded(block: () -> T): T = try {
    block()
  } catch (error: ReadAloudException) {
    throw CodedException(error.code, error.message, null)
  }

  /** A batch's items, each tagged with the batch's language and chapter title (the queue speaks per item). */
  private fun items(batch: Map<String, Any?>): List<ReadAloudItem> {
    val lang = batch["lang"] as? String ?: ""
    val chapterTitle = batch["chapterTitle"] as? String
    return (batch["items"] as? List<*> ?: emptyList<Any?>()).map { entry ->
      val item = entry as? Map<*, *> ?: throw CodedException("INVALID_ARGUMENT", "An item must be an object", null)
      val key = item["key"] as? String ?: throw CodedException("INVALID_ARGUMENT", "An item needs a key", null)
      val text = item["text"] as? String ?: throw CodedException("INVALID_ARGUMENT", "An item needs a text", null)
      ReadAloudItem(key, text, lang, chapterTitle)
    }
  }

  private fun endOfBook(batch: Map<String, Any?>): Boolean = batch["endOfBook"] as? Boolean ?: false

  override fun definition() = ModuleDefinition {
    Name("ReadmateReadAloud")
    Events("onReadAloudEvent")

    OnCreate {
      ReadAloudController.listener = { body -> sendEvent("onReadAloudEvent", body) }
    }
    OnDestroy {
      ReadAloudController.listener = null
    }

    // Initialises the engine (SC-008: the first `start` then speaks at once).
    AsyncFunction("engine") { promise: Promise ->
      ReadAloudController.prepare(context) { ready -> promise.resolve(mapOf("available" to ready)) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("checkVoice") { lang: String, promise: Promise ->
      ReadAloudController.prepare(context) { _ -> promise.resolve(mapOf("status" to ReadAloudController.checkVoice(lang))) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openVoiceSettings") { ->
      mapOf("opened" to ReadAloudController.openVoiceSettings(context))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("start") { args: Map<String, Any?>, promise: Promise ->
      val metadata = args["metadata"] as? Map<*, *> ?: emptyMap<String, Any?>()
      // `speed` is one label per speed step (index-aligned with ReadAloudRates.STEPS): kept as `speed.<index>`.
      val labels = (args["labels"] as? Map<*, *> ?: emptyMap<String, Any?>())
        .flatMap { (k, v) ->
          when {
            k == "speed" && v is List<*> -> v.mapIndexedNotNull { i, label -> (label as? String)?.let { "speed.$i" to it } }
            k is String && v is String -> listOf(k to v)
            else -> emptyList()
          }
        }
        .toMap()
      val options = try {
        ReadAloudStartOptions(
          bookId = args["bookId"] as String,
          voiceDefault = args["voice"] == "default",
          rate = (args["rate"] as Number).toDouble(),
          items = items(args),
          endOfBook = endOfBook(args),
          title = metadata["title"] as? String ?: "",
          author = metadata["author"] as? String,
          hasCover = metadata["hasCover"] as? Boolean ?: false,
          labels = labels,
        )
      } catch (error: CodedException) {
        promise.reject(error)
        return@AsyncFunction
      } catch (error: Exception) {
        promise.reject(CodedException("INVALID_ARGUMENT", error.message ?: "Bad start arguments", null))
        return@AsyncFunction
      }
      ReadAloudController.start(context, options) { result ->
        result.fold(
          onSuccess = { sessionId -> promise.resolve(mapOf("sessionId" to sessionId)) },
          onFailure = { error ->
            val code = (error as? ReadAloudException)?.code ?: "INTERNAL"
            promise.reject(CodedException(code, error.message ?: code, null))
          },
        )
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("append") { sessionId: String, batch: Map<String, Any?> ->
      coded { mapOf("queuedChars" to ReadAloudController.append(sessionId, items(batch), endOfBook(batch))) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restart") { sessionId: String, batch: Map<String, Any?>, play: Boolean ->
      coded { mapOf("queuedChars" to ReadAloudController.restart(sessionId, items(batch), endOfBook(batch), play)) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pause") { sessionId: String -> coded { ReadAloudController.pause(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("resume") { sessionId: String -> coded { ReadAloudController.resume(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("setRate") { sessionId: String, rate: Double -> coded { ReadAloudController.setRate(sessionId, rate) } }
      .runOnQueue(Queues.MAIN)
    AsyncFunction("stop") { sessionId: String -> coded { ReadAloudController.stop(sessionId) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("state") { -> ReadAloudController.state() }.runOnQueue(Queues.MAIN)
  }
}
