package expo.modules.readmate.audioplayer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Spec 022 T046: the native sleep timer on an injected clock. */
class SleepTimerTest {
  private var now = 1_000_000L
  private val timer = SleepTimer { now }

  @Test
  fun atFiresOnceAtItsTime() {
    timer.set(SleepOption.At(now + 15 * 60_000))
    now += 15 * 60_000 - 1
    assertFalse(timer.check(10.0))
    now += 1
    assertTrue(timer.check(10.0))
    assertFalse(timer.check(10.0))
    assertEquals(SleepOption.Off, timer.option)
  }

  @Test
  fun positionFiresWhenThePositionReachesIt() {
    timer.set(SleepOption.Position(600.0))
    assertFalse(timer.check(500.0))
    assertFalse(timer.check(599.6))
    assertTrue(timer.check(599.75))
    assertFalse(timer.check(601.0))
  }

  @Test
  fun aSeekPastAPositionTimerFiresItAtOnce() {
    timer.set(SleepOption.Position(600.0))
    assertTrue(timer.check(900.0))
  }

  @Test
  fun aSeekBackBeforeItKeepsItScheduled() {
    timer.set(SleepOption.Position(600.0))
    assertFalse(timer.check(100.0))
    assertEquals(SleepOption.Position(600.0), timer.option)
    assertTrue(timer.check(600.0))
  }

  @Test
  fun offCancels() {
    timer.set(SleepOption.At(now + 1))
    timer.set(SleepOption.Off)
    now += 10
    assertFalse(timer.check(0.0))
    timer.set(SleepOption.Position(5.0))
    timer.cancel()
    assertFalse(timer.check(10.0))
  }

  @Test
  fun aNewOpenCancelsTheOldTimer() {
    // The controller cancels on every open (AudioPlayerController.open → sleep.cancel()).
    timer.set(SleepOption.At(now + 1_000))
    timer.cancel()
    now += 5_000
    assertFalse(timer.check(0.0))
  }
}
