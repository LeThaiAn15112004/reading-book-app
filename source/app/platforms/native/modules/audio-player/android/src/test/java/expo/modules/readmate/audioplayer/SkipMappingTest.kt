package expo.modules.readmate.audioplayer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Spec 022 T048: next / previous = skip, clamped; play / pause; chapter title for a position. */
class SkipMappingTest {
  @Test
  fun nextAndPreviousAreSkips() {
    assertEquals(SkipMapping.Action.SKIP_FORWARD, SkipMapping.actionFor("next"))
    assertEquals(SkipMapping.Action.SKIP_FORWARD, SkipMapping.actionFor("nextMediaItem"))
    assertEquals(SkipMapping.Action.SKIP_BACK, SkipMapping.actionFor("previous"))
    assertEquals(SkipMapping.Action.SKIP_BACK, SkipMapping.actionFor("previousMediaItem"))
    assertEquals(SkipMapping.Action.PLAY_PAUSE, SkipMapping.actionFor("playPause"))
    assertEquals(SkipMapping.Action.NONE, SkipMapping.actionFor("stop"))
  }

  @Test
  fun skipsUseTheSessionLengthsAndAreClamped() {
    assertEquals(130_000L, SkipMapping.skipForward(100_000, 30.0, 600_000))
    assertEquals(85_000L, SkipMapping.skipBack(100_000, 15.0, 600_000))
    assertEquals(600_000L, SkipMapping.skipForward(590_000, 30.0, 600_000))
    assertEquals(0L, SkipMapping.skipBack(5_000, 15.0, 600_000))
    assertEquals(9_999_000L, SkipMapping.skipForward(9_969_000, 30.0, null))
  }

  @Test
  fun chapterTitleForAPosition() {
    val chapters = listOf(ChapterMark(0.0, "Opening"), ChapterMark(600.0, "Two"), ChapterMark(1200.0, ""))
    assertEquals("Opening", SkipMapping.chapterTitleAt(chapters, 10.0))
    assertEquals("Two", SkipMapping.chapterTitleAt(chapters, 600.0))
    assertNull(SkipMapping.chapterTitleAt(chapters, 1300.0))
    assertNull(SkipMapping.chapterTitleAt(emptyList(), 10.0))
    assertNull(SkipMapping.chapterTitleAt(listOf(ChapterMark(30.0, "Late")), 10.0))
  }
}
