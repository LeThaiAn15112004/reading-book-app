import Foundation

/// Paths of the ZIP extractor (spec 027 T035; Android `ZipExtractModule.resolve`): every path comes from the host
/// RELATIVE to the app's Documents folder and must stay — after `..`, `.` and symlinks are resolved — inside
/// `zip-import/`, `books/` or `staging/`; anything else is `PATH_DENIED`. A path that does not exist yet (the
/// destination) is resolved through its deepest existing folder. Foundation only (the Swift checks compile it).
enum ZipPaths {
  static let allowedRoots = ["zip-import", "books", "staging"]

  static var documents: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  }

  static func resolve(_ rel: String, documents: URL = documents) throws -> URL {
    guard !rel.isEmpty, !rel.hasPrefix("/"), !rel.contains(".."), !rel.contains("\0") else {
      throw ZipExtractError(code: "PATH_DENIED", message: "Not an app-private import path")
    }
    let root = resolveExisting(documents)
    let file = resolveExisting(documents.appendingPathComponent(rel))
    let allowed = allowedRoots.contains { file.path.hasPrefix(root.appendingPathComponent($0).path + "/") }
    guard allowed else { throw ZipExtractError(code: "PATH_DENIED", message: "Not an app-private import path") }
    return file
  }

  /// Symlinks resolved on the deepest part of the path that exists; the rest appended as is.
  static func resolveExisting(_ url: URL) -> URL {
    var existing = url.standardizedFileURL
    var tail: [String] = []
    while !FileManager.default.fileExists(atPath: existing.path) && existing.pathComponents.count > 1 {
      tail.insert(existing.lastPathComponent, at: 0)
      existing.deleteLastPathComponent()
    }
    var resolved = existing.resolvingSymlinksInPath()
    for part in tail { resolved.appendPathComponent(part) }
    return resolved.standardizedFileURL
  }
}

/// Thrown to JS with a stable `code` (spec 026 contract host-zip-service: INTEGRITY, NO_SPACE, CANCELLED, PATH_DENIED,
/// READ_FAILED).
struct ZipExtractError: Error, Equatable {
  let code: String
  let message: String
}
