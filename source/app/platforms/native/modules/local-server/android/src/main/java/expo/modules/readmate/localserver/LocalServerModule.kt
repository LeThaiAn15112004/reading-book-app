package expo.modules.readmate.localserver

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileNotFoundException
import java.net.URI
import java.security.SecureRandom
import java.io.InputStream

class LocalServerModule : Module() {
  private var server: LoopbackServer? = null

  /**
   * Spec 020-5 (research R10): the OS says memory is running low while the app is in the foreground
   * (`onTrimMemory` at RUNNING_LOW or RUNNING_CRITICAL — the levels from UI_HIDDEN up mean the app is in the
   * background), or memory is exhausted (`onLowMemory`). The host forwards it to the WebView, whose book indexer
   * stops after the part in progress.
   */
  @Suppress("DEPRECATION")
  private val memoryCallbacks = object : ComponentCallbacks2 {
    override fun onTrimMemory(level: Int) {
      if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW && level < ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
        sendEvent("memoryLow", mapOf("level" to level))
      }
    }

    override fun onLowMemory() {
      sendEvent("memoryLow", mapOf("level" to -1))
    }

    override fun onConfigurationChanged(newConfig: Configuration) {}
  }

  /** Per launch: kept across a restart after the app returns to the foreground, so the WebView's URLs stay valid. */
  private val token: String by lazy {
    val bytes = ByteArray(32)
    SecureRandom().nextBytes(bytes)
    bytes.joinToString("") { "%02x".format(it) }
  }

  override fun definition() = ModuleDefinition {
    Name("LocalServer")

    Events("memoryLow")

    OnCreate {
      appContext.reactContext?.registerComponentCallbacks(memoryCallbacks)
    }

    AsyncFunction("start") { port: Int, documentDirUri: String ->
      val documents = try { File(URI(documentDirUri)) } catch (_: Exception) {
        throw CodedException("BAD_DOCUMENT_DIR", "The app document folder is not a file URI", null)
      }
      val assets = appContext.reactContext?.assets ?: throw Exceptions.ReactContextLost()
      if (assets.list("web-ui")?.contains("index.html") != true) {
        throw CodedException("UI_MISSING", "The bundled web UI is missing; run npm run build:web before a native build", null)
      }
      val running = server?.takeIf { it.isRunning }
      if (running == null) {
        val ui = object : UiFiles {
          override fun open(path: String): InputStream? = try {
            assets.open("web-ui/$path")
          } catch (_: FileNotFoundException) {
            null
          }
        }
        // Ids reach here only after appRoute() matched a UUID, so these paths cannot leave books/ or covers/.
        val appFiles = object : AppFiles {
          override fun book(id: String) = File(File(File(documents, "books"), id), "file")
          override fun cover(id: String) = File(File(documents, "covers"), "$id.png")
          // Spec 020-7: parts checked by modelRoute(); `.partial` can never be named (org is not "." / "..",
          // and a ready file lives at models/{org}/{name}/{file}).
          override fun model(org: String, name: String, file: String) =
            File(File(File(File(documents, "models"), org), name), file)
        }
        val next = LoopbackServer(port, ui, appFiles, token)
        try {
          next.start()
        } catch (error: PortInUseException) {
          throw CodedException("PORT_IN_USE", error.message ?: "Port in use", error)
        }
        server = next
      }
      mapOf("baseUrl" to "http://127.0.0.1:$port", "token" to token)
    }

    AsyncFunction("stop") {
      server?.stop()
      server = null
    }

    Function("isRunning") { server?.isRunning == true }

    OnDestroy {
      appContext.reactContext?.unregisterComponentCallbacks(memoryCallbacks)
      server?.stop()
      server = null
    }
  }
}
