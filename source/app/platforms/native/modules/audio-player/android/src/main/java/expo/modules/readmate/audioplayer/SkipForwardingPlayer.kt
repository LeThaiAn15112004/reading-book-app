@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])

package expo.modules.readmate.audioplayer

import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player

/**
 * The player the media session (notification, lock screen, headset buttons) sees (spec 022 research R5): next / previous
 * are a skip forward / back by the reader's lengths (an audiobook has one item, so "next track" means nothing), the seek
 * increments are the reader's, and a `stop` from a system surface (the paused notification swiped away) ends the session.
 */
class SkipForwardingPlayer(
  player: Player,
  private val skipBackSeconds: () -> Double,
  private val skipForwardSeconds: () -> Double,
  private val onSystemStop: () -> Unit,
  /**
   * Spec 026: next / previous CHAPTER FILE of a multi-chapter audiobook. True when the command was taken (the WebView
   * switches the track); false keeps the skip behaviour (single-file book, or no chapter in that direction).
   */
  private val trackCommand: (String) -> Boolean = { false },
) : ForwardingPlayer(player) {

  private fun durationOrNull(): Long? = duration.takeIf { it != C.TIME_UNSET && it > 0 }

  private fun skip(action: SkipMapping.Action) {
    when (action) {
      SkipMapping.Action.SKIP_FORWARD -> seekTo(SkipMapping.skipForward(currentPosition, skipForwardSeconds(), durationOrNull()))
      SkipMapping.Action.SKIP_BACK -> seekTo(SkipMapping.skipBack(currentPosition, skipBackSeconds(), durationOrNull()))
      SkipMapping.Action.PLAY_PAUSE -> if (isPlaying) pause() else play()
      SkipMapping.Action.NONE -> Unit
    }
  }

  override fun seekToNext() { if (!trackCommand("next")) skip(SkipMapping.actionFor("next")) }
  override fun seekToNextMediaItem() { if (!trackCommand("next")) skip(SkipMapping.actionFor("nextMediaItem")) }
  override fun seekToPrevious() { if (!trackCommand("previous")) skip(SkipMapping.actionFor("previous")) }
  override fun seekToPreviousMediaItem() { if (!trackCommand("previous")) skip(SkipMapping.actionFor("previousMediaItem")) }
  override fun seekForward() = skip(SkipMapping.actionFor("seekForward"))
  override fun seekBack() = skip(SkipMapping.actionFor("seekBack"))
  override fun getSeekBackIncrement(): Long = (skipBackSeconds() * 1000).toLong()
  override fun getSeekForwardIncrement(): Long = (skipForwardSeconds() * 1000).toLong()

  override fun getAvailableCommands(): Player.Commands =
    super.getAvailableCommands().buildUpon()
      .add(Player.COMMAND_SEEK_BACK)
      .add(Player.COMMAND_SEEK_FORWARD)
      .add(Player.COMMAND_SEEK_TO_NEXT)
      .add(Player.COMMAND_SEEK_TO_PREVIOUS)
      .build()

  override fun isCommandAvailable(command: Int): Boolean = when (command) {
    Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD, Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_PREVIOUS -> true
    else -> super.isCommandAvailable(command)
  }

  /** Only system surfaces call `stop` on this wrapper; the controller stops the inner player itself. */
  override fun stop() = onSystemStop()
}
