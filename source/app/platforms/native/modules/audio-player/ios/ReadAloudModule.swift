import AVFoundation
import ExpoModulesCore
import MediaPlayer

/// `ReadmateReadAloud` on iOS (spec 020-6, contract `host-read-aloud.md`): the same JS face as the Android module, spoken
/// with `AVSpeechSynthesizer`. The host has already validated every argument; every call runs on the main queue, as the
/// controller requires. Errors reach JS with the contract's codes (`NO_SESSION`, `INVALID_ARGUMENT`, `ENGINE_UNAVAILABLE`).
/// Only sentence text crosses: no path, no book bytes.
public class ReadAloudModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadmateReadAloud")
    Events("onReadAloudEvent")

    OnCreate {
      ReadAloudController.shared.listener = { [weak self] body in
        self?.sendEvent("onReadAloudEvent", body)
      }
    }
    OnDestroy {
      ReadAloudController.shared.listener = nil
    }

    // `AVSpeechSynthesizer` needs no initialisation: a voice for any language means it can speak.
    AsyncFunction("engine") { () -> [String: Any] in
      ["available": !AVSpeechSynthesisVoice.speechVoices().isEmpty]
    }.runOnQueue(.main)

    AsyncFunction("checkVoice") { (lang: String) -> [String: Any] in
      ["status": ReadAloudController.voice(for: lang) != nil ? "available" : "notSupported"]
    }.runOnQueue(.main)

    // iOS offers no public link to Settings → Accessibility → Spoken Content: nothing is opened.
    AsyncFunction("openVoiceSettings") { () -> [String: Any] in
      ["opened": false]
    }.runOnQueue(.main)

    AsyncFunction("start") { (args: [String: Any]) throws -> [String: Any] in
      let metadata = args["metadata"] as? [String: Any] ?? [:]
      guard let bookId = args["bookId"] as? String, let rate = (args["rate"] as? NSNumber)?.doubleValue else {
        throw ReadAloudCodedException("INVALID_ARGUMENT", "Bad start arguments")
      }
      let options = ReadAloudStartOptions(
        bookId: bookId,
        voiceDefault: (args["voice"] as? String) == "default",
        rate: rate,
        items: try ReadAloudModule.items(args),
        endOfBook: args["endOfBook"] as? Bool ?? false,
        title: metadata["title"] as? String ?? "",
        author: metadata["author"] as? String
      )
      return ["sessionId": try ReadAloudController.shared.start(options)]
    }.runOnQueue(.main)

    AsyncFunction("append") { (sessionId: String, batch: [String: Any]) throws -> [String: Any] in
      let queued = try ReadAloudController.shared.append(
        sessionId, try ReadAloudModule.items(batch), batch["endOfBook"] as? Bool ?? false)
      return ["queuedChars": queued]
    }.runOnQueue(.main)

    AsyncFunction("restart") { (sessionId: String, batch: [String: Any], play: Bool) throws -> [String: Any] in
      let queued = try ReadAloudController.shared.restart(
        sessionId, try ReadAloudModule.items(batch), batch["endOfBook"] as? Bool ?? false, play: play)
      return ["queuedChars": queued]
    }.runOnQueue(.main)

    AsyncFunction("pause") { (sessionId: String) throws in try ReadAloudController.shared.pause(sessionId) }
      .runOnQueue(.main)
    AsyncFunction("resume") { (sessionId: String) throws in try ReadAloudController.shared.resume(sessionId) }
      .runOnQueue(.main)
    AsyncFunction("setRate") { (sessionId: String, rate: Double) throws in
      try ReadAloudController.shared.setRate(sessionId, rate)
    }.runOnQueue(.main)
    AsyncFunction("stop") { (sessionId: String) throws in try ReadAloudController.shared.stop(sessionId) }
      .runOnQueue(.main)
    AsyncFunction("state") { () -> [String: Any]? in ReadAloudController.shared.state() }.runOnQueue(.main)
  }

  /// A batch's items, each tagged with the batch's language and chapter title (the queue speaks per item).
  static func items(_ batch: [String: Any]) throws -> [ReadAloudItem] {
    let lang = batch["lang"] as? String ?? ""
    let chapterTitle = batch["chapterTitle"] as? String
    return try (batch["items"] as? [Any] ?? []).map { entry in
      guard let item = entry as? [String: Any], let key = item["key"] as? String, let text = item["text"] as? String else {
        throw ReadAloudCodedException("INVALID_ARGUMENT", "An item needs a key and a text")
      }
      return ReadAloudItem(key: key, text: text as NSString, lang: lang, chapterTitle: chapterTitle)
    }
  }
}

