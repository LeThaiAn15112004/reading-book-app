import AVFoundation

/// The audiobook's `AVAudioSession` (spec 027 research R2): category `.playback`, mode `.spokenAudio`, never mixed with
/// other apps' audio. Activated before each `play`, deactivated (letting other apps resume) when the session ends.
/// Interruptions: a call / alarm / Siri pauses (AVPlayer already stops); when it ends with `.shouldResume` and the book was
/// playing, it plays again — the Android "transient focus loss" rule. Headphones unplugged / Bluetooth gone pauses and
/// never switches to the loudspeaker. Main queue only.
final class AudioSessionGlue {
  struct Handlers {
    let isPlaying: () -> Bool
    let pause: () -> Void
    let resume: () -> Void
  }

  private var observers: [NSObjectProtocol] = []
  private var wasPlayingAtInterruption = false

  @discardableResult
  func activate() -> Bool {
    let audio = AVAudioSession.sharedInstance()
    do {
      try audio.setCategory(.playback, mode: .spokenAudio, options: [])
      try audio.setActive(true)
      return true
    } catch {
      return false
    }
  }

  func deactivate() {
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  func observe(_ handlers: Handlers) {
    stopObserving()
    let center = NotificationCenter.default
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) {
      [weak self] note in
      guard let self, let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
        let type = AVAudioSession.InterruptionType(rawValue: raw)
      else { return }
      switch type {
      case .began:
        // `wasSuspended`: the app was suspended, not really interrupted (nothing to resume afterwards).
        let suspended = (note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt)
          == AVAudioSession.InterruptionReason.appWasSuspended.rawValue
        self.wasPlayingAtInterruption = !suspended && handlers.isPlaying()
        handlers.pause()
      case .ended:
        let options = AVAudioSession.InterruptionOptions(
          rawValue: note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
        if self.wasPlayingAtInterruption && options.contains(.shouldResume) {
          if self.activate() { handlers.resume() }
        }
        self.wasPlayingAtInterruption = false
      @unknown default:
        break
      }
    })
    observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) {
      note in
      guard let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
        AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable
      else { return }
      handlers.pause()
    })
  }

  func stopObserving() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
    wasPlayingAtInterruption = false
  }
}
