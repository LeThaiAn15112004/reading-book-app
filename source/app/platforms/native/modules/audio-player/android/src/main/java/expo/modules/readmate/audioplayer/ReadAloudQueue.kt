package expo.modules.readmate.audioplayer

/**
 * One spoken unit as the WebView sends it (`readAloud.start` / `append` / `restart`): `key` = "<spine>:<segment>". The
 * batch's language and chapter title are copied onto each of its items.
 */
data class ReadAloudItem(val key: String, val text: String, val lang: String = "", val chapterTitle: String? = null)

/**
 * The native read-aloud queue (spec 020-6 research R3 / R5): the sentences still to speak, the current one first. Held
 * natively so reading goes on while the WebView is suspended; the WebView tops it up on `needText`. Pure Kotlin (no
 * Android import), JVM-tested. Items already spoken are dropped, so memory follows the look-ahead, not the book.
 */
class ReadAloudQueue(items: List<ReadAloudItem>, endOfBook: Boolean) {
  private val items = ArrayDeque<ReadAloudItem>()
  private var totalChars = 0

  /** The last section of the book has been queued: running dry then means the end of the book. */
  var endOfBook: Boolean = endOfBook
    private set

  init {
    restart(items, endOfBook)
  }

  fun current(): ReadAloudItem? = items.firstOrNull()

  fun next(): ReadAloudItem? = items.getOrNull(1)

  /** Drops the current item; answers the new current one (null = nothing left). */
  fun advance(): ReadAloudItem? {
    items.removeFirstOrNull()?.let { totalChars -= it.text.length }
    return current()
  }

  fun isDrained(): Boolean = items.isEmpty()

  fun queuedCharsAfterCurrent(): Int = totalChars - (current()?.text?.length ?: 0)

  /** Adds after the last item; refuses (unchanged) when more than [MAX_QUEUED_CHARS] would be queued. */
  fun append(more: List<ReadAloudItem>, endOfBook: Boolean) {
    val added = more.sumOf { it.text.length }
    require(totalChars + added <= MAX_QUEUED_CHARS) { "more than $MAX_QUEUED_CHARS queued characters" }
    items.addAll(more)
    totalChars += added
    this.endOfBook = endOfBook
  }

  /** Replaces everything (a page turned by hand, research R10). */
  fun restart(fresh: List<ReadAloudItem>, endOfBook: Boolean) {
    val chars = fresh.sumOf { it.text.length }
    require(chars <= MAX_QUEUED_CHARS) { "more than $MAX_QUEUED_CHARS queued characters" }
    items.clear()
    items.addAll(fresh)
    totalChars = chars
    this.endOfBook = endOfBook
  }

  /** The current item from the word that holds [wordOffset] (Android TTS cannot pause: resume re-speaks from there). */
  fun resumeText(wordOffset: Int): String {
    val text = current()?.text ?: return ""
    return text.substring(wordStart(text, wordOffset))
  }

  /** Fewer than [lowWater] characters wait after the current item and the book is not queued to its end. */
  fun needsText(lowWater: Int): Boolean = !endOfBook && queuedCharsAfterCurrent() < lowWater

  companion object {
    /** contracts/host-read-aloud.md: a session holds at most 200 000 characters. */
    const val MAX_QUEUED_CHARS = 200_000

    /** Start of the word at or before [offset]; an offset outside the text → 0 (the whole text). */
    fun wordStart(text: String, offset: Int): Int {
      if (offset <= 0 || offset >= text.length) return 0
      var i = offset
      while (i > 0 && !text[i - 1].isWhitespace()) i--
      return i
    }
  }
}
