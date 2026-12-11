import AVFoundation

/// Import's proof that a copied file plays on this iPhone (spec 027 research R5; the iOS side of Android `AudioProbe.kt`):
/// the file's first audio track must be playable AND decode at least `minDecodedSeconds` of audio to linear PCM within
/// `timeoutSeconds`, with `AVAssetReader` — nothing is played aloud and the audio session is never touched (an import
/// never interrupts what the user is listening to). It reports only the duration (0 = unknown); it never decides the
/// format. The completion is called once, on the main queue: the duration, or nil when the file does not play here.
enum AudioProbe {
  static let minDecodedSeconds = 0.2
  static let timeoutSeconds = 3.0

  static func run(_ url: URL, completion: @escaping (Double?) -> Void) {
    let lock = NSLock()
    var finished = false
    func finish(_ value: Double?) {
      lock.lock()
      let first = !finished
      finished = true
      lock.unlock()
      if first { DispatchQueue.main.async { completion(value) } }
    }
    // The deadline also covers an asset that never finishes loading.
    DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSeconds) { finish(nil) }
    Task.detached(priority: .userInitiated) {
      finish(await probe(url, started: Date()))
    }
  }

  private static func probe(_ url: URL, started: Date) async -> Double? {
    var options: [String: Any] = [AVURLAssetPreferPreciseDurationAndTimingKey: false]
    if let mime = AudioSniff.overrideMimeType(for: url) { options[AVURLAssetOverrideMIMETypeKey] = mime }
    let asset = AVURLAsset(url: url, options: options)
    do {
      guard let track = try await asset.loadTracks(withMediaType: .audio).first,
        try await track.load(.isPlayable)
      else { return nil }
      let duration = try await asset.load(.duration)
      let reader = try AVAssetReader(asset: asset)
      let output = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
      output.alwaysCopiesSampleData = false
      guard reader.canAdd(output) else { return nil }
      reader.add(output)
      guard reader.startReading() else { return nil }
      defer { reader.cancelReading() }
      var decoded = 0.0
      while decoded < minDecodedSeconds {
        if Date().timeIntervalSince(started) > timeoutSeconds { return nil }
        guard let buffer = output.copyNextSampleBuffer() else { break }
        decoded += seconds(of: buffer)
      }
      guard decoded >= minDecodedSeconds, reader.status != .failed else { return nil }
      let total = duration.seconds
      return total.isFinite && total > 0 ? total : 0
    } catch {
      return nil
    }
  }

  /// Decoded seconds in one PCM buffer: frames ÷ sample rate (the buffer's own duration is not always set for PCM).
  private static func seconds(of buffer: CMSampleBuffer) -> Double {
    let frames = Double(CMSampleBufferGetNumSamples(buffer))
    if let format = CMSampleBufferGetFormatDescription(buffer),
      let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee, asbd.mSampleRate > 0 {
      return frames / asbd.mSampleRate
    }
    let duration = CMSampleBufferGetDuration(buffer).seconds
    return duration.isFinite ? duration : 0
  }
}
