@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.content.Intent
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * The foreground media-playback service (spec 022 research R1): it hosts the ONE media session the controller owns, so
 * Media3 keeps playing with the screen off and shows the notification / lock-screen controls. The player and session are
 * the controller's; this service only publishes them and reports the task and its own end.
 *
 * Spec 020-6 (research R8): Read Aloud's session ([ReadAloudSessionGlue]) is published here too. While it is on, it is the
 * session the system gets, and the audiobook's is set aside ([AudioPlayerController.publishedSession] is null).
 */
class AudioPlayerService : MediaSessionService() {
  override fun onCreate() {
    super.onCreate()
    instance = this
    AudioPlayerController.publishedSession()?.let { addSession(it) }
    ReadAloudSessionGlue.mediaSession?.let { addSession(it) }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? =
    ReadAloudSessionGlue.mediaSession ?: AudioPlayerController.publishedSession()

  /** The app was swiped from the recent apps: keep what plays (audiobook or Read Aloud), end the rest; stop if nothing. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    val audioPlays = AudioPlayerController.onTaskRemoved()
    val readAloudReads = ReadAloudController.onTaskRemoved()
    if (!audioPlays && !readAloudReads) stopSelf()
  }

  override fun onDestroy() {
    ReadAloudController.onServiceDestroyed()
    AudioPlayerController.onServiceDestroyed()
    instance = null
    super.onDestroy()
  }

  fun publish(session: MediaSession) {
    if (!isSessionAdded(session)) addSession(session)
  }

  fun unpublish(session: MediaSession) {
    if (isSessionAdded(session)) removeSession(session)
  }

  companion object {
    @Volatile
    var instance: AudioPlayerService? = null
      private set
  }
}
