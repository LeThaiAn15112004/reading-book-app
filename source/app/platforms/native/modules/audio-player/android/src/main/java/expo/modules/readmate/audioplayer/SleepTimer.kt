package expo.modules.readmate.audioplayer

/** The native sleep timer's option (spec 022 research R4; contract `audio.setSleep`). */
sealed class SleepOption {
  object Off : SleepOption()
  /** Minutes chosen in the app: fires at this wall-clock time. */
  data class At(val epochMs: Long) : SleepOption()
  /** "End of chapter": fires when playback reaches this position (the chapter's end, sent by the WebView). */
  data class Position(val seconds: Double) : SleepOption()
}

/**
 * Pure: the player's ticker calls [check] with the current position; it answers true exactly once, when the timer fires,
 * and the timer is off afterwards. A seek past a position timer fires it at the next check; a seek back before it keeps it.
 */
class SleepTimer(private val clock: () -> Long = System::currentTimeMillis) {
  var option: SleepOption = SleepOption.Off
    private set

  fun set(next: SleepOption) {
    option = next
  }

  fun cancel() {
    option = SleepOption.Off
  }

  fun check(positionSeconds: Double): Boolean {
    val fire = when (val o = option) {
      is SleepOption.Off -> false
      is SleepOption.At -> clock() >= o.epochMs
      is SleepOption.Position -> positionSeconds >= o.seconds - POSITION_MARGIN_SECONDS
    }
    if (fire) option = SleepOption.Off
    return fire
  }

  companion object {
    /** Same margin as the store's end-of-chapter check (`sleepChapterEnd - 0.3`). */
    const val POSITION_MARGIN_SECONDS = 0.3
  }
}
