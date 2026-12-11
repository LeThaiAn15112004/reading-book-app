package expo.modules.readmate.zipextract

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.DataFormatException
import java.util.zip.Inflater

/** Thrown to JS with a stable `code` (spec 026 contract host-zip-service: INTEGRITY, NO_SPACE, CANCELLED, READ_FAILED). */
class ZipExtractException(val code: String, message: String) : Exception(message)

/** One entry as core `readZipDirectory` describes it. */
data class ZipEntrySpec(val localOffset: Long, val method: Int, val compressedSize: Long, val size: Long, val crc32: Long)

data class ExtractResult(val size: Long, val sha256: String)

/**
 * Spec 026 (research R4): streams ONE stored / deflated entry of an untrusted ZIP into a new file, never holding it whole
 * (64 KiB buffers). The local header is read here (its signature and the data range are checked again, whatever the
 * WebView computed); the byte count is enforced on the ACTUAL output and the CRC-32 checked at the end; the output is
 * hashed (SHA-256) while it is written. With [limit] below the entry size only that prefix is written (a probe: no CRC).
 * On any failure the destination is deleted. Pure JVM code (no Android API), so it is unit-tested on the JVM.
 */
object ZipEntryExtractor {
  private const val SIG_LOCAL = 0x04034b50L
  private const val LOCAL_HEADER = 30
  private const val BUFFER = 64 * 1024

  fun extract(archive: File, entry: ZipEntrySpec, dest: File, limit: Long? = null, isCancelled: () -> Boolean = { false }): ExtractResult {
    if (entry.method != 0 && entry.method != 8) throw ZipExtractException("INTEGRITY", "Unsupported compression method")
    if (entry.size < 0 || entry.compressedSize < 0 || entry.localOffset < 0) throw ZipExtractException("INTEGRITY", "Bad entry")
    if (entry.method == 0 && entry.compressedSize != entry.size) throw ZipExtractException("INTEGRITY", "Damaged entry")
    val want = if (limit != null && limit < entry.size) limit else entry.size
    val partial = want < entry.size
    if (dest.exists()) throw ZipExtractException("INTEGRITY", "The destination already exists")
    dest.parentFile?.mkdirs()
    try {
      RandomAccessFile(archive, "r").use { raf ->
        val fileSize = raf.length()
        if (entry.localOffset + LOCAL_HEADER > fileSize) throw ZipExtractException("INTEGRITY", "Entry outside the archive")
        raf.seek(entry.localOffset)
        val header = ByteArray(LOCAL_HEADER)
        raf.readFully(header)
        if (le32(header, 0) != SIG_LOCAL) throw ZipExtractException("INTEGRITY", "Damaged entry header")
        val start = entry.localOffset + LOCAL_HEADER + le16(header, 26) + le16(header, 28)
        if (start + entry.compressedSize > fileSize) throw ZipExtractException("INTEGRITY", "Entry outside the archive")
        raf.seek(start)

        val digest = MessageDigest.getInstance("SHA-256")
        val crc = CRC32()
        var written = 0L
        FileOutputStream(dest).use { out ->
          fun emit(bytes: ByteArray, count: Int): Boolean {
            val room = want - written
            val n = if (count > room) room.toInt() else count
            if (n > 0) {
              out.write(bytes, 0, n)
              digest.update(bytes, 0, n)
              crc.update(bytes, 0, n)
              written += n
            }
            if (!partial && count > room) throw ZipExtractException("INTEGRITY", "An entry is larger than the archive says")
            return written >= want && partial
          }
          val input = ByteArray(BUFFER)
          var remaining = entry.compressedSize
          if (entry.method == 0) {
            while (remaining > 0) {
              if (isCancelled()) throw ZipExtractException("CANCELLED", "Cancelled")
              val n = raf.read(input, 0, minOf(BUFFER.toLong(), remaining).toInt())
              if (n <= 0) throw ZipExtractException("INTEGRITY", "The archive is truncated")
              remaining -= n
              if (emit(input, n)) break
            }
          } else {
            val inflater = Inflater(true)
            val output = ByteArray(BUFFER)
            try {
              loop@ while (!inflater.finished()) {
                if (isCancelled()) throw ZipExtractException("CANCELLED", "Cancelled")
                if (inflater.needsInput()) {
                  if (remaining <= 0) throw ZipExtractException("INTEGRITY", "Damaged data")
                  val n = raf.read(input, 0, minOf(BUFFER.toLong(), remaining).toInt())
                  if (n <= 0) throw ZipExtractException("INTEGRITY", "The archive is truncated")
                  remaining -= n
                  inflater.setInput(input, 0, n)
                }
                val produced = inflater.inflate(output)
                if (produced == 0 && inflater.needsDictionary()) throw ZipExtractException("INTEGRITY", "Damaged data")
                if (produced > 0 && emit(output, produced)) break@loop
              }
            } catch (e: DataFormatException) {
              throw ZipExtractException("INTEGRITY", "Damaged data")
            } finally {
              inflater.end()
            }
          }
        }
        if (!partial) {
          if (written != entry.size) throw ZipExtractException("INTEGRITY", "An entry is smaller than the archive says")
          if ((crc.value and 0xffffffffL) != (entry.crc32 and 0xffffffffL)) throw ZipExtractException("INTEGRITY", "Checksum mismatch")
        }
        return ExtractResult(written, digest.digest().joinToString("") { "%02x".format(it) })
      }
    } catch (e: ZipExtractException) {
      dest.delete()
      throw e
    } catch (e: IOException) {
      dest.delete()
      val noSpace = e.message?.contains("ENOSPC") == true || e.message?.contains("No space", ignoreCase = true) == true
      throw ZipExtractException(if (noSpace) "NO_SPACE" else "READ_FAILED", e.message ?: "I/O error")
    }
  }

  private fun le16(b: ByteArray, at: Int): Int = (b[at].toInt() and 0xff) or ((b[at + 1].toInt() and 0xff) shl 8)

  private fun le32(b: ByteArray, at: Int): Long =
    (le16(b, at).toLong()) or (le16(b, at + 2).toLong() shl 16)
}
