@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.io.File

/**
 * Import's proof that a copied file plays on this phone (spec 022 research R2, R8): a throw-away ExoPlayer WITHOUT audio
 * focus, at volume 0, plays until its position has advanced by [MIN_PROGRESS_MS] (or [TIMEOUT_MS] pass → not playable),
 * and is always released. It reports only the duration (0 = unknown); it never decides the format. Main thread only.
 */
object AudioProbe {
  const val MIN_PROGRESS_MS = 200L
  const val TIMEOUT_MS = 3_000L
  private const val POLL_MS = 100L

  fun run(context: Context, file: File, done: (durationSeconds: Double?) -> Unit) {
    val handler = Handler(Looper.getMainLooper())
    val attributes = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build()
    val player = ExoPlayer.Builder(context.applicationContext).setAudioAttributes(attributes, false).build()
    player.volume = 0f
    var finished = false
    val started = SystemClock.elapsedRealtime()

    fun finish(durationSeconds: Double?) {
      if (finished) return
      finished = true
      handler.removeCallbacksAndMessages(null)
      player.release()
      done(durationSeconds)
    }

    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) = finish(null)
    })
    val poll = object : Runnable {
      override fun run() {
        if (finished) return
        if (player.currentPosition >= MIN_PROGRESS_MS) {
          val duration = player.duration
          finish(if (duration != C.TIME_UNSET && duration > 0) duration / 1000.0 else 0.0)
          return
        }
        if (SystemClock.elapsedRealtime() - started >= TIMEOUT_MS) {
          finish(null)
          return
        }
        handler.postDelayed(this, POLL_MS)
      }
    }
    player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
    player.prepare()
    player.play()
    handler.postDelayed(poll, POLL_MS)
  }
}
