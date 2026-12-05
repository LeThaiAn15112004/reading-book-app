package expo.modules.readmate.audioplayer

import android.media.AudioManager

/**
 * Audio focus rules of Read Aloud (spec 020-6 research R7), pure so they are JVM-tested:
 * - another app's music / video (`LOSS`) or a call / voice assistant (`LOSS_TRANSIENT`) → pause, never resumed by itself;
 * - a short sound that only asks for lower volume (`LOSS_TRANSIENT_CAN_DUCK`: a message chime, a navigation prompt) while
 *   reading → pause as `ducked`; when focus comes back it resumes by itself, but only while the reason is still `ducked`
 *   (a pause, stop or restart by the reader meanwhile changes it).
 * `pauseReason` is null while playing.
 */
object ReadAloudFocusDecision {
  enum class Action { PAUSE_FOCUS_LOST, PAUSE_DUCKED, RESUME, NONE }

  fun decide(focusChange: Int, pauseReason: String?): Action = when (focusChange) {
    AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> Action.PAUSE_FOCUS_LOST
    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK ->
      if (pauseReason == null || pauseReason == "ducked") Action.PAUSE_DUCKED else Action.NONE
    AudioManager.AUDIOFOCUS_GAIN -> if (pauseReason == "ducked") Action.RESUME else Action.NONE
    else -> Action.NONE
  }
}