internal final class ReadAloudCodedException: Exception, @unchecked Sendable {
  private let codeValue: String
  private let reasonValue: String

  init(_ code: String, _ reason: String) {
    codeValue = code
    reasonValue = reason
    super.init()
  }

  override var code: String { codeValue }
  override var reason: String { reasonValue }
}

/// One spoken unit (`key` = "<spine>:<segment>"); text kept as `NSString` so offsets are UTF-16, as in the WebView.
struct ReadAloudItem {
  let key: String
  let text: NSString
  let lang: String
  let chapterTitle: String?
}

struct ReadAloudStartOptions {
  let bookId: String
  let voiceDefault: Bool
  let rate: Double
  let items: [ReadAloudItem]
  let endOfBook: Bool
  let title: String
  let author: String?
}

/// The native queue (the Android `ReadAloudQueue`): what is still to speak, the current item first.
struct ReadAloudQueue {
  /// contracts/host-read-aloud.md: a session holds at most 200 000 characters.
  static let maxQueuedChars = 200_000

  private(set) var items: [ReadAloudItem] = []
  private(set) var totalChars = 0
  private(set) var endOfBook = false

  init(_ items: [ReadAloudItem], endOfBook: Bool) throws {
    try restart(items, endOfBook: endOfBook)
  }

  var current: ReadAloudItem? { items.first }
  var next: ReadAloudItem? { items.count > 1 ? items[1] : nil }
  var isDrained: Bool { items.isEmpty }
  var queuedCharsAfterCurrent: Int { totalChars - (current?.text.length ?? 0) }

  mutating func advance() -> ReadAloudItem? {
    if let first = items.first {
      totalChars -= first.text.length
      items.removeFirst()
    }
    return current
  }

  mutating func append(_ more: [ReadAloudItem], endOfBook: Bool) throws {
    let added = more.reduce(0) { $0 + $1.text.length }
    guard totalChars + added <= Self.maxQueuedChars else {
      throw ReadAloudCodedException("INVALID_ARGUMENT", "More than \(Self.maxQueuedChars) queued characters")
    }
    items.append(contentsOf: more)
    totalChars += added
    self.endOfBook = endOfBook
  }

  mutating func restart(_ fresh: [ReadAloudItem], endOfBook: Bool) throws {
    let chars = fresh.reduce(0) { $0 + $1.text.length }
    guard chars <= Self.maxQueuedChars else {
      throw ReadAloudCodedException("INVALID_ARGUMENT", "More than \(Self.maxQueuedChars) queued characters")
    }
    items = fresh
    totalChars = chars
    self.endOfBook = endOfBook
  }

  func needsText(lowWater: Int) -> Bool { !endOfBook && queuedCharsAfterCurrent < lowWater }

  /// Start of the word at or before `offset`; an offset outside the text → 0 (the whole text).
  static func wordStart(_ text: NSString, _ offset: Int) -> Int {
    if offset <= 0 || offset >= text.length { return 0 }
    var i = offset
    let spaces = CharacterSet.whitespacesAndNewlines
    while i > 0, let scalar = UnicodeScalar(text.character(at: i - 1)), !spaces.contains(scalar) { i -= 1 }
    return i
  }
}

