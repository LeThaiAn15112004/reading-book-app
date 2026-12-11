import Foundation

/// Spec 027: a single-file audiobook is copied to `books/{id}/file` — no extension (the same layout as Android). AVFoundation
/// picks the container from the extension, so without one it reports no playable track. This reads the first bytes and
/// names the container's MIME type, which the probe and the player pass as `AVURLAssetOverrideMIMETypeKey`. It never
/// decides the book's format (import's ranged parser does); a container it does not know is `nil` and the asset is opened
/// as before. Foundation only, so the Swift checks compile it.
enum AudioSniff {
  /// The MIME type of `url`'s container, or nil.
  static func mimeType(of url: URL) -> String? {
    guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
    defer { try? handle.close() }
    guard let head = try? handle.read(upToCount: 16), head.count >= 4 else { return nil }
    let bytes = [UInt8](head)
    if bytes.starts(with: Array("ID3".utf8)) {
      // An ID3v2 tag: the frame after it decides (MP3 or ADTS AAC). Size is 4 syncsafe bytes at offset 6.
      guard bytes.count >= 10 else { return "audio/mpeg" }
      let size = (Int(bytes[6]) << 21) | (Int(bytes[7]) << 14) | (Int(bytes[8]) << 7) | Int(bytes[9])
      let footer = (bytes[5] & 0x10) != 0 ? 10 : 0
      guard (try? handle.seek(toOffset: UInt64(10 + size + footer))) != nil,
        let frame = try? handle.read(upToCount: 2), frame.count == 2
      else { return "audio/mpeg" }
      return mimeOfFrame([UInt8](frame)) ?? "audio/mpeg"
    }
    return mimeOfHead(bytes)
  }

  /// The container named by the first bytes alone (no ID3 tag), or nil.
  static func mimeOfHead(_ bytes: [UInt8]) -> String? {
    if bytes.count >= 8, bytes[4...7].elementsEqual(Array("ftyp".utf8)) { return "audio/mp4" }
    if bytes.count >= 12, bytes.starts(with: Array("RIFF".utf8)), bytes[8...11].elementsEqual(Array("WAVE".utf8)) {
      return "audio/wav"
    }
    if bytes.starts(with: Array("fLaC".utf8)) { return "audio/flac" }
    if bytes.starts(with: Array("OggS".utf8)) { return "audio/ogg" }
    return mimeOfFrame(bytes)
  }

  /// An MPEG audio frame sync: layer bits 00 = ADTS AAC, else MPEG audio (MP3).
  static func mimeOfFrame(_ bytes: [UInt8]) -> String? {
    guard bytes.count >= 2, bytes[0] == 0xFF, (bytes[1] & 0xE0) == 0xE0 else { return nil }
    return (bytes[1] & 0x06) == 0 ? "audio/aac" : "audio/mpeg"
  }

  /// The MIME override for `url`: only when the file has no extension and its container is known.
  static func overrideMimeType(for url: URL) -> String? {
    url.pathExtension.isEmpty ? mimeType(of: url) : nil
  }
}
