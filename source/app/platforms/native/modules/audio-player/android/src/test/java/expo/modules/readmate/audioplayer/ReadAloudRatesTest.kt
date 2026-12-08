package expo.modules.readmate.audioplayer

import org.junit.Assert.assertEquals
import org.junit.Test

class ReadAloudRatesTest {
  @Test
  fun cyclesTheComputersSteps() {
    var rate = 0.75
    val seen = mutableListOf<Double>()
    repeat(5) {
      rate = ReadAloudRates.next(rate)
      seen.add(rate)
    }
    assertEquals(listOf(1.0, 1.25, 1.5, 2.0, 0.75), seen)
  }

  @Test
  fun aRateBetweenStepsSnapsToTheNearestFirst() {
    assertEquals(1, ReadAloudRates.indexOf(1.1))
    assertEquals(4, ReadAloudRates.indexOf(3.0))
    assertEquals(0, ReadAloudRates.indexOf(0.1))
    assertEquals(1.5, ReadAloudRates.next(1.3), 0.0)
  }
}
