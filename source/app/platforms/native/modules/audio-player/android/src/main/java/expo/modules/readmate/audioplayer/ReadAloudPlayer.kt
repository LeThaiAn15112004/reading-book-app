@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import android.net.Uri
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.File

/**
 * What the media session (notification, lock screen, headset buttons) sees of Read Aloud (spec 020-6 research R8). It
 * is a view of [ReadAloudController]'s session, not a player: speech is `TextToSpeech`'s, and every command goes back to
 * the controller. Only play / pause and stop are offered as player commands — no seek, next or previous (FR-019f): a
 * sentence queue has no timeline to move along. Speed is a session command of [ReadAloudSessionGlue].
 *
 * Main thread only (the controller's thread); the controller calls [refresh] after every change it wants shown.
 */
class ReadAloudPlayer(
  looper: Looper,
  private val view: () -> View?,
  private val onPlay: () -> Unit,
  private val onPause: () -> Unit,
  private val onSystemStop: () -> Unit,
) : SimpleBasePlayer(looper) {

  /** The session as the system shows it. `coverFile` is set only when the book has a cover on disk. */
  data class View(
    val sessionId: String,
    val bookId: String,
    val status: String,
    val pauseReason: String?,
    val title: String,
    val author: String?,
    val chapterTitle: String?,
    val coverFile: File?,
  )

  fun refresh() = invalidateState()

  override fun getState(): State {
    val v = view() ?: return State.Builder()
      .setAvailableCommands(COMMANDS)
      .setAudioAttributes(ATTRIBUTES)
      .setPlaybackState(Player.STATE_IDLE)
      .build()
    // Waiting for the engine or for the WebView's next sentences: it means to play, so the system shows "buffering".
    val waiting = v.status == "starting" || (v.status == "paused" && v.pauseReason == "waitingForText")
    val playWhenReady = v.status == "playing" || waiting
    val metadata = MediaMetadata.Builder()
      .setTitle(v.title)
      .setArtist(v.author)
      .setSubtitle(v.chapterTitle)
      .setAlbumTitle(v.chapterTitle)
      .apply { v.coverFile?.let { setArtworkUri(Uri.fromFile(it)) } }
      .build()
    val item = MediaItemData.Builder(v.sessionId)
      .setMediaItem(MediaItem.Builder().setMediaId(v.bookId).setMediaMetadata(metadata).build())
      .setMediaMetadata(metadata)
      .build()
    return State.Builder()
      .setAvailableCommands(COMMANDS)
      .setAudioAttributes(ATTRIBUTES)
      .setPlaylist(listOf(item))
      .setCurrentMediaItemIndex(0)
      .setPlayWhenReady(playWhenReady, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
      .setPlaybackState(if (waiting) Player.STATE_BUFFERING else Player.STATE_READY)
      .build()
  }

  override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
    if (playWhenReady) onPlay() else onPause()
    return Futures.immediateVoidFuture()
  }

  /** Only system surfaces call `stop` here (a swiped paused notification, a headset stop key); the ✕ is a session command. */
  override fun handleStop(): ListenableFuture<*> {
    onSystemStop()
    return Futures.immediateVoidFuture()
  }

  override fun handleRelease(): ListenableFuture<*> = Futures.immediateVoidFuture()

  companion object {
    /**
     * FR-019f: play / pause, stop and the metadata — nothing that moves in the text. The timeline and current-item
     * commands only let controllers SEE the one item: without them Media3's notification manager gets an empty
     * timeline and never posts the notification (so the service never goes to the foreground either, and the system
     * stops it — and Read Aloud with it — soon after the app leaves the screen).
     */
    private val COMMANDS: Player.Commands = Player.Commands.Builder()
      .addAll(
        Player.COMMAND_PLAY_PAUSE,
        Player.COMMAND_STOP,
        Player.COMMAND_GET_METADATA,
        Player.COMMAND_GET_TIMELINE,
        Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
      )
      .build()

    /** Research R7: the same attributes as the engine's (`TextToSpeech.setAudioAttributes`). */
    private val ATTRIBUTES: AudioAttributes =
      AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build()
  }
}
