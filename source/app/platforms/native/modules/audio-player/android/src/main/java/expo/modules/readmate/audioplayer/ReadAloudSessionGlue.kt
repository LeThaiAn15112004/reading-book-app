@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Looper
import android.os.PowerManager
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.File

/**
 * What Read Aloud shows to the system (spec 020-6 research R7 / R8), kept out of [ReadAloudController] so the controller
 * stays about speech:
 * - **media session** over [ReadAloudPlayer] (id `readmate-read-aloud-<sessionId>`, session activity = the app's launch
 *   intent), published by spec 022's [AudioPlayerService] — the app keeps ONE media service. The notification has three
 *   buttons: speed (custom command [SPEED_ACTION], slot "back", its icon shows the current step), play / pause in the
 *   central slot (`COMMAND_PLAY_PAUSE`) and ■ stop (custom command [STOP_ACTION], slot "forward"), labelled in the app
 *   language by the WebView;
 * - **audio focus + becoming noisy** through [ReadAloudFocus];
 * - **the audiobook's session** (research R8, task T031): unpublished while Read Aloud is on and published again at its
 *   end, so only one media notification shows; its player and position are kept;
 * - **a partial wake lock** while reading, so the main thread keeps answering the engine's callbacks (the next sentence
 *   is queued from `onDone`) with the screen off; released on every pause and at the end.
 *
 * Main thread only.
 */
internal object ReadAloudSessionGlue {
  const val STOP_ACTION = "readmate.readAloud.stop"
  const val SPEED_ACTION = "readmate.readAloud.speed"
  private val STOP_COMMAND = SessionCommand(STOP_ACTION, Bundle.EMPTY)
  private val SPEED_COMMAND = SessionCommand(SPEED_ACTION, Bundle.EMPTY)

  /** The speed icons, index-aligned with [ReadAloudRates.STEPS] (generated stroke digits, `res/drawable`). */
  private val SPEED_ICONS = intArrayOf(
    R.drawable.readmate_read_aloud_speed_0_75,
    R.drawable.readmate_read_aloud_speed_1,
    R.drawable.readmate_read_aloud_speed_1_25,
    R.drawable.readmate_read_aloud_speed_1_5,
    R.drawable.readmate_read_aloud_speed_2,
  )
  /** Renewed on every change while reading; a stuck session can hold the CPU for at most this long. */
  private const val WAKE_LOCK_MS = 10 * 60 * 1000L

  var mediaSession: MediaSession? = null
    private set

  private var context: Context? = null
  private var player: ReadAloudPlayer? = null
  private var focus: ReadAloudFocus? = null
  private var wakeLock: PowerManager.WakeLock? = null
  /** The speed step the buttons were last built for: they are rebuilt only when it changes. */
  private var buttonsRateIndex = -1

  fun open(ctx: Context, session: ReadAloudController.Session) {
    close(final = false)
    val app = ctx.applicationContext
    context = app
    AudioPlayerController.suspendSessionForReadAloud()

    focus = ReadAloudFocus(
      app,
      pauseReason = { ReadAloudController.session?.pauseReason },
      onPause = { reason -> ReadAloudController.systemPause(reason) },
      onResume = { ReadAloudController.systemPlay() },
    )

    val readAloudPlayer = ReadAloudPlayer(
      Looper.getMainLooper(),
      view = { view(app) },
      onPlay = { ReadAloudController.systemPlay() },
      onPause = { ReadAloudController.systemPause("user") },
      onSystemStop = { ReadAloudController.systemStop("dismissed") },
    )
    player = readAloudPlayer
    val builder = MediaSession.Builder(app, readAloudPlayer)
      .setId("readmate-read-aloud-${session.sessionId}")
      .setCallback(callback(session))
    launchIntent(app)?.let { builder.setSessionActivity(it) }
    val media = builder.build()
    buttonsRateIndex = ReadAloudRates.indexOf(session.rate)
    media.setMediaButtonPreferences(buttons(session))
    mediaSession = media
    ReadAloudController.onSessionChanged = { refresh() }
    publish(app, media)
  }

  /**
   * Removes the session from the system. [final] = Read Aloud is over (not replaced by a new `start`): the audiobook's
   * session comes back and the service stops if nothing else uses it. A replacement keeps both, so the service is not
   * stopped just before the new session is published into it.
   */
  fun close(final: Boolean = true) {
    ReadAloudController.onSessionChanged = null
    focus?.release()
    focus = null
    releaseWakeLock()
    val media = mediaSession
    mediaSession = null
    media?.let { AudioPlayerService.instance?.unpublish(it) }
    media?.release()
    player = null
    val ctx = context ?: return
    context = null
    if (!final) return
    AudioPlayerController.restoreSessionAfterReadAloud(ctx)
    // The service stays while the audiobook still has a session; otherwise its job is done.
    if (AudioPlayerController.mediaSession == null) AudioPlayerService.instance?.stopSelf()
  }

