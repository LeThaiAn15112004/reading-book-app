import Foundation

/// One entry of `{Documents}/audio-checkpoint.json` (spec 022 data-model "Playback checkpoint"; spec 027: the same file
/// and keys as Android `CheckpointWriter.kt`).
struct CheckpointEntry: Equatable {
  let bookId: String
  let positionSeconds: Double
  let durationSeconds: Double?
  let playbackRate: Double
  let updatedAt: String
  /// Spec 026: the chapter file of a multi-chapter audiobook (a basename); nil for a single-file one.
  let trackFile: String?
}

/// The native progress checkpoint (spec 022 research R3, spec 027 R4): one entry per book (latest wins), written
/// atomically (`Data.write(.atomic)`: a crash in between leaves the previous file valid), every `intervalMs` while playing
/// if the position moved by at least `minMoveSeconds`, and at once on pause / seek / rate / end / sleep / close /
/// background. The WebView reads the entries and removes each one with `ack` and the same `updatedAt`. An unreadable file
/// reads as empty and is rewritten on the next write. Foundation only (the Swift checks compile it).
final class CheckpointWriter {
  static let fileName = "audio-checkpoint.json"
  static let intervalMs: Int64 = 5_000
  static let minMoveSeconds = 1.0

  private let file: URL
  private let clock: () -> Int64
  private let lock = NSLock()
  private var lastWriteMs: Int64?
  private var lastWriteBook: String?
  private var lastWritePosition: Double?
  private var lastStampMs: Int64 = 0

  init(file: URL, clock: @escaping () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }) {
    self.file = file
    self.clock = clock
  }

  /// Called by the ticker while playing; writes only on the interval rule. True when it wrote.
  @discardableResult
  func onTick(_ bookId: String, _ positionSeconds: Double, _ durationSeconds: Double?, _ playbackRate: Double, _ trackFile: String?) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    let now = clock()
    if let last = lastWriteMs, lastWriteBook == bookId, now - last < Self.intervalMs { return false }
    if lastWriteBook == bookId, let lastPosition = lastWritePosition, abs(positionSeconds - lastPosition) < Self.minMoveSeconds {
      return false
    }
    writeLocked(bookId, positionSeconds, durationSeconds, playbackRate, trackFile)
    return true
  }

  /// Write this book's entry now.
  @discardableResult
  func writeNow(_ bookId: String, _ positionSeconds: Double, _ durationSeconds: Double?, _ playbackRate: Double, _ trackFile: String?) -> CheckpointEntry {
    lock.lock()
    defer { lock.unlock() }
    return writeLocked(bookId, positionSeconds, durationSeconds, playbackRate, trackFile)
  }

  func read() -> [CheckpointEntry] {
    lock.lock()
    defer { lock.unlock() }
    return readLocked()
  }

  /// Remove the entry of this book only if its `updatedAt` matches (a newer write is kept). True when removed.
  @discardableResult
  func ack(_ bookId: String, _ updatedAt: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    let entries = readLocked()
    let kept = entries.filter { !($0.bookId == bookId && $0.updatedAt == updatedAt) }
    if kept.count == entries.count { return false }
    save(kept)
    return true
  }

  /// Drop a book's entry whatever its stamp (the book was removed).
  func drop(_ bookId: String) {
    lock.lock()
    defer { lock.unlock() }
    let entries = readLocked()
    if entries.contains(where: { $0.bookId == bookId }) { save(entries.filter { $0.bookId != bookId }) }
    if lastWriteBook == bookId {
      lastWriteBook = nil
      lastWriteMs = nil
      lastWritePosition = nil
    }
  }

  // MARK: internals (lock held)

  @discardableResult
  private func writeLocked(_ bookId: String, _ positionSeconds: Double, _ durationSeconds: Double?, _ playbackRate: Double, _ trackFile: String?) -> CheckpointEntry {
    // Stamps strictly increase, so a later write is always "newer" than the one the WebView may be acknowledging.
    let stampMs = max(clock(), lastStampMs + 1)
    lastStampMs = stampMs
    let entry = CheckpointEntry(
      bookId: bookId, positionSeconds: positionSeconds, durationSeconds: durationSeconds, playbackRate: playbackRate,
      updatedAt: Self.iso(stampMs), trackFile: trackFile)
    save(readLocked().filter { $0.bookId != bookId } + [entry])
    lastWriteMs = clock()
    lastWriteBook = bookId
    lastWritePosition = positionSeconds
    return entry
  }

  private func readLocked() -> [CheckpointEntry] {
    guard let data = try? Data(contentsOf: file),
      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      (root["v"] as? NSNumber)?.intValue == 1,
      let array = root["entries"] as? [Any]
    else { return [] }
    return array.compactMap { Self.parse($0 as? [String: Any]) }
  }

  private func save(_ entries: [CheckpointEntry]) {
    let array: [[String: Any]] = entries.map { e in
      var o: [String: Any] = [
        "bookId": e.bookId,
        "positionSeconds": e.positionSeconds,
        "durationSeconds": e.durationSeconds.map { $0 as Any } ?? NSNull(),
        "playbackRate": e.playbackRate,
        "updatedAt": e.updatedAt,
      ]
      if let track = e.trackFile { o["trackFile"] = track }
      return o
    }
    guard let data = try? JSONSerialization.data(withJSONObject: ["v": 1, "entries": array]) else { return }
    try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? data.write(to: file, options: .atomic)
  }

  private static func parse(_ o: [String: Any]?) -> CheckpointEntry? {
    guard let o,
      let bookId = o["bookId"] as? String, !bookId.isEmpty,
      let updatedAt = o["updatedAt"] as? String, !updatedAt.isEmpty,
      let position = (o["positionSeconds"] as? NSNumber)?.doubleValue, position.isFinite,
      let rate = (o["playbackRate"] as? NSNumber)?.doubleValue, rate.isFinite
    else { return nil }
    let duration = (o["durationSeconds"] as? NSNumber)?.doubleValue
    let track = (o["trackFile"] as? String).flatMap { AudioPaths.isTrackFileName($0) ? $0 : nil }
    return CheckpointEntry(
      bookId: bookId, positionSeconds: position,
      durationSeconds: duration.flatMap { $0.isFinite && $0 > 0 ? $0 : nil },
      playbackRate: rate, updatedAt: updatedAt, trackFile: track)
  }

  static func iso(_ epochMs: Int64) -> String {
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.timeZone = TimeZone(identifier: "UTC")
    format.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
    return format.string(from: Date(timeIntervalSince1970: Double(epochMs) / 1000))
  }
}
