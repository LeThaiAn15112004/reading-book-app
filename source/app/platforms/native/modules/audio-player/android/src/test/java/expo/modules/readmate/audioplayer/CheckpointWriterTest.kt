package expo.modules.readmate.audioplayer

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Spec 022 T047: the native progress checkpoint file. */
class CheckpointWriterTest {
  @get:Rule val folder = TemporaryFolder()
  private var now = 1_764_800_000_000L
  private val file by lazy { File(folder.root, CheckpointWriter.FILE_NAME) }
  private val writer by lazy { CheckpointWriter(file) { now } }
  private val a = "11111111-1111-4111-8111-111111111111"
  private val b = "22222222-2222-4222-8222-222222222222"

  @Test
  fun fileShape() {
    writer.writeNow(a, 4312.4, 51200.2, 1.25)
    val root = JSONObject(file.readText())
    assertEquals(1, root.getInt("v"))
    val e = root.getJSONArray("entries").getJSONObject(0)
    assertEquals(a, e.getString("bookId"))
    assertEquals(4312.4, e.getDouble("positionSeconds"), 0.0)
    assertEquals(51200.2, e.getDouble("durationSeconds"), 0.0)
    assertEquals(1.25, e.getDouble("playbackRate"), 0.0)
    assertTrue(Regex("""\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z""").matches(e.getString("updatedAt")))
  }

  @Test
  fun oneEntryPerBookLatestWins() {
    writer.writeNow(a, 10.0, null, 1.0)
    writer.writeNow(b, 20.0, 100.0, 1.0)
    now += 10
    writer.writeNow(a, 30.0, null, 1.5)
    val entries = writer.read()
    assertEquals(2, entries.size)
    assertEquals(30.0, entries.first { it.bookId == a }.positionSeconds, 0.0)
    assertNull(entries.first { it.bookId == a }.durationSeconds)
  }

  @Test
  fun tickWritesEvery5sOnlyIfMovedAtLeast1s() {
    assertTrue(writer.onTick(a, 0.0, 100.0, 1.0))
    now += 1_000
    assertFalse(writer.onTick(a, 5.0, 100.0, 1.0)) // within 5 s
    now += 4_000
    assertTrue(writer.onTick(a, 6.0, 100.0, 1.0))
    now += 5_000
    assertFalse(writer.onTick(a, 6.5, 100.0, 1.0)) // moved < 1 s
    now += 1
    assertTrue(writer.onTick(a, 7.0, 100.0, 1.0))
  }

  @Test
  fun writeNowIgnoresTheInterval() {
    writer.onTick(a, 0.0, null, 1.0)
    val first = writer.read().single().updatedAt
    val second = writer.writeNow(a, 0.2, null, 1.0)
    assertTrue(second.updatedAt > first)
    assertEquals(0.2, writer.read().single().positionSeconds, 0.0)
  }

  @Test
  fun atomicWriteKeepsThePreviousFileValidWhenATempFileIsLeftBehind() {
    writer.writeNow(a, 10.0, null, 1.0)
    // A crash between writing the temp file and the rename leaves a stray temp file: the real file is still valid.
    File(folder.root, "${CheckpointWriter.FILE_NAME}.tmp").writeText("{ broken")
    assertEquals(10.0, writer.read().single().positionSeconds, 0.0)
    writer.writeNow(a, 11.0, null, 1.0)
    assertEquals(11.0, writer.read().single().positionSeconds, 0.0)
  }

  @Test
  fun ackRemovesOnlyAMatchingEntry() {
    val written = writer.writeNow(a, 10.0, null, 1.0)
    writer.writeNow(b, 5.0, null, 1.0)
    assertFalse(writer.ack(a, "2000-01-01T00:00:00.000Z"))
    assertEquals(2, writer.read().size)
    assertTrue(writer.ack(a, written.updatedAt))
    assertEquals(listOf(b), writer.read().map { it.bookId })
  }

  @Test
  fun aNewerWriteSurvivesTheAckOfTheOlderOne() {
    val old = writer.writeNow(a, 10.0, null, 1.0)
    writer.writeNow(a, 12.0, null, 1.0)
    assertFalse(writer.ack(a, old.updatedAt))
    assertEquals(12.0, writer.read().single().positionSeconds, 0.0)
  }

  @Test
  fun unreadableFileIsEmptyAndRewritten() {
    file.writeText("not json")
    assertEquals(emptyList<CheckpointEntry>(), writer.read())
    writer.writeNow(a, 1.0, null, 1.0)
    assertEquals(1, writer.read().size)
  }

  @Test
  fun dropRemovesABooksEntry() {
    writer.writeNow(a, 1.0, null, 1.0)
    writer.drop(a)
    assertEquals(emptyList<CheckpointEntry>(), writer.read())
  }

  /** Spec 026: a multi-chapter audiobook's entry keeps its chapter file; a single-file one has none; a bad name is dropped. */
  @Test
  fun trackFileRoundTrip() {
    writer.writeNow(a, 12.0, 60.0, 1.0, "0002-abcdef12.mp3")
    writer.writeNow(b, 5.0, null, 1.0)
    val byBook = writer.read().associateBy { it.bookId }
    assertEquals("0002-abcdef12.mp3", byBook[a]?.trackFile)
    assertNull(byBook[b]?.trackFile)
    val root = JSONObject(file.readText())
    root.getJSONArray("entries").getJSONObject(0).put("trackFile", "../file")
    file.writeText(root.toString())
    assertNull(writer.read().first { it.bookId == a }.trackFile)
  }
}

private typealias File = java.io.File