  /** True when reading may start now. */
  fun requestFocus(): Boolean = focus?.request() ?: true

  fun abandonFocus() {
    focus?.abandon()
  }

  /** Status or chapter changed: the system surfaces, the noisy receiver and the wake lock follow. */
  private fun refresh() {
    player?.refresh()
    val s = ReadAloudController.session
    val media = mediaSession
    if (s != null && media != null && ReadAloudRates.indexOf(s.rate) != buttonsRateIndex) {
      buttonsRateIndex = ReadAloudRates.indexOf(s.rate)
      media.setMediaButtonPreferences(buttons(s))
    }
    val reading = ReadAloudController.isPlayingOrStarting()
    focus?.setReading(reading)
    if (reading) holdWakeLock() else releaseWakeLock()
  }

  private fun view(ctx: Context): ReadAloudPlayer.View? {
    val s = ReadAloudController.session ?: return null
    val cover = File(File(ctx.filesDir, "covers"), "${s.bookId}.png")
    return ReadAloudPlayer.View(
      sessionId = s.sessionId,
      bookId = s.bookId,
      status = s.status,
      pauseReason = s.pauseReason,
      title = s.title,
      author = s.author,
      chapterTitle = s.chapterTitle,
      coverFile = if (s.hasCover && cover.isFile) cover else null,
    )
  }

  private fun callback(session: ReadAloudController.Session) = object : MediaSession.Callback {
    /** Every controller (notification, lock screen, Bluetooth, Android Auto) gets the speed and stop commands and the buttons. */
    override fun onConnect(media: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
      MediaSession.ConnectionResult.AcceptedResultBuilder(media)
        .setAvailableSessionCommands(
          MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon().add(STOP_COMMAND).add(SPEED_COMMAND).build(),
        )
        .setMediaButtonPreferences(buttons(ReadAloudController.session ?: session))
        .build()

    override fun onCustomCommand(
      media: MediaSession,
      controller: MediaSession.ControllerInfo,
      customCommand: SessionCommand,
      args: Bundle,
    ): ListenableFuture<SessionResult> {
      when (customCommand.customAction) {
        STOP_ACTION -> ReadAloudController.systemStop("stopped")
        SPEED_ACTION -> ReadAloudController.systemCycleRate()
        else -> return super.onCustomCommand(media, controller, customCommand, args)
      }
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }
  }

  /**
   * Speed (left of play / pause) and ■ stop (right of it), labelled in the app language by the WebView
   * (`start.labels.speed` per step, `start.labels.stop`, FR-015). The speed icon shows the current step.
   */
  private fun buttons(session: ReadAloudController.Session): ImmutableList<CommandButton> {
    val step = ReadAloudRates.indexOf(session.rate)
    val speed = CommandButton.Builder(CommandButton.ICON_PLAYBACK_SPEED)
      .setCustomIconResId(SPEED_ICONS[step])
      .setSessionCommand(SPEED_COMMAND)
      .setDisplayName(session.labels["speed.$step"] ?: "Reading speed")
      .setSlots(CommandButton.SLOT_BACK)
      .build()
    return ImmutableList.of(speed, stopButton(session))
  }

  private fun stopButton(session: ReadAloudController.Session): CommandButton =
    CommandButton.Builder(CommandButton.ICON_STOP)
      .setSessionCommand(STOP_COMMAND)
      .setDisplayName(session.labels["stop"] ?: "Stop reading aloud")
      .setSlots(CommandButton.SLOT_FORWARD)
      .build()

  /** Like spec 022's `AudioPlayerController.startService`: publish into the running service, or start it. */
  private fun publish(ctx: Context, media: MediaSession) {
    val running = AudioPlayerService.instance
    if (running != null) {
      running.publish(media)
      return
    }
    try {
      // Read Aloud starts from a tap in the reader (foreground), so a plain start is allowed; Media3 moves the service
      // to the foreground (type mediaPlayback) once the player reports it is playing. `onCreate` adds this session.
      ctx.startService(Intent(ctx, AudioPlayerService::class.java))
    } catch (_: IllegalStateException) {
      // Not allowed from the background: reading still works, the notification comes once the app is in front again.
    }
  }

  private fun holdWakeLock() {
    val ctx = context ?: return
    val lock = wakeLock ?: (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "readmate:readAloud")
      .apply { setReferenceCounted(false) }
      .also { wakeLock = it }
    lock.acquire(WAKE_LOCK_MS)
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
  }

  private fun launchIntent(ctx: Context): PendingIntent? {
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
    return PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}
