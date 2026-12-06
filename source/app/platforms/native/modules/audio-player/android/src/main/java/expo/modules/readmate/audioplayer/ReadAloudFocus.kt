package expo.modules.readmate.audioplayer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat

/**
 * Audio focus and "becoming noisy" for Read Aloud (spec 020-6 research R7). `TextToSpeech` does not handle focus, so
 * this does, with the engine's own attributes (media usage, speech content):
 * - focus is requested when reading starts or resumes, and abandoned on a pause, a stop or the end — EXCEPT a `ducked`
 *   pause, which keeps it so the `GAIN` that resumes it arrives;
 * - every focus change goes through the pure [ReadAloudFocusDecision] with the session's current pause reason, so a
 *   call or another app's music never resumes reading, and a short sound of another app does once it is over;
 * - headphones unplugged / Bluetooth gone (`ACTION_AUDIO_BECOMING_NOISY`) pauses as `noisy`; the receiver is registered
 *   only while reading.
 *
 * Main thread only.
 */
internal class ReadAloudFocus(
  context: Context,
  private val pauseReason: () -> String?,
  private val onPause: (reason: String) -> Unit,
  private val onResume: () -> Unit,
) {
  private val ctx = context.applicationContext
  private val audioManager = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private var held = false
  private var noisyRegistered = false

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    // Delivered on the main thread (the handler below; the pre-26 path posts it).
    handler.post { onFocusChange(change) }
  }

  private val request: AudioFocusRequest? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        // A voice lowered under another voice is not understandable: we pause instead (research R7).
        .setWillPauseWhenDucked(true)
        .setOnAudioFocusChangeListener(focusListener, handler)
        .build()
    } else {
      null
    }

  private val noisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) handler.post { onPause("noisy") }
    }
  }

  /** True when reading may start now (focus granted or already held). */
  fun request(): Boolean {
    if (held) return true
    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioManager.requestAudioFocus(request!!)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }
    held = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    return held
  }

  fun abandon() {
    if (!held) return
    held = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioManager.abandonAudioFocusRequest(request!!)
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(focusListener)
    }
  }

  /** The "becoming noisy" receiver follows the session: registered while it reads, gone otherwise. */
  fun setReading(reading: Boolean) {
    if (reading && !noisyRegistered) {
      ContextCompat.registerReceiver(
        ctx,
        noisyReceiver,
        IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
        ContextCompat.RECEIVER_NOT_EXPORTED,
      )
      noisyRegistered = true
    } else if (!reading && noisyRegistered) {
      ctx.unregisterReceiver(noisyReceiver)
      noisyRegistered = false
    }
  }

  fun release() {
    setReading(false)
    abandon()
  }

  private fun onFocusChange(change: Int) {
    when (ReadAloudFocusDecision.decide(change, pauseReason())) {
      ReadAloudFocusDecision.Action.PAUSE_FOCUS_LOST -> {
        // A lasting loss: the system took focus away, nothing to abandon later.
        if (change == AudioManager.AUDIOFOCUS_LOSS) held = false
        onPause("focusLost")
      }
      ReadAloudFocusDecision.Action.PAUSE_DUCKED -> onPause("ducked")
      ReadAloudFocusDecision.Action.RESUME -> onResume()
      ReadAloudFocusDecision.Action.NONE -> Unit
    }
  }
}