/// Read Aloud on iOS: the ONE read-aloud session of the app, mirroring the Android `ReadAloudController`. Main thread
/// only. A pause stops the synthesizer and keeps the last word reached; resume and a speed change re-speak from that
/// word (as on Android). Every stop bumps `generation`; delegate callbacks of an older generation are ignored.
/// System side: `AVAudioSession` (.playback / .spokenAudio, interruptions, headphones unplugged) and the lock screen
/// (`MPNowPlayingInfoCenter` + `MPRemoteCommandCenter`: play / pause / toggle, speed, stop).
final class ReadAloudController: NSObject, AVSpeechSynthesizerDelegate {
  static let shared = ReadAloudController()

  /// core `READ_ALOUD_RATES`.
  static let rateSteps: [Double] = [0.75, 1, 1.25, 1.5, 2]
  /// core `READ_ALOUD_LOW_WATER_CHARS`.
  private static let lowWaterChars = 10_000

  var listener: (([String: Any?]) -> Void)?

  private let synthesizer = AVSpeechSynthesizer()
  private var session: Session?
  private var generation = 0
  /// Live utterances → (generation, key, offset in the item where the utterance starts).
  private var utterances: [ObjectIdentifier: (generation: Int, key: String, base: Int)] = [:]
  private var observers: [NSObjectProtocol] = []
  private var commandTargets: [(MPRemoteCommand, Any)] = []

  final class Session {
    let sessionId = UUID().uuidString.lowercased()
    let bookId: String
    var queue: ReadAloudQueue
    var rate: Double
    let voiceDefault: Bool
    let title: String
    let author: String?
    var status = "starting"
    var pauseReason: String?
    var wordOffset = 0
    var queuedAhead: String?
    var chapterTitle: String?
    var warnedLangs = Set<String>()
    var needTextSent = false

    init(_ options: ReadAloudStartOptions, queue: ReadAloudQueue) {
      bookId = options.bookId
      self.queue = queue
      rate = options.rate
      voiceDefault = options.voiceDefault
      title = options.title
      author = options.author
      chapterTitle = options.items.first?.chapterTitle
    }
  }

  private override init() {
    super.init()
    synthesizer.delegate = self
  }

  // MARK: voices

  /// A voice for `lang`: the exact tag first, then any voice of the same language (any region counts).
  static func voice(for lang: String) -> AVSpeechSynthesisVoice? {
    if let exact = AVSpeechSynthesisVoice(language: lang) { return exact }
    let base = lang.split(separator: "-").first.map { $0.lowercased() } ?? lang.lowercased()
    let voices = AVSpeechSynthesisVoice.speechVoices().filter {
      ($0.language.split(separator: "-").first.map { $0.lowercased() }) == base
    }
    return voices.first { $0.quality == .enhanced } ?? voices.first
  }

  private static var defaultVoice: AVSpeechSynthesisVoice? {
    AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
  }

  // MARK: requests (main thread)

