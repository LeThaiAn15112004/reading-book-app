import AVFoundation
import UIKit

/// Thrown to JS with a stable `code` (contract host-audio-service: NOT_FOUND, NO_SESSION, NOT_PLAYABLE, …).
struct AudioPlayerError: Error {
  let code: String
  let message: String
}

/// What `audio.open` carries, already validated by the host.
struct AudioOpenOptions {
  let bookId: String
  /// Spec 026: a chapter file of a multi-chapter audiobook (validated basename); nil = `books/{id}/file`.
  let trackFile: String?
  let startSeconds: Double
  let playbackRate: Double
  let volume: Double
  let muted: Bool
  let skipBackSeconds: Double
  let skipForwardSeconds: Double
  let title: String
  let author: String?
  let hasCover: Bool
  let chapters: [ChapterMark]

  static func parse(_ o: [String: Any]) throws -> AudioOpenOptions {
    func number(_ key: String) throws -> Double {
      guard let n = (o[key] as? NSNumber)?.doubleValue, n.isFinite else {
        throw AudioPlayerError(code: "INVALID_ARGUMENT", message: "Bad \(key)")
      }
      return n
    }
    guard let bookId = o["bookId"] as? String else { throw AudioPlayerError(code: "INVALID_ARGUMENT", message: "Bad bookId") }
    let metadata = o["metadata"] as? [String: Any] ?? [:]
    return AudioOpenOptions(
      bookId: bookId,
      trackFile: o["trackFile"] as? String,
      startSeconds: try number("startSeconds"),
      playbackRate: try number("playbackRate"),
      volume: try number("volume"),
      muted: o["muted"] as? Bool ?? false,
      skipBackSeconds: try number("skipBackSeconds"),
      skipForwardSeconds: try number("skipForwardSeconds"),
      title: metadata["title"] as? String ?? "",
      author: metadata["author"] as? String,
      hasCover: metadata["hasCover"] as? Bool ?? false,
      chapters: ChapterMark.parse(o["chapters"] as? [Any] ?? []))
  }
}

/// The ONE listening session of the app on iPhone (spec 027 research R1; the iOS side of Android
/// `AudioPlayerController.kt`, same requests, results, states and events): one `AVPlayer`, owned here (process-wide, main
/// queue only), surviving a WebView reload so the WebView can attach again. State machine: none → opening → ready ⇄
/// playing → ended, error. A chapter of the SAME book is swapped on the same player with `replaceCurrentItem` (spec 026:
/// short gap). Writes the progress checkpoint (R4), runs the sleep timer, drives Now Playing / remote commands (R3) and the
/// audio session (R2), and sends events to the module (`time` only while the app is active).
///
/// Spec 020-6: while Read Aloud speaks, this session is paused and its system controls are handed to Read Aloud
/// (`suspendSessionForReadAloud`), and handed back when it ends (`restoreSessionAfterReadAloud`).
final class AudioPlayerController: NSObject {
  static let shared = AudioPlayerController()
  private static let tickSeconds = 0.25

  /// Set by the module while it is alive; events are dropped when there is none (the WebView resyncs with `state`).
  var listener: (([String: Any?]) -> Void)?

  private final class Session {
    /// Lowercase, as Android's `UUID.toString()`: the host and the bridge compare ids as lowercase strings.
    let sessionId = UUID().uuidString.lowercased()
    let bookId: String
    let trackFile: String?
    var skipBackSeconds: Double
    var skipForwardSeconds: Double
    var title: String
    var author: String?
    var hasCover: Bool
    var chapters: [ChapterMark]
    var volume: Double
    var muted: Bool
    var rate: Double
    var prepared = false
    var failed = false
    var ended = false
    /// The start position, applied once the item is ready (an item cannot seek before).
    var pendingStart: Double?
    /// Spec 026: whether the WebView has a chapter file before / after this one (system next / previous).
    var hasPreviousTrack = false
    var hasNextTrack = false

