@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.content.Intent
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * The foreground media-playback service (spec 022 research R1): it hosts the ONE media session the controller owns, so
 * Media3 keeps playing with the screen off and shows the notification / lock-screen controls. The player and session are
 * the controller's; this service only publishes them and reports the task and its own end.
 */
class AudioPlayerService : MediaSessionService() {
  override fun onCreate() {
    super.onCreate()
    instance = this
    AudioPlayerController.mediaSession?.let { addSession(it) }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = AudioPlayerController.mediaSession

  /** The app was swiped from the recent apps: keep playing if it plays, otherwise end the session and stop. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (!AudioPlayerController.onTaskRemoved()) stopSelf()
  }

  override fun onDestroy() {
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
