import Foundation

/// Spec 027 (contract `ios-audio-player-module.md`): every file the iOS audio player touches, resolved under the app's
/// Documents folder (the same root as `expo-file-system`'s `Paths.document`, which the host services write to). No path
/// ever comes from JS: a book is named by its id, a chapter by a validated basename, a probe file by a path relative to
/// `zip-import/`. Anything else is `nil` (the module answers `NOT_FOUND`). Foundation only, so the Swift checks compile it.
enum AudioPaths {
  static var documents: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  }

  /// Core `chapterFileName` (spec 026) — the same pattern as Android `CheckpointWriter.TRACK_FILE`.
  static let trackFilePattern = "^[0-9]{4,6}-[0-9a-f]{8}\\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$"

  static func isTrackFileName(_ name: String) -> Bool {
    name.range(of: trackFilePattern, options: .regularExpression) != nil
  }

  /// A book id is a single path component (the host already checked it is a UUID).
  static func isSafeComponent(_ value: String) -> Bool {
    !value.isEmpty && value != "." && value != ".." && !value.contains("/") && !value.contains("\0")
  }

  /// `{Documents}/books/{bookId}/file`.
  static func bookFile(_ bookId: String, documents: URL = documents) -> URL? {
    guard isSafeComponent(bookId) else { return nil }
    return documents.appendingPathComponent("books").appendingPathComponent(bookId).appendingPathComponent("file")
  }

  /// `{Documents}/books/{bookId}/tracks/{name}` — `name` must be a chapter basename and the resolved file must stay inside
  /// that folder (a symlinked chapter pointing elsewhere is refused).
  static func trackFile(_ bookId: String, _ name: String, documents: URL = documents) -> URL? {
    guard isSafeComponent(bookId), isTrackFileName(name) else { return nil }
    let folder = documents.appendingPathComponent("books").appendingPathComponent(bookId).appendingPathComponent("tracks")
    let file = folder.appendingPathComponent(name)
    guard file.resolvingSymlinksInPath().deletingLastPathComponent().path == folder.resolvingSymlinksInPath().path else {
      return nil
    }
    return file
  }

  /// Spec 026: a file the ZIP import extracted, given relative to Documents; it must resolve (after `..` and symlinks)
  /// to a regular file strictly inside `{Documents}/zip-import/`.
  static func probeFile(_ rel: String, documents: URL = documents) -> URL? {
    guard !rel.isEmpty, !rel.hasPrefix("/"), !rel.contains(".."), !rel.contains("\0") else { return nil }
    let root = documents.appendingPathComponent("zip-import").resolvingSymlinksInPath().standardizedFileURL
    let file = documents.appendingPathComponent(rel).resolvingSymlinksInPath().standardizedFileURL
    guard file.path.hasPrefix(root.path + "/"), isRegularFile(file) else { return nil }
    return file
  }

  /// `{Documents}/covers/{bookId}.png` (the host's cover file).
  static func coverFile(_ bookId: String, documents: URL = documents) -> URL? {
    guard isSafeComponent(bookId) else { return nil }
    return documents.appendingPathComponent("covers").appendingPathComponent("\(bookId).png")
  }

  /// A regular file (not a folder, not a dangling or followed-elsewhere link: the caller resolved links first).
  static func isRegularFile(_ url: URL) -> Bool {
    guard let attributes = try? FileManager.default.attributesOfItem(atPath: url.path) else { return false }
    return attributes[.type] as? FileAttributeType == .typeRegular
  }
}