    init(_ o: AudioOpenOptions, rate: Double) {
      bookId = o.bookId
      trackFile = o.trackFile
      skipBackSeconds = o.skipBackSeconds
      skipForwardSeconds = o.skipForwardSeconds
      title = o.title
      author = o.author
      hasCover = o.hasCover
      chapters = o.chapters
      volume = o.volume
      muted = o.muted
      self.rate = rate
      pendingStart = o.startSeconds
    }
  }

  private var player: AVPlayer?
  private var session: Session?
  private lazy var checkpoint = CheckpointWriter(file: AudioPaths.documents.appendingPathComponent(CheckpointWriter.fileName))
  private let sleep = SleepTimer()
  private let audioSession = AudioSessionGlue()
  private let nowPlaying = NowPlaying()
  private var timeObserver: Any?
  private var itemObservations: [NSKeyValueObservation] = []
  private var playerObservations: [NSKeyValueObservation] = []
  private var itemNotifications: [NSObjectProtocol] = []
  private var appNotifications: [NSObjectProtocol] = []
  private var lastEmitted: [AnyHashable]?
  private var lastChapterTitle: String?
  private var suspendedForReadAloud = false

  private override init() {
    super.init()
    // Spec 027 T028: the checkpoint is written when the app leaves the screen and before it is terminated.
    let center = NotificationCenter.default
    for name in [UIApplication.didEnterBackgroundNotification, UIApplication.willTerminateNotification] {
      appNotifications.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        guard let self, self.session != nil else { return }
        let task = UIApplication.shared.beginBackgroundTask(withName: "readmate-audio-checkpoint")
        self.writeCheckpoint()
        if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
      })
    }
  }

  // MARK: requests (main queue)

  func open(_ options: AudioOpenOptions) throws -> [String: Any] {
    if let current = session, current.bookId == options.bookId, current.trackFile == options.trackFile {
      return ["sessionId": current.sessionId, "durationSeconds": nullable(durationSeconds()), "attached": true, "snapshot": snapshot()]
    }
    let file: URL? = options.trackFile.map { AudioPaths.trackFile(options.bookId, $0) } ?? AudioPaths.bookFile(options.bookId)
    guard let file, AudioPaths.isRegularFile(file.resolvingSymlinksInPath()) else {
      throw AudioPlayerError(code: "NOT_FOUND", message: "The book's audio file is missing")
    }
    // Spec 026: another chapter of the book already loaded — swap the item on the SAME player (no rebuild of the
    // player, the audio session or the system controls: the chapter-to-chapter gap stays short).
    if let current = session, let avPlayer = player, current.bookId == options.bookId, options.trackFile != nil {
      return swapTrack(avPlayer, current, options, file)
    }
    if session != nil { endSession("replaced") }

    sleep.cancel()
    let next = Session(options, rate: options.playbackRate)
    session = next
    let avPlayer = AVPlayer()
    avPlayer.automaticallyWaitsToMinimizeStalling = false
    avPlayer.actionAtItemEnd = .pause
    player = avPlayer
    applyVolume(next)
    observePlayer(avPlayer)
    lastChapterTitle = ChapterMark.titleAt(next.chapters, options.startSeconds)
    load(file, into: avPlayer)
    if !suspendedForReadAloud { enableSystemControls(next) }
    lastEmitted = nil
    return ["sessionId": next.sessionId, "durationSeconds": NSNull(), "attached": false, "snapshot": snapshot()]
  }

  /// Spec 026: a new session (new id — the previous element's late events and its `close` no longer match) on the same
  /// player, playing `file` from `startSeconds`. Skip lengths, volume, rate, the audio session and the controls carry over.
  private func swapTrack(_ avPlayer: AVPlayer, _ current: Session, _ options: AudioOpenOptions, _ file: URL) -> [String: Any] {
    writeCheckpoint()
    sleep.cancel()
    let next = Session(options, rate: options.playbackRate)
    if next.title.isEmpty { next.title = current.title }
    if next.author == nil { next.author = current.author }
    next.hasCover = options.hasCover || current.hasCover
    session = next
    lastEmitted = nil
    applyVolume(next)
    lastChapterTitle = ChapterMark.titleAt(next.chapters, options.startSeconds)
    load(file, into: avPlayer)
    if nowPlaying.enabled { nowPlaying.setSkipIntervals(back: next.skipBackSeconds, forward: next.skipForwardSeconds) }
    refreshNowPlaying()
    return ["sessionId": next.sessionId, "durationSeconds": NSNull(), "attached": false, "snapshot": snapshot()]
  }

  func play(_ sessionId: String) throws {
    let (avPlayer, s) = try require(sessionId)
    if suspendedForReadAloud { return }
    if s.ended {
      s.ended = false
      avPlayer.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero)
    }
    audioSession.activate()
    avPlayer.defaultRate = Float(s.rate)
    avPlayer.play()
  }

  func pause(_ sessionId: String) throws {
    try require(sessionId).0.pause()
  }

  func seek(_ sessionId: String, _ seconds: Double) throws {
    let (_, s) = try require(sessionId)
    seekTo(ChapterMark.clamp(seconds, duration: durationSeconds()), s)
  }

  func setRate(_ sessionId: String, _ rate: Double) throws {
    let (avPlayer, s) = try require(sessionId)
    s.rate = rate
    avPlayer.defaultRate = Float(rate)
    if avPlayer.timeControlStatus != .paused { avPlayer.rate = Float(rate) }
    writeCheckpoint()
    emitState()
    refreshNowPlaying()
  }

  func setVolume(_ sessionId: String, _ volume: Double, _ muted: Bool) throws {
    let (_, s) = try require(sessionId)
    s.volume = volume
    s.muted = muted
    applyVolume(s)
  }

  func setSessionInfo(_ sessionId: String, _ info: [String: Any]) throws {
    let (_, s) = try require(sessionId)
    if let n = info["skipBackSeconds"] as? NSNumber { s.skipBackSeconds = n.doubleValue }
    if let n = info["skipForwardSeconds"] as? NSNumber { s.skipForwardSeconds = n.doubleValue }
    if let m = info["metadata"] as? [String: Any] {
      s.title = m["title"] as? String ?? s.title
      s.author = m["author"] as? String
      s.hasCover = m["hasCover"] as? Bool ?? s.hasCover
    }
    if let chapters = info["chapters"] as? [Any] { s.chapters = ChapterMark.parse(chapters) }
    if let nav = info["trackNav"] as? [String: Any] {
      s.hasPreviousTrack = nav["hasPrevious"] as? Bool ?? false
      s.hasNextTrack = nav["hasNext"] as? Bool ?? false
    }
    // `labels`: accepted (the host validated them) and not shown — iOS localises its own system buttons.
    if nowPlaying.enabled { nowPlaying.setSkipIntervals(back: s.skipBackSeconds, forward: s.skipForwardSeconds) }
    lastChapterTitle = ChapterMark.titleAt(s.chapters, positionSeconds())
    refreshNowPlaying()
  }

  func setSleep(_ sessionId: String, _ option: SleepOption) throws {
    _ = try require(sessionId)
    sleep.set(option)
  }

  func close(_ sessionId: String) throws {
    _ = try require(sessionId)
    endSession("closed")
  }

  func closeIfBook(_ bookId: String) {
    if session?.bookId == bookId { endSession("removed") }
    checkpoint.drop(bookId)
  }

  func state() -> [String: Any] {
    ["session": session != nil ? snapshot() : NSNull(), "notificationsEnabled": true]
  }

  func checkpoints() -> [[String: Any]] {
    checkpoint.read().map { e in
      [
        "bookId": e.bookId,
        "positionSeconds": e.positionSeconds,
        "durationSeconds": nullable(e.durationSeconds),
        "playbackRate": e.playbackRate,
        "updatedAt": e.updatedAt,
        "trackFile": e.trackFile.map { $0 as Any } ?? NSNull(),
      ]
    }
  }

  func ackCheckpoint(_ bookId: String, _ updatedAt: String) {
    checkpoint.ack(bookId, updatedAt)
  }

  // MARK: Read Aloud (spec 020-6)

  /// Read Aloud starts: the audiobook pauses and hands the lock screen / remote commands over (kept, with its position).
  func suspendSessionForReadAloud() {
    suspendedForReadAloud = true
    player?.pause()
    nowPlaying.disable()
  }

  /// Read Aloud ended: show the audiobook's controls again, if there is a session.
  func restoreSessionAfterReadAloud() {
    guard suspendedForReadAloud else { return }
    suspendedForReadAloud = false
    if let s = session { enableSystemControls(s) }
  }

  // MARK: internals

  private func require(_ sessionId: String) throws -> (AVPlayer, Session) {
    guard let s = session, s.sessionId == sessionId, let avPlayer = player else {
      throw AudioPlayerError(code: "NO_SESSION", message: "No such listening session")
    }
    return (avPlayer, s)
  }

  private func load(_ file: URL, into avPlayer: AVPlayer) {
    removeItemObservers()
    // A single-file book has no extension (`books/{id}/file`): name its container for AVFoundation (AudioSniff).
    var assetOptions: [String: Any] = [:]
    if let mime = AudioSniff.overrideMimeType(for: file) { assetOptions[AVURLAssetOverrideMIMETypeKey] = mime }
    let item = AVPlayerItem(asset: AVURLAsset(url: file, options: assetOptions))
    item.audioTimePitchAlgorithm = .timeDomain
    avPlayer.replaceCurrentItem(with: item)
    avPlayer.defaultRate = Float(session?.rate ?? 1)
    itemObservations.append(item.observe(\.status, options: [.new]) { [weak self] item, _ in
      DispatchQueue.main.async { self?.itemStatusChanged(item) }
    })
    itemObservations.append(item.observe(\.duration, options: [.new]) { [weak self] item, _ in
      DispatchQueue.main.async {
        guard let self, item === self.player?.currentItem else { return }
        self.emitState()
        self.refreshNowPlaying()
      }
    })
    let center = NotificationCenter.default
    itemNotifications.append(center.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) {
      [weak self] _ in self?.itemEnded(item)
    })
    itemNotifications.append(center.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) {
      [weak self] note in
      let error = note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? NSError
      self?.itemFailed(item, error)
    })
  }

  private func observePlayer(_ avPlayer: AVPlayer) {
    playerObservations.append(avPlayer.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.timeControlChanged() }
    })
    let interval = CMTime(seconds: Self.tickSeconds, preferredTimescale: 1000)
    timeObserver = avPlayer.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in self?.tick() }
  }

  private func itemStatusChanged(_ item: AVPlayerItem) {
    guard let s = session, item === player?.currentItem else { return }
    switch item.status {
    case .readyToPlay where !s.prepared:
      let start = s.pendingStart ?? 0
      s.pendingStart = nil
      let finishPrepare = { [weak self] in
        guard let self, self.session === s else { return }
        s.prepared = true
        self.emitState(force: true)
        self.refreshNowPlaying()
      }
      if start > 0 {
        item.seek(to: CMTime(seconds: start, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { _ in
          DispatchQueue.main.async(execute: finishPrepare)
        }
      } else {
        finishPrepare()
      }
    case .failed:
      itemFailed(item, item.error as NSError?)
    default:
      break
    }
  }

  private func itemEnded(_ item: AVPlayerItem) {
    guard session != nil, item === player?.currentItem else { return }
    session?.ended = true
    writeCheckpoint()
    sleep.cancel()
    emitState(force: true)
    emit("ended", ["positionSeconds": positionSeconds()])
    refreshNowPlaying()
  }

  private func itemFailed(_ item: AVPlayerItem, _ error: NSError?) {
    guard let s = session, item === player?.currentItem, !s.failed else { return }
    s.failed = true
    emitState(force: true)
    let code = error.map { $0.domain == AVFoundationErrorDomain ? "AVError\($0.code)" : "NOT_PLAYABLE" } ?? "NOT_PLAYABLE"
    emit("error", ["code": code])
  }

  private func timeControlChanged() {
    guard session != nil, let avPlayer = player else { return }
    if avPlayer.timeControlStatus == .paused { writeCheckpoint() }
    emitState()
    refreshNowPlaying()
  }

  private func tick() {
    guard let s = session, let avPlayer = player, avPlayer.timeControlStatus == .playing, s.prepared else { return }
    let position = positionSeconds()
    if UIApplication.shared.applicationState == .active { emit("time", ["positionSeconds": position]) }
    checkpoint.onTick(s.bookId, position, durationSeconds(), s.rate, s.trackFile)
    let title = ChapterMark.titleAt(s.chapters, position)
    if title != lastChapterTitle {
      lastChapterTitle = title
      refreshNowPlaying()
    }
    if sleep.check(position) {
      avPlayer.pause()
      writeCheckpoint()
      emit("sleepFired", ["positionSeconds": positionSeconds()])
    }
  }

  private func seekTo(_ seconds: Double, _ s: Session) {
    guard let avPlayer = player else { return }
    s.ended = false
    if !s.prepared {
      // Not ready yet: the position is applied when the item is (the WebView may seek before `loadedmetadata`).
      s.pendingStart = seconds
      return
    }
    avPlayer.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) {
      [weak self] _ in
      DispatchQueue.main.async {
        guard let self, self.session === s else { return }
        self.writeCheckpoint()
        self.lastChapterTitle = ChapterMark.titleAt(s.chapters, self.positionSeconds())
        // A seek always tells the WebView where the player is now (its `seeked`).
        self.emitState(force: true)
        self.refreshNowPlaying()
      }
    }
  }

  private func endSession(_ reason: String) {
    guard let s = session else { return }
    writeCheckpoint()
    sleep.cancel()
    session = nil
    removeItemObservers()
    playerObservations.forEach { $0.invalidate() }
    playerObservations.removeAll()
    if let observer = timeObserver { player?.removeTimeObserver(observer) }
    timeObserver = nil
    player?.pause()
    player?.replaceCurrentItem(with: nil)
    player = nil
    lastEmitted = nil
    audioSession.stopObserving()
    if !suspendedForReadAloud {
      nowPlaying.disable()
      audioSession.deactivate()
    }
    listener?(["sessionId": s.sessionId, "type": "sessionEnded", "reason": reason])
  }

  private func removeItemObservers() {
    itemObservations.forEach { $0.invalidate() }
    itemObservations.removeAll()
    itemNotifications.forEach { NotificationCenter.default.removeObserver($0) }
    itemNotifications.removeAll()
  }

  private func enableSystemControls(_ s: Session) {
    audioSession.observe(.init(
      isPlaying: { [weak self] in self?.player?.timeControlStatus != .paused && self?.player != nil },
      pause: { [weak self] in self?.player?.pause() },
      resume: { [weak self] in
        guard let self, let avPlayer = self.player, let s = self.session, !self.suspendedForReadAloud else { return }
        avPlayer.defaultRate = Float(s.rate)
        avPlayer.play()
      }))
    nowPlaying.enable(.init(
      play: { [weak self] in self?.systemPlay() ?? false },
      pause: { [weak self] in
        guard let avPlayer = self?.player else { return false }
        avPlayer.pause()
        return true
      },
      toggle: { [weak self] in
        guard let self, let avPlayer = self.player else { return false }
        if avPlayer.timeControlStatus == .paused { return self.systemPlay() }
        avPlayer.pause()
        return true
      },
      skip: { [weak self] forward in
        guard let self, let s = self.session else { return false }
        let delta = forward ? s.skipForwardSeconds : -s.skipBackSeconds
        self.seekTo(ChapterMark.clamp(self.positionSeconds() + delta, duration: self.durationSeconds()), s)
        return true
      },
      seek: { [weak self] seconds in
        guard let self, let s = self.session else { return false }
        self.seekTo(ChapterMark.clamp(seconds, duration: self.durationSeconds()), s)
        return true
      },
      track: { [weak self] next in self?.trackCommand(next ? "next" : "previous") ?? false }),
      skipBack: s.skipBackSeconds, skipForward: s.skipForwardSeconds)
    refreshNowPlaying()
  }

  private func systemPlay() -> Bool {
    guard let s = session else { return false }
    do {
      try play(s.sessionId)
      return true
    } catch {
      return false
    }
  }

  /// Spec 026: system next / previous on a multi-chapter audiobook become a `trackCommand` event; the WebView's player
  /// store switches the chapter (one session per chapter file). False when there is no chapter in that direction.
  private func trackCommand(_ command: String) -> Bool {
    guard let s = session else { return false }
    let available = command == "next" ? s.hasNextTrack : s.hasPreviousTrack
    guard available else { return false }
    writeCheckpoint()
    emit("trackCommand", ["command": command])
    return true
  }

  private func applyVolume(_ s: Session) {
    player?.volume = Float(s.volume)
    player?.isMuted = s.muted
  }

  private func writeCheckpoint() {
    guard let s = session, player != nil else { return }
    checkpoint.writeNow(s.bookId, positionSeconds(), durationSeconds(), s.rate, s.trackFile)
  }

  private func positionSeconds() -> Double {
    if let s = session, !s.prepared, let start = s.pendingStart { return start }
    let t = player?.currentTime().seconds ?? 0
    return t.isFinite && t > 0 ? t : 0
  }

  private func durationSeconds() -> Double? {
    guard let d = player?.currentItem?.duration.seconds, d.isFinite, d > 0 else { return nil }
    return d
  }

  private func isBuffering() -> Bool {
    player?.timeControlStatus == .waitingToPlayAtSpecifiedRate
  }

  private func stateName() -> String {
    guard let s = session, let avPlayer = player else { return "none" }
    if s.failed { return "error" }
    if !s.prepared { return "opening" }
    if s.ended { return "ended" }
    return avPlayer.timeControlStatus == .playing ? "playing" : "ready"
  }

  private func snapshot() -> [String: Any] {
    guard let s = session else { return [:] }
    return [
      "sessionId": s.sessionId,
      "bookId": s.bookId,
      "trackFile": s.trackFile.map { $0 as Any } ?? NSNull(),
      "state": stateName(),
      "positionSeconds": positionSeconds(),
      "durationSeconds": nullable(durationSeconds()),
      "playbackRate": s.rate,
      "volume": s.volume,
      "muted": s.muted,
      "buffering": isBuffering(),
    ]
  }

  /// `state` on every change of (state, buffering, rate, duration); `force` for seeks and ends.
  private func emitState(force: Bool = false) {
    guard let s = session else { return }
    let key: [AnyHashable] = [stateName(), isBuffering(), s.rate, durationSeconds() ?? -1]
    if !force, key == lastEmitted { return }
    lastEmitted = key
    emit("state", [
      "state": stateName(),
      "positionSeconds": positionSeconds(),
      "durationSeconds": durationSeconds(),
      "playbackRate": s.rate,
      "buffering": isBuffering(),
    ])
  }

  private func emit(_ type: String, _ body: [String: Any?]) {
    guard let s = session else { return }
    var event: [String: Any?] = ["sessionId": s.sessionId, "type": type]
    event.merge(body) { _, new in new }
    listener?(event)
  }

  private func refreshNowPlaying() {
    guard let s = session, nowPlaying.enabled else { return }
    nowPlaying.update(.init(
      title: s.title,
      author: s.author,
      chapterTitle: lastChapterTitle,
      coverFile: s.hasCover ? AudioPaths.coverFile(s.bookId) : nil,
      elapsedSeconds: positionSeconds(),
      durationSeconds: durationSeconds(),
      rate: s.rate,
      playing: player?.timeControlStatus == .playing))
  }

  private func nullable(_ value: Double?) -> Any { value.map { $0 as Any } ?? NSNull() }
}
