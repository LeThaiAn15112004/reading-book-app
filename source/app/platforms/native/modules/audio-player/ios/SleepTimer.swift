import Foundation

/// The native sleep timer's option (spec 022 research R4; contract `audio.setSleep`).
enum SleepOption: Equatable {
  case off
  /// Minutes chosen in the app: fires at this wall-clock time.
  case at(epochMs: Int64)
  /// "End of chapter": fires when playback reaches this position (the chapter's end, sent by the WebView).
  case position(seconds: Double)

  /// `{ kind: 'off' } | { kind: 'at', atEpochMs } | { kind: 'position', seconds }`; anything else is `off`.
  static func parse(_ raw: [String: Any]) -> SleepOption {
    switch raw["kind"] as? String {
    case "at": return (raw["atEpochMs"] as? NSNumber).map { .at(epochMs: $0.int64Value) } ?? .off
    case "position": return (raw["seconds"] as? NSNumber).map { .position(seconds: $0.doubleValue) } ?? .off
    default: return .off
    }
  }
}

/// Pure, as Android `SleepTimer.kt`: the player's ticker (which runs while playing, also in the background) calls `check`
/// with the current position; it answers true exactly once, when the timer fires, and the timer is off afterwards. A seek
/// past a position timer fires it at the next check; a seek back before it keeps it.
final class SleepTimer {
  /// Same margin as the store's end-of-chapter check (`sleepChapterEnd - 0.3`).
  static let positionMarginSeconds = 0.3

  private(set) var option: SleepOption = .off
  private let clock: () -> Int64

  init(clock: @escaping () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }) {
    self.clock = clock
  }

  func set(_ next: SleepOption) { option = next }
  func cancel() { option = .off }

  func check(_ positionSeconds: Double) -> Bool {
    let fire: Bool
    switch option {
    case .off: fire = false
    case .at(let epochMs): fire = clock() >= epochMs
    case .position(let seconds): fire = positionSeconds >= seconds - Self.positionMarginSeconds
    }
    if fire { option = .off }
    return fire
  }
}

/// The chapter-title rule of Android `SkipMapping` (the Now Playing subtitle follows the position) and its clamped skips.
struct ChapterMark: Equatable {
  let startSeconds: Double
  let title: String

  static func parse(_ raw: [Any]) -> [ChapterMark] {
    raw.compactMap { item in
      guard let m = item as? [String: Any], let start = (m["startSeconds"] as? NSNumber)?.doubleValue else { return nil }
      return ChapterMark(startSeconds: start, title: m["title"] as? String ?? "")
    }
  }

  /// The title of the chapter the position is in (the last start ≤ position), or nil (before the first, or none).
  static func titleAt(_ chapters: [ChapterMark], _ positionSeconds: Double) -> String? {
    var found: ChapterMark?
    for c in chapters where c.startSeconds <= positionSeconds && (found == nil || c.startSeconds >= found!.startSeconds) {
      found = c
    }
    guard let title = found?.title, !title.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
    return title
  }

  /// `position + delta`, kept within `0 … duration` (an unknown duration only keeps it ≥ 0).
  static func clamp(_ seconds: Double, duration: Double?) -> Double {
    let upper = (duration ?? 0) > 0 ? duration! : Double.greatestFiniteMagnitude
    return min(max(seconds, 0), upper)
  }
}
