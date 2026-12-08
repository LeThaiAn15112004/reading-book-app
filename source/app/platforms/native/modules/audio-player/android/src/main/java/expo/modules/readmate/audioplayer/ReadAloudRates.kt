package expo.modules.readmate.audioplayer

/**
 * The Read Aloud speed steps (spec 020-6 FR-019d): the computer's, as core `READ_ALOUD_RATES` lists them. The
 * notification's speed button cycles them like the strip's speed button (core `nextReadAloudRate`). Pure Kotlin.
 */
internal object ReadAloudRates {
  val STEPS: DoubleArray = doubleArrayOf(0.75, 1.0, 1.25, 1.5, 2.0)

  /** The index of the step nearest to [rate] (core `snapReadAloudRate`; the first of two equally near). */
  fun indexOf(rate: Double): Int {
    var best = 0
    for (i in STEPS.indices) if (Math.abs(STEPS[i] - rate) < Math.abs(STEPS[best] - rate)) best = i
    return best
  }

  /** The step after [rate], back to the first after the last. */
  fun next(rate: Double): Double = STEPS[(indexOf(rate) + 1) % STEPS.size]
}
