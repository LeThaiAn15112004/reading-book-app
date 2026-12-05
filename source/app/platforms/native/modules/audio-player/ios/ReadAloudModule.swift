import ExpoModulesCore

/// Spec 020-6: Read Aloud on the phone is Android only for now. Every function rejects with NOT_AVAILABLE_ON_PLATFORM,
/// so the WebView reports the tool as unavailable (without a fix) instead of failing in an unknown way.
public class ReadAloudModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadmateReadAloud")
    Events("onReadAloudEvent")

    AsyncFunction("engine") { () in throw ReadAloudNotAvailableException() }
    AsyncFunction("checkVoice") { (_: String) in throw ReadAloudNotAvailableException() }
    AsyncFunction("openVoiceSettings") { () in throw ReadAloudNotAvailableException() }
    AsyncFunction("start") { (_: [String: Any]) in throw ReadAloudNotAvailableException() }
    AsyncFunction("append") { (_: String, _: [String: Any]) in throw ReadAloudNotAvailableException() }
    AsyncFunction("restart") { (_: String, _: [String: Any], _: Bool) in throw ReadAloudNotAvailableException() }
    AsyncFunction("pause") { (_: String) in throw ReadAloudNotAvailableException() }
    AsyncFunction("resume") { (_: String) in throw ReadAloudNotAvailableException() }
    AsyncFunction("setRate") { (_: String, _: Double) in throw ReadAloudNotAvailableException() }
    AsyncFunction("stop") { (_: String) in throw ReadAloudNotAvailableException() }
    AsyncFunction("state") { () in throw ReadAloudNotAvailableException() }
  }
}

internal final class ReadAloudNotAvailableException: Exception {
  override var code: String { "NOT_AVAILABLE_ON_PLATFORM" }
  override var reason: String { "Read Aloud is not available on this platform yet" }
}
