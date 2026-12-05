package expo.modules.readmate.audioplayer

import android.media.AudioManager
import expo.modules.readmate.audioplayer.ReadAloudFocusDecision.Action
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Spec 020-6 T007 (research R7): a call or another app's music pauses for good; a short sound that only asks for lower
 * volume pauses and resumes by itself — only while the pause reason is still `ducked`.
 */
class ReadAloudFocusDecisionTest {
  @Test
  fun lossAndTransientLossPauseForGood() {
    for (reason in listOf(null, "user", "ducked")) {
      assertEquals(Action.PAUSE_FOCUS_LOST, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_LOSS, reason))
      assertEquals(Action.PAUSE_FOCUS_LOST, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, reason))
    }
  }

  @Test
  fun aDuckingSoundPausesAsDucked() {
    assertEquals(Action.PAUSE_DUCKED, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, null))
  }

  @Test
  fun focusBackResumesOnlyADuckedPause() {
    assertEquals(Action.RESUME, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_GAIN, "ducked"))
    for (reason in listOf(null, "user", "focusLost", "noisy", "waitingForText")) {
      assertEquals(Action.NONE, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_GAIN, reason))
    }
  }

  @Test
  fun aDuckingSoundDoesNotWakeAPausedSession() {
    // Already paused by the reader: a chime must not change the reason, or the focus gain would resume it.
    assertEquals(Action.NONE, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, "user"))
    assertEquals(Action.NONE, ReadAloudFocusDecision.decide(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, "focusLost"))
  }
}
