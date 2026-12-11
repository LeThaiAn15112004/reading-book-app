package expo.modules.readmate.zipextract

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Spec 026 (T023): one entry streamed out of a real ZIP — stored, deflated, prefix, damaged, cancelled. */
class ZipEntryExtractorTest {
  @get:Rule val folder = TemporaryFolder()

  private val payload = ByteArray(300_000) { (it * 31 % 251).toByte() }

  private fun sha(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
  private fun crc(b: ByteArray) = CRC32().also { it.update(b) }.value

  /** A ZIP with one entry; returns the file and the entry's local header offset (0: the first entry). */
  private fun zip(stored: Boolean): File {
    val bytes = ByteArrayOutputStream()
    ZipOutputStream(bytes).use { z ->
      val e = ZipEntry("Book/01.mp3")
      if (stored) {
        e.method = ZipEntry.STORED
        e.size = payload.size.toLong()
        e.compressedSize = payload.size.toLong()
        e.crc = crc(payload)
      }
      z.putNextEntry(e)
      z.write(payload)
      z.closeEntry()
    }
    return folder.newFile().also { it.writeBytes(bytes.toByteArray()) }
  }

  private fun compressedSizeOf(file: File): Long =
    java.util.zip.ZipFile(file).use { it.getEntry("Book/01.mp3").compressedSize }

  private fun spec(file: File, stored: Boolean, crc32: Long = crc(payload), size: Long = payload.size.toLong()) =
    ZipEntrySpec(0, if (stored) 0 else 8, compressedSizeOf(file), size, crc32)

  @Test
  fun storedAndDeflatedEntriesComeOutWholeWithTheirHash() {
    for (stored in listOf(true, false)) {
      val archive = zip(stored)
      val dest = File(folder.root, "out-$stored")
      val result = ZipEntryExtractor.extract(archive, spec(archive, stored), dest)
      assertArrayEquals(payload, dest.readBytes())
      assertEquals(payload.size.toLong(), result.size)
      assertEquals(sha(payload), result.sha256)
    }
  }

  @Test
  fun aPrefixWritesOnlyTheFirstBytes() {
    val archive = zip(false)
    val dest = File(folder.root, "prefix")
    val result = ZipEntryExtractor.extract(archive, spec(archive, false), dest, limit = 1000)
    assertArrayEquals(payload.copyOf(1000), dest.readBytes())
    assertEquals(1000L, result.size)
  }

  @Test
  fun aWrongChecksumOrSizeIsIntegrityAndLeavesNothing() {
    val archive = zip(false)
    for (bad in listOf(spec(archive, false, crc32 = 1), spec(archive, false, size = payload.size - 1L), spec(archive, false, size = payload.size + 1L))) {
      val dest = File(folder.root, "bad")
      val code = runCatching { ZipEntryExtractor.extract(archive, bad, dest) }.exceptionOrNull() as ZipExtractException
      assertEquals("INTEGRITY", code.code)
      assertFalse(dest.exists())
    }
  }

  @Test
  fun aBadLocalHeaderOrRangeIsIntegrity() {
    val archive = zip(true)
    val dest = File(folder.root, "x")
    val moved = spec(archive, true).copy(localOffset = 3)
    assertEquals("INTEGRITY", (runCatching { ZipEntryExtractor.extract(archive, moved, dest) }.exceptionOrNull() as ZipExtractException).code)
    val outside = spec(archive, true).copy(localOffset = archive.length())
    assertEquals("INTEGRITY", (runCatching { ZipEntryExtractor.extract(archive, outside, dest) }.exceptionOrNull() as ZipExtractException).code)
    assertFalse(dest.exists())
  }

  @Test
  fun cancellingStopsAndRemovesTheFile() {
    val archive = zip(false)
    val dest = File(folder.root, "cancelled")
    val error = runCatching { ZipEntryExtractor.extract(archive, spec(archive, false), dest) { true } }.exceptionOrNull() as ZipExtractException
    assertEquals("CANCELLED", error.code)
    assertFalse(dest.exists())
  }
}
