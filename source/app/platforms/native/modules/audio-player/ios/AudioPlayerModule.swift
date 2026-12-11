import ExpoModulesCore

/// `ReadmateAudioPlayer` on iOS (spec 027, contract `ios-audio-player-module.md`): the same JS face as the Android module
/// (`AudioPlayerModule.kt`), driving `AudioPlayerController`. The host has already validated every argument (UUIDs,
/// numbers, labels); every call runs on the main queue, as the controller requires (`probe*` decode off it and resolve on
/// it). Errors reach JS with a stable `code`. No path is ever accepted: a book is named by its id and resolved to
/// `{Documents}/books/{id}/file` (or, with a validated chapter basename, `…/tracks/{trackFile}`).
public class AudioPlayerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadmateAudioPlayer")
    Events("onAudioEvent")

    OnCreate {
      AudioPlayerController.shared.listener = { [weak self] body in
        self?.sendEvent("onAudioEvent", body as [String: Any?])
      }
    }
    OnDestroy {
      AudioPlayerController.shared.listener = nil
    }

    AsyncFunction("probe") { (bookId: String, promise: Promise) in
      guard let file = AudioPaths.bookFile(bookId), AudioPaths.isRegularFile(file.resolvingSymlinksInPath()) else {
        promise.reject("NOT_FOUND", "The book's audio file is missing")
        return
      }
      AudioPlayerModule.probe(file, promise)
    }.runOnQueue(.main)

    // Spec 026: the ZIP import's playability probe of an extracted file under `{Documents}/zip-import/`.
    AsyncFunction("probeFile") { (rel: String, promise: Promise) in
      guard let file = AudioPaths.probeFile(rel) else {
        promise.reject("NOT_FOUND", "No such probe file")
        return
      }
      AudioPlayerModule.probe(file, promise)
    }.runOnQueue(.main)

    AsyncFunction("open") { (options: [String: Any]) throws -> [String: Any] in
      try coded { try AudioPlayerController.shared.open(try AudioOpenOptions.parse(options)) }
    }.runOnQueue(.main)

    AsyncFunction("play") { (sessionId: String) throws in try coded { try AudioPlayerController.shared.play(sessionId) } }
      .runOnQueue(.main)
    AsyncFunction("pause") { (sessionId: String) throws in try coded { try AudioPlayerController.shared.pause(sessionId) } }
      .runOnQueue(.main)
    AsyncFunction("seek") { (sessionId: String, seconds: Double) throws in
      try coded { try AudioPlayerController.shared.seek(sessionId, seconds) }
    }.runOnQueue(.main)
    AsyncFunction("setRate") { (sessionId: String, rate: Double) throws in
      try coded { try AudioPlayerController.shared.setRate(sessionId, rate) }
    }.runOnQueue(.main)
    AsyncFunction("setVolume") { (sessionId: String, volume: Double, muted: Bool) throws in
      try coded { try AudioPlayerController.shared.setVolume(sessionId, volume, muted) }
    }.runOnQueue(.main)
    AsyncFunction("setSessionInfo") { (sessionId: String, info: [String: Any]) throws in
      try coded { try AudioPlayerController.shared.setSessionInfo(sessionId, info) }
    }.runOnQueue(.main)
    AsyncFunction("setSleep") { (sessionId: String, option: [String: Any]) throws in
      try coded { try AudioPlayerController.shared.setSleep(sessionId, SleepOption.parse(option)) }
    }.runOnQueue(.main)
    AsyncFunction("close") { (sessionId: String) throws in try coded { try AudioPlayerController.shared.close(sessionId) } }
      .runOnQueue(.main)
    AsyncFunction("state") { () -> [String: Any] in AudioPlayerController.shared.state() }.runOnQueue(.main)

    AsyncFunction("takeCheckpoints") { () -> [String: Any] in
      ["entries": AudioPlayerController.shared.checkpoints()]
    }.runOnQueue(.main)
    AsyncFunction("ackCheckpoint") { (bookId: String, updatedAt: String) in
      AudioPlayerController.shared.ackCheckpoint(bookId, updatedAt)
    }.runOnQueue(.main)
    AsyncFunction("closeIfBook") { (bookId: String) in AudioPlayerController.shared.closeIfBook(bookId) }
      .runOnQueue(.main)
  }

  private static func probe(_ file: URL, _ promise: Promise) {
    AudioProbe.run(file) { duration in
      if let duration {
        promise.resolve(["durationSeconds": duration])
      } else {
        promise.reject("NOT_PLAYABLE", "The file does not play on this phone")
      }
    }
  }
}

/// Runs a controller call and turns its `AudioPlayerError` into a coded exception for JS.
private func coded<T>(_ block: () throws -> T) throws -> T {
  do {
    return try block()
  } catch let error as AudioPlayerError {
    throw AudioPlayerCodedException(error.code, error.message)
  }
}

internal final class AudioPlayerCodedException: Exception, @unchecked Sendable {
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
