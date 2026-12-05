package expo.modules.readmate.audioplayer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Spec 020-6 T007: the native read-aloud queue (research R3 / R5) — order, look-ahead count, limit, resume text. */
class ReadAloudQueueTest {
  private fun item(key: String, text: String) = ReadAloudItem(key, text)

  private fun abc() = ReadAloudQueue(listOf(item("0:0", "aaaa"), item("0:1", "bb"), item("0:2", "c")), endOfBook = false)

  @Test
  fun currentAndAdvanceFollowTheOrder() {
    val q = abc()
    assertEquals("0:0", q.current()?.key)
    assertEquals("0:1", q.next()?.key)
    assertEquals("0:1", q.advance()?.key)
    assertEquals("0:1", q.current()?.key)
    assertEquals("0:2", q.advance()?.key)
    assertNull(q.advance())
    assertTrue(q.isDrained())
  }

  @Test
  fun queuedCharsCountOnlyWhatComesAfterTheCurrentItem() {
    val q = abc()
    assertEquals(3, q.queuedCharsAfterCurrent())
    q.advance()
    assertEquals(1, q.queuedCharsAfterCurrent())
  }

  @Test
  fun appendAddsAtTheEnd() {
    val q = abc()
    q.append(listOf(item("1:0", "dd")), endOfBook = true)
    assertEquals(5, q.queuedCharsAfterCurrent())
    assertTrue(q.endOfBook)
    q.advance(); q.advance()
    assertEquals("1:0", q.advance()?.key)
  }

  @Test
  fun appendOverTheLimitThrowsAndChangesNothing() {
    val q = ReadAloudQueue(listOf(item("0:0", "x".repeat(150_000))), endOfBook = false)
    try {
      q.append(listOf(item("0:1", "y".repeat(50_001))), endOfBook = true)
      fail("expected IllegalArgumentException")
    } catch (_: IllegalArgumentException) {
    }
    assertEquals(0, q.queuedCharsAfterCurrent())
    assertFalse(q.endOfBook)
    q.append(listOf(item("0:1", "y".repeat(50_000))), endOfBook = false)
    assertEquals(50_000, q.queuedCharsAfterCurrent())
  }

  @Test
  fun restartReplacesEverything() {
    val q = abc()
    q.advance()
    q.restart(listOf(item("7:3", "zz")), endOfBook = true)
    assertEquals("7:3", q.current()?.key)
    assertEquals(0, q.queuedCharsAfterCurrent())
    assertTrue(q.endOfBook)
  }

  @Test
  fun resumeTextStartsAtTheWordReached() {
    val q = ReadAloudQueue(listOf(item("0:0", "Hello brave world")), endOfBook = true)
    assertEquals("brave world", q.resumeText(8))
    assertEquals("brave world", q.resumeText(6))
    assertEquals("Hello brave world", q.resumeText(0))
    assertEquals("Hello brave world", q.resumeText(99))
    assertEquals("Hello brave world", q.resumeText(-1))
  }

  @Test
  fun needsTextBelowTheLowWaterUnlessTheBookIsQueuedToTheEnd() {
    val q = ReadAloudQueue(listOf(item("0:0", "a"), item("0:1", "b".repeat(9_999))), endOfBook = false)
    assertTrue(q.needsText(10_000))
    q.append(listOf(item("0:2", "c")), endOfBook = false)
    assertFalse(q.needsText(10_000))
    val end = ReadAloudQueue(listOf(item("0:0", "a")), endOfBook = true)
    assertFalse(end.needsText(10_000))
  }
}
