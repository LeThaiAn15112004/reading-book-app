import ExpoModulesCore

/// Spec 022: audiobooks on the phone are Android only for now. Every function rejects with NOT_AVAILABLE_ON_PLATFORM,
/// so the WebView reports the feature as unavailable instead of failing in an unknown way.
public class AudioPlayerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadmateAudioPlayer")
    Events("onAudioEvent")

    AsyncFunction("probe") { (_: String) in throw NotAvailableException() }
    AsyncFunction("open") { (_: [String: Any]) in throw NotAvailableException() }
    AsyncFunction("play") { (_: String) in throw NotAvailableException() }
    AsyncFunction("pause") { (_: String) in throw NotAvailableException() }
    AsyncFunction("seek") { (_: String, _: Double) in throw NotAvailableException() }
    AsyncFunction("setRate") { (_: String, _: Double) in throw NotAvailableException() }
    AsyncFunction("setVolume") { (_: String, _: Double, _: Bool) in throw NotAvailableException() }
    AsyncFunction("setSessionInfo") { (_: String, _: [String: Any]) in throw NotAvailableException() }
    AsyncFunction("setSleep") { (_: String, _: [String: Any]) in throw NotAvailableException() }
    AsyncFunction("close") { (_: String) in throw NotAvailableException() }
    AsyncFunction("state") { () in throw NotAvailableException() }
    AsyncFunction("takeCheckpoints") { () in throw NotAvailableException() }
    AsyncFunction("ackCheckpoint") { (_: String, _: String) in throw NotAvailableException() }
    AsyncFunction("closeIfBook") { (_: String) in throw NotAvailableException() }
  }
}

internal final class NotAvailableException: Exception {
  override var code: String { "NOT_AVAILABLE_ON_PLATFORM" }
  override var reason: String { "Audiobooks are not available on this platform yet" }
}
