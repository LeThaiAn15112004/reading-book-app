import MediaPlayer
import UIKit

/// The lock screen / Control Center / headphone controls of the audiobook (spec 027 research R3; the iOS side of the
/// Android media session + `SkipForwardingPlayer`): `MPNowPlayingInfoCenter` (title, author, chapter, cover, elapsed,
/// duration, rate — refreshed on state changes and seeks, iOS extrapolates the elapsed time) and `MPRemoteCommandCenter`
/// (play / pause / toggle, skip back / forward by the reader's lengths, scrub, next / previous). Next / previous are a
/// chapter-file switch when the WebView said there is one in that direction (`trackCommand`), else a skip, as on Android.
/// Every handler is removed on `disable`. Main queue only.
final class NowPlaying {
  struct Handlers {
    let play: () -> Bool
    let pause: () -> Bool
    let toggle: () -> Bool
    let skip: (_ forward: Bool) -> Bool
    let seek: (_ seconds: Double) -> Bool
    /// Spec 026: true when a chapter file in that direction was taken (the WebView switches the track).
    let track: (_ next: Bool) -> Bool
  }

  struct Info {
    var title: String
    var author: String?
    var chapterTitle: String?
    var coverFile: URL?
    var elapsedSeconds: Double
    var durationSeconds: Double?
    var rate: Double
    var playing: Bool
  }

  private var targets: [(MPRemoteCommand, Any)] = []
  private var artwork: (file: URL, item: MPMediaItemArtwork)?
  private(set) var enabled = false

  func enable(_ handlers: Handlers, skipBack: Double, skipForward: Double) {
    disable()
    enabled = true
    let commands = MPRemoteCommandCenter.shared()
    add(commands.playCommand) { _ in handlers.play() }
    add(commands.pauseCommand) { _ in handlers.pause() }
    add(commands.togglePlayPauseCommand) { _ in handlers.toggle() }
    add(commands.skipBackwardCommand) { _ in handlers.skip(false) }
    add(commands.skipForwardCommand) { _ in handlers.skip(true) }
    add(commands.nextTrackCommand) { _ in handlers.track(true) || handlers.skip(true) }
    add(commands.previousTrackCommand) { _ in handlers.track(false) || handlers.skip(false) }
    add(commands.changePlaybackPositionCommand) { event in
      guard let event = event as? MPChangePlaybackPositionCommandEvent else { return false }
      return handlers.seek(event.positionTime)
    }
    commands.stopCommand.isEnabled = false
    commands.changePlaybackRateCommand.isEnabled = false
    setSkipIntervals(back: skipBack, forward: skipForward)
  }

  func setSkipIntervals(back: Double, forward: Double) {
    let commands = MPRemoteCommandCenter.shared()
    commands.skipBackwardCommand.preferredIntervals = [NSNumber(value: back)]
    commands.skipForwardCommand.preferredIntervals = [NSNumber(value: forward)]
  }

  func update(_ info: Info) {
    guard enabled else { return }
    var dict: [String: Any] = [
      MPMediaItemPropertyTitle: info.title,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: info.elapsedSeconds,
      MPNowPlayingInfoPropertyPlaybackRate: info.playing ? info.rate : 0.0,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
    ]
    if let author = info.author { dict[MPMediaItemPropertyArtist] = author }
    if let chapter = info.chapterTitle { dict[MPMediaItemPropertyAlbumTitle] = chapter }
    if let duration = info.durationSeconds { dict[MPMediaItemPropertyPlaybackDuration] = duration }
    if let item = artworkItem(info.coverFile) { dict[MPMediaItemPropertyArtwork] = item }
    let center = MPNowPlayingInfoCenter.default()
    center.nowPlayingInfo = dict
    center.playbackState = info.playing ? .playing : .paused
  }

  func disable() {
    for (command, target) in targets {
      command.removeTarget(target)
      command.isEnabled = false
    }
    targets.removeAll()
    if enabled {
      MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
      MPNowPlayingInfoCenter.default().playbackState = .stopped
    }
    enabled = false
  }

  private func add(_ command: MPRemoteCommand, _ handler: @escaping (MPRemoteCommandEvent) -> Bool) {
    command.isEnabled = true
    targets.append((command, command.addTarget { event in handler(event) ? .success : .commandFailed }))
  }

  /// The cover is read once per file (the lock screen asks for sizes on its own queue; the image is immutable).
  private func artworkItem(_ file: URL?) -> MPMediaItemArtwork? {
    guard let file else { return nil }
    if let cached = artwork, cached.file == file { return cached.item }
    guard let image = UIImage(contentsOfFile: file.path) else { return nil }
    let item = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    artwork = (file, item)
    return item
  }
}