  func start(_ options: ReadAloudStartOptions) throws -> String {
    if AVSpeechSynthesisVoice.speechVoices().isEmpty {
      throw ReadAloudCodedException("ENGINE_UNAVAILABLE", "This phone has no speech voice")
    }
    let queue = try ReadAloudQueue(options.items, endOfBook: options.endOfBook)
    if session != nil { endSession("replaced") }
    let next = Session(options, queue: queue)
    session = next
    // Spec 027 (Android `suspendSessionForReadAloud`): a playing audiobook pauses and hands the lock screen over.
    AudioPlayerController.shared.suspendSessionForReadAloud()
    openSystemSession()
    // The result reaches JS first; the first state and speech follow on the next turn of the main queue.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.session === next else { return }
      self.emitState()
      if self.activateAudio() { self.speakCurrent(from: 0) } else { self.pause(with: "focusLost") }
    }
    return next.sessionId
  }

  func append(_ sessionId: String, _ items: [ReadAloudItem], _ endOfBook: Bool) throws -> Int {
    let s = try requireSession(sessionId)
    try s.queue.append(items, endOfBook: endOfBook)
    s.needTextSent = false
    if s.status == "paused" && s.pauseReason == "waitingForText" {
      resumeSpeaking(s)
    } else if s.status == "playing" && s.queuedAhead == nil {
      queueAhead(s)
    }
    return s.queue.queuedCharsAfterCurrent
  }

  func restart(_ sessionId: String, _ items: [ReadAloudItem], _ endOfBook: Bool, play: Bool) throws -> Int {
    let s = try requireSession(sessionId)
    try s.queue.restart(items, endOfBook: endOfBook)
    silence()
    s.wordOffset = 0
    s.needTextSent = false
    if play {
      s.status = "playing"
      s.pauseReason = nil
      emitState()
      if activateAudio() { speakCurrent(from: 0) } else { pause(with: "focusLost") }
    } else {
      s.status = "paused"
      s.pauseReason = "user"
      emitState()
    }
    return s.queue.queuedCharsAfterCurrent
  }

  func pause(_ sessionId: String) throws {
    _ = try requireSession(sessionId)
    pause(with: "user")
  }

  func resume(_ sessionId: String) throws {
    let s = try requireSession(sessionId)
    if s.status == "paused" { resumeSpeaking(s) }
  }

  func setRate(_ sessionId: String, _ rate: Double) throws {
    applyRate(try requireSession(sessionId), rate)
  }

  func stop(_ sessionId: String) throws {
    _ = try requireSession(sessionId)
    endSession("stopped")
  }

  func state() -> [String: Any]? {
    guard let s = session else { return nil }
    return [
      "sessionId": s.sessionId,
      "bookId": s.bookId,
      "status": s.status,
      "pauseReason": s.pauseReason ?? NSNull(),
      "currentKey": s.queue.current?.key ?? NSNull(),
      "rate": s.rate,
      "queuedChars": s.queue.queuedCharsAfterCurrent,
      "endOfBook": s.queue.endOfBook,
    ]
  }

  // MARK: internals

  private func requireSession(_ sessionId: String) throws -> Session {
    guard let s = session, s.sessionId == sessionId else {
      throw ReadAloudCodedException("NO_SESSION", "No such read-aloud session")
    }
    return s
  }

  private func applyRate(_ s: Session, _ rate: Double) {
    s.rate = rate
    if s.status == "playing" {
      silence()
      speakCurrent(from: s.wordOffset)
    }
    updateNowPlaying()
  }

  private func resumeSpeaking(_ s: Session) {
    if s.queue.isDrained {
      pause(with: "waitingForText")
      return
    }
    guard activateAudio() else {
      pause(with: "focusLost")
      return
    }
    s.status = "playing"
    s.pauseReason = nil
    emitState()
    speakCurrent(from: s.wordOffset)
  }

  private func pause(with reason: String) {
    guard let s = session else { return }
    if s.status == "paused" {
      if s.pauseReason == "ducked" && reason != "ducked" { s.pauseReason = reason }
      emitState()
      return
    }
    silence()
    s.status = "paused"
    s.pauseReason = reason
    emitState()
  }

  /// Stops the synthesizer and forgets what it had queued; callbacks of what was speaking are ignored from now on.
  private func silence() {
    generation += 1
    utterances.removeAll()
    session?.queuedAhead = nil
    if synthesizer.isSpeaking || synthesizer.isPaused { synthesizer.stopSpeaking(at: .immediate) }
  }

  private func speakCurrent(from offset: Int) {
    guard let s = session else { return }
    guard let item = s.queue.current else {
      if s.queue.endOfBook { endSession("endOfBook") } else { pause(with: "waitingForText") }
      return
    }
    let base = ReadAloudQueue.wordStart(item.text, offset)
    s.wordOffset = base
    s.queuedAhead = nil
    enqueue(item, from: base, in: s)
    queueAhead(s)
  }

  /// Pre-queues the next item: the synthesizer speaks it with no gap (each utterance carries its own voice).
  private func queueAhead(_ s: Session) {
    guard s.queue.current != nil, let next = s.queue.next else { return }
    enqueue(next, from: 0, in: s)
    s.queuedAhead = next.key
  }

  private func enqueue(_ item: ReadAloudItem, from base: Int, in s: Session) {
    let text = base > 0 ? item.text.substring(from: base) : item.text as String
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice(for: item.lang, in: s)
    utterance.rate = Self.speechRate(s.rate)
    utterances[ObjectIdentifier(utterance)] = (generation, item.key, base)
    synthesizer.speak(utterance)
  }

  /// 1× = the system's default speed; the other steps scale it, within what the synthesizer accepts.
  private static func speechRate(_ rate: Double) -> Float {
    let value = AVSpeechUtteranceDefaultSpeechRate * Float(rate)
    return min(max(value, AVSpeechUtteranceMinimumSpeechRate), AVSpeechUtteranceMaximumSpeechRate)
  }

  private func voice(for lang: String, in s: Session) -> AVSpeechSynthesisVoice? {
    if s.voiceDefault { return Self.defaultVoice }
    if let voice = Self.voice(for: lang) { return voice }
    // FR-019 / research R6: a section in a language with no voice goes on in the default voice; said once.
    if s.warnedLangs.insert(lang).inserted { emit("voiceFallback", ["lang": lang]) }
    return Self.defaultVoice
  }

  private func live(_ utterance: AVSpeechUtterance) -> (key: String, base: Int)? {
    guard let tag = utterances[ObjectIdentifier(utterance)], tag.generation == generation else { return nil }
    return (tag.key, tag.base)
  }

  private func onStart(_ utterance: AVSpeechUtterance) {
    guard let s = session, let (key, _) = live(utterance), s.queue.current?.key == key else { return }
    if s.status == "starting" {
      s.status = "playing"
      emitState()
    }
    if let chapter = s.queue.current?.chapterTitle, chapter != s.chapterTitle {
      s.chapterTitle = chapter
      updateNowPlaying()
    }
    emit("itemStarted", ["key": key])
  }

  private func onRange(_ utterance: AVSpeechUtterance, _ range: NSRange) {
    guard let s = session, let (key, base) = live(utterance), s.queue.current?.key == key else { return }
    s.wordOffset = base + range.location
  }

  private func onFinish(_ utterance: AVSpeechUtterance) {
    guard let s = session, let (key, _) = live(utterance) else { return }
    utterances.removeValue(forKey: ObjectIdentifier(utterance))
    guard s.queue.current?.key == key, s.status != "paused" else { return }
    let wasQueuedAhead = s.queuedAhead
    let next = s.queue.advance()
    s.wordOffset = 0
    if !s.needTextSent && s.queue.needsText(lowWater: Self.lowWaterChars) {
      s.needTextSent = true
      emit("needText", ["queuedChars": s.queue.queuedCharsAfterCurrent])
    }
    guard let next else {
      if s.queue.endOfBook { endSession("endOfBook") } else { pause(with: "waitingForText") }
      return
    }
    if wasQueuedAhead == next.key {
      // Already queued in the synthesizer: queue the one after it.
      s.queuedAhead = nil
      queueAhead(s)
    } else {
      speakCurrent(from: 0)
    }
  }

  private func endSession(_ reason: String, code: String? = nil) {
    guard session != nil else { return }
    silence()
    var body: [String: Any?] = ["reason": reason]
    if let code { body["code"] = code }
    emit("ended", body)
    session = nil
    closeSystemSession()
    // Spec 027 (Android `restoreSessionAfterReadAloud`): the audiobook's controls come back (it stays paused).
    AudioPlayerController.shared.restoreSessionAfterReadAloud()
  }

  private func emitState() {
    guard let s = session else { return }
    updateNowPlaying()
    emit("state", ["status": s.status, "pauseReason": s.pauseReason])
  }

  private func emit(_ type: String, _ body: [String: Any?]) {
    guard let s = session else { return }
    var event: [String: Any?] = ["sessionId": s.sessionId, "type": type]
    event.merge(body) { _, new in new }
    listener?(event)
  }

  // MARK: AVSpeechSynthesizerDelegate (callbacks may arrive off the main thread)

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
    DispatchQueue.main.async { self.onStart(utterance) }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer, willSpeakRangeOfSpeechString characterRange: NSRange,
    utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { self.onRange(utterance, characterRange) }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    DispatchQueue.main.async { self.onFinish(utterance) }
  }

  // MARK: system session (audio session, interruptions, lock screen)

  private func activateAudio() -> Bool {
    let audio = AVAudioSession.sharedInstance()
    do {
      try audio.setCategory(.playback, mode: .spokenAudio, options: [])
      try audio.setActive(true)
      return true
    } catch {
      return false
    }
  }

  private func openSystemSession() {
    let center = NotificationCenter.default
    observers.append(center.addObserver(
      forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
    ) { [weak self] note in
      // A call, an alarm, another app's audio: paused, never resumed by itself (research R7).
      guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
        AVAudioSession.InterruptionType(rawValue: raw) == .began
      else { return }
      self?.pause(with: "focusLost")
    })
    observers.append(center.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { [weak self] note in
      // Headphones unplugged / Bluetooth gone: the Android "becoming noisy".
      guard let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
        AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable
      else { return }
      self?.pause(with: "noisy")
    })

    let commands = MPRemoteCommandCenter.shared()
    addCommand(commands.playCommand) { [weak self] _ in self?.systemPlay() ?? .commandFailed }
    addCommand(commands.pauseCommand) { [weak self] _ in self?.systemPause() ?? .commandFailed }
    addCommand(commands.togglePlayPauseCommand) { [weak self] _ in
      guard let self, let s = self.session else { return .commandFailed }
      return s.status == "paused" ? self.systemPlay() : self.systemPause()
    }
    addCommand(commands.stopCommand) { [weak self] _ in
      self?.endSession("dismissed")
      return .success
    }
    commands.changePlaybackRateCommand.supportedPlaybackRates = Self.rateSteps.map { NSNumber(value: $0) }
    addCommand(commands.changePlaybackRateCommand) { [weak self] event in
      guard let self, let s = self.session, let event = event as? MPChangePlaybackRateCommandEvent else {
        return .commandFailed
      }
      let rate = Self.rateSteps.min { abs($0 - Double(event.playbackRate)) < abs($1 - Double(event.playbackRate)) } ?? 1
      self.applyRate(s, rate)
      self.emit("rate", ["rate": rate])
      return .success
    }
    for unused in [commands.nextTrackCommand, commands.previousTrackCommand, commands.skipForwardCommand,
                   commands.skipBackwardCommand, commands.changePlaybackPositionCommand] {
      unused.isEnabled = false
    }
    updateNowPlaying()
  }

  private func addCommand(
    _ command: MPRemoteCommand, _ handler: @escaping (MPRemoteCommandEvent) -> MPRemoteCommandHandlerStatus
  ) {
    command.isEnabled = true
    commandTargets.append((command, command.addTarget(handler: handler)))
  }

  private func systemPlay() -> MPRemoteCommandHandlerStatus {
    guard let s = session else { return .commandFailed }
    if s.status == "paused" { resumeSpeaking(s) }
    return .success
  }

  private func systemPause() -> MPRemoteCommandHandlerStatus {
    guard session != nil else { return .commandFailed }
    pause(with: "user")
    return .success
  }

  private func closeSystemSession() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
    for (command, target) in commandTargets {
      command.removeTarget(target)
      command.isEnabled = false
    }
    commandTargets.removeAll()
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func updateNowPlaying() {
    guard let s = session else { return }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: s.title,
      MPNowPlayingInfoPropertyPlaybackRate: s.status == "paused" ? 0.0 : s.rate,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
    ]
    if let author = s.author { info[MPMediaItemPropertyArtist] = author }
    if let chapter = s.chapterTitle { info[MPMediaItemPropertyAlbumTitle] = chapter }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    MPNowPlayingInfoCenter.default().playbackState = s.status == "paused" ? .paused : .playing
  }
}
