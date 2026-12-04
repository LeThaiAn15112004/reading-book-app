package expo.modules.readmate.audioplayer

/** One chapter start as the WebView sends it (`audio.setSessionInfo` / `audio.open`). */
data class ChapterMark(val startSeconds: Double, val title: String)

/**
 * Pure rules of the system controls (spec 022 research R5): next / previous (notification, lock screen, headset
 * `KEYCODE_MEDIA_NEXT` / `PREVIOUS`, which Media3 turns into `seekToNext` / `seekToPrevious`) are a skip forward / back by
 * the session's lengths, clamped to the file; the notification's subtitle is the chapter at the position.
 */
object SkipMapping {
  /** `position + delta`, kept within `0 … duration` (an unknown duration only keeps it ≥ 0). */
  fun target(positionMs: Long, deltaMs: Long, durationMs: Long?): Long {
    val raw = positionMs + deltaMs
    val upper = if (durationMs != null && durationMs > 0) durationMs else Long.MAX_VALUE
    return raw.coerceIn(0L, upper)
  }

  fun skipForward(positionMs: Long, skipForwardSeconds: Double, durationMs: Long?): Long =
    target(positionMs, (skipForwardSeconds * 1000).toLong(), durationMs)

  fun skipBack(positionMs: Long, skipBackSeconds: Double, durationMs: Long?): Long =
    target(positionMs, -(skipBackSeconds * 1000).toLong(), durationMs)

  /** The title of the chapter the position is in (the last start ≤ position), or null (before the first, or none). */
  fun chapterTitleAt(chapters: List<ChapterMark>, positionSeconds: Double): String? {
    var found: ChapterMark? = null
    for (c in chapters) {
      if (c.startSeconds <= positionSeconds && (found == null || c.startSeconds >= found.startSeconds)) found = c
    }
    return found?.title?.takeIf { it.isNotBlank() }
  }

  /** What a transport command does in an audiobook. */
  enum class Action { PLAY_PAUSE, SKIP_BACK, SKIP_FORWARD, NONE }

  /** The player command → action table used by [SkipForwardingPlayer]. */
  fun actionFor(command: String): Action = when (command) {
    "next", "nextMediaItem", "seekForward" -> Action.SKIP_FORWARD
    "previous", "previousMediaItem", "seekBack" -> Action.SKIP_BACK
    "playPause" -> Action.PLAY_PAUSE
    else -> Action.NONE
  }
}
