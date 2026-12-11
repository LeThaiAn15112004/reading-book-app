package expo.modules.readmate.zipextract

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * `ReadmateZipExtract` (spec 026, contract `host-zip-service.md`): inflates one ZIP entry at a time for the phone's
 * audiobook ZIP import. The host has validated every argument; paths are RELATIVE to the app's files folder and must stay
 * inside `zip-import/`, `books/` or `staging/` (checked again here on the canonical path). Async functions run off the
 * main thread; [ZipEntryExtractor] does the work.
 */
class ZipExtractModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val cancelled = ConcurrentHashMap.newKeySet<String>()

  private fun resolve(rel: String): File {
    val root = context.filesDir.canonicalFile
    val file = File(root, rel).canonicalFile
    val allowed = ALLOWED_ROOTS.any { file.path.startsWith(File(root, it).path + File.separator) }
    if (rel.contains("..") || !allowed) throw CodedException("PATH_DENIED", "Not an app-private import path", null)
    return file
  }

  override fun definition() = ModuleDefinition {
    Name("ReadmateZipExtract")

    AsyncFunction("extractEntry") { options: Map<String, Any?> ->
      val archive = resolve(options["archive"] as String)
      val dest = resolve(options["dest"] as String)
      val entry = options["entry"] as Map<*, *>
      val cancelId = options["cancelId"] as String
      val spec = ZipEntrySpec(
        localOffset = (entry["localOffset"] as Number).toLong(),
        method = (entry["method"] as Number).toInt(),
        compressedSize = (entry["compressedSize"] as Number).toLong(),
        size = (entry["size"] as Number).toLong(),
        crc32 = (entry["crc32"] as Number).toLong(),
      )
      val limit = (options["limit"] as? Number)?.toLong()
      try {
        val result = ZipEntryExtractor.extract(archive, spec, dest, limit) { cancelled.contains(cancelId) }
        mapOf("size" to result.size.toDouble(), "sha256" to result.sha256)
      } catch (e: ZipExtractException) {
        throw CodedException(e.code, e.message, null)
      } finally {
        cancelled.remove(cancelId)
      }
    }

    AsyncFunction("cancel") { cancelId: String ->
      cancelled.add(cancelId)
      true
    }
  }

  companion object {
    val ALLOWED_ROOTS = listOf("zip-import", "books", "staging")
  }
}
