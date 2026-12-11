package expo.modules.readmate.audioplayer

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs

/** One entry of `{documents}/audio-checkpoint.json` (spec 022 data-model "Playback checkpoint"). */
data class CheckpointEntry(
  val bookId: String,
  val positionSeconds: Double,
  val durationSeconds: Double?,
  val playbackRate: Double,
  val updatedAt: String,
  /** Spec 026: the chapter file of a multi-chapter audiobook (a basename); null for a single-file one. */
  val trackFile: String? = null,
)

/**
 * The native progress checkpoint (research R3): one entry per book (latest wins), written atomically (temp + rename, so a
 * crash in between leaves the previous file valid), every [INTERVAL_MS] while playing if the position moved by at least
 * [MIN_MOVE_SECONDS], and at once on pause / seek / rate / end / sleep / close. The WebView reads the entries and removes
 * each one with [ack] and the same `updatedAt`. An unreadable file reads as empty and is rewritten on the next write.
 */
class CheckpointWriter(private val file: File, private val clock: () -> Long = System::currentTimeMillis) {
  private var lastWriteMs: Long? = null
  private var lastWriteBook: String? = null
  private var lastWritePosition: Double? = null
  private var lastStampMs: Long = 0

  /** Called by the ticker while playing; writes only on the interval rule. True when it wrote. */
  @Synchronized
  fun onTick(bookId: String, positionSeconds: Double, durationSeconds: Double?, playbackRate: Double, trackFile: String? = null): Boolean {
    val now = clock()
    val last = lastWriteMs
    if (last != null && lastWriteBook == bookId && now - last < INTERVAL_MS) return false
    val lastPosition = lastWritePosition
    if (lastWriteBook == bookId && lastPosition != null && abs(positionSeconds - lastPosition) < MIN_MOVE_SECONDS) return false
    writeNow(bookId, positionSeconds, durationSeconds, playbackRate, trackFile)
    return true
  }

  /** Write this book's entry now (pause, seek, rate, end, sleep, close, task removed, service destroyed). */
  @Synchronized
  fun writeNow(bookId: String, positionSeconds: Double, durationSeconds: Double?, playbackRate: Double, trackFile: String? = null): CheckpointEntry {
    // Stamps strictly increase, so a later write is always "newer" than the one the WebView may be acknowledging.
    val stampMs = maxOf(clock(), lastStampMs + 1)
    lastStampMs = stampMs
    val entry = CheckpointEntry(bookId, positionSeconds, durationSeconds, playbackRate, iso(stampMs), trackFile)
    val entries = read().filter { it.bookId != bookId } + entry
    save(entries)
    lastWriteMs = clock()
    lastWriteBook = bookId
    lastWritePosition = positionSeconds
    return entry
  }

  @Synchronized
  fun read(): List<CheckpointEntry> {
    if (!file.exists()) return emptyList()
    return try {
      val root = JSONObject(file.readText())
      if (root.optInt("v") != 1) return emptyList()
      val array = root.optJSONArray("entries") ?: return emptyList()
      (0 until array.length()).mapNotNull { i -> parse(array.optJSONObject(i)) }
    } catch (_: Exception) {
      emptyList()
    }
  }

  /** Remove the entry of this book only if its `updatedAt` matches (a newer write is kept). True when removed. */
  @Synchronized
  fun ack(bookId: String, updatedAt: String): Boolean {
    val entries = read()
    val kept = entries.filterNot { it.bookId == bookId && it.updatedAt == updatedAt }
    if (kept.size == entries.size) return false
    save(kept)
    return true
  }

  /** Drop a book's entry whatever its stamp (the book was removed). */
  @Synchronized
  fun drop(bookId: String) {
    val entries = read()
    if (entries.any { it.bookId == bookId }) save(entries.filter { it.bookId != bookId })
    if (lastWriteBook == bookId) {
      lastWriteBook = null
      lastWriteMs = null
      lastWritePosition = null
    }
  }

  private fun save(entries: List<CheckpointEntry>) {
    val array = JSONArray()
    for (e in entries) {
      val o = JSONObject()
      o.put("bookId", e.bookId)
      o.put("positionSeconds", e.positionSeconds)
      o.put("durationSeconds", e.durationSeconds ?: JSONObject.NULL)
      o.put("playbackRate", e.playbackRate)
      o.put("updatedAt", e.updatedAt)
      e.trackFile?.let { o.put("trackFile", it) }
      array.put(o)
    }
    val root = JSONObject()
    root.put("v", 1)
    root.put("entries", array)
    file.parentFile?.mkdirs()
    val temp = File(file.parentFile, "${file.name}.tmp")
    temp.writeText(root.toString())
    if (!temp.renameTo(file)) {
      // Some file systems do not replace on rename: remove the old file, then rename again.
      file.delete()
      if (!temp.renameTo(file)) throw IllegalStateException("Could not replace ${file.name}")
    }
  }

  private fun parse(o: JSONObject?): CheckpointEntry? {
    if (o == null) return null
    val bookId = o.optString("bookId", "")
    val updatedAt = o.optString("updatedAt", "")
    val position = o.optDouble("positionSeconds", Double.NaN)
    val rate = o.optDouble("playbackRate", Double.NaN)
    if (bookId.isEmpty() || updatedAt.isEmpty() || !position.isFinite() || !rate.isFinite()) return null
    val duration = if (o.isNull("durationSeconds")) null else o.optDouble("durationSeconds", Double.NaN).takeIf { it.isFinite() && it > 0 }
    val trackFile = o.optString("trackFile", "").takeIf { TRACK_FILE.matches(it) }
    return CheckpointEntry(bookId, position, duration, rate, updatedAt, trackFile)
  }

  companion object {
    const val FILE_NAME = "audio-checkpoint.json"
    const val INTERVAL_MS = 5_000L
    const val MIN_MOVE_SECONDS = 1.0
    /** Core `chapterFileName` (spec 026): `NNNN-xxxxxxxx.ext`, a basename only. */
    val TRACK_FILE = Regex("^[0-9]{4,6}-[0-9a-f]{8}\\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$")

    fun iso(epochMs: Long): String {
      val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
      format.timeZone = TimeZone.getTimeZone("UTC")
      return format.format(Date(epochMs))
    }
  }
}
