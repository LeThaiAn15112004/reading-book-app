import ExpoModulesCore

/// `ReadmateZipExtract` on iOS (spec 027, contract `ios-zip-extract-module.md`; the iOS side of Android
/// `ZipExtractModule.kt`): inflates one ZIP entry at a time for the phone's audiobook ZIP import. The host has validated
/// every argument; paths are RELATIVE to the app's Documents folder and must stay inside `zip-import/`, `books/` or
/// `staging/` (checked again here on the resolved path). Extraction runs on a serial background queue; `cancel` sets a
/// flag the extractor checks between buffers.
public class ZipExtractModule: Module {
  private static let queue = DispatchQueue(label: "readmate.zip-extract", qos: .userInitiated)
  private let lock = NSLock()
  private var cancelled = Set<String>()

  public func definition() -> ModuleDefinition {
    Name("ReadmateZipExtract")

    AsyncFunction("extractEntry") { (options: [String: Any], promise: Promise) in
      guard let archiveRel = options["archive"] as? String, let destRel = options["dest"] as? String,
        let entry = options["entry"] as? [String: Any], let cancelId = options["cancelId"] as? String,
        let localOffset = (entry["localOffset"] as? NSNumber)?.uint64Value,
        let method = (entry["method"] as? NSNumber)?.intValue,
        let compressedSize = (entry["compressedSize"] as? NSNumber)?.uint64Value,
        let size = (entry["size"] as? NSNumber)?.uint64Value,
        let crc32 = (entry["crc32"] as? NSNumber)?.uint32Value
      else {
        promise.reject("INVALID_ARGUMENT", "Bad extract arguments")
        return
      }
      let limit = (options["limit"] as? NSNumber)?.uint64Value
      let spec = ZipEntrySpec(localOffset: localOffset, method: method, compressedSize: compressedSize, size: size, crc32: crc32)
      Self.queue.async { [weak self] in
        defer { self?.clearCancel(cancelId) }
        do {
          let archive = try ZipPaths.resolve(archiveRel)
          let dest = try ZipPaths.resolve(destRel)
          let result = try ZipEntryExtractor.extract(archive: archive, entry: spec, dest: dest, limit: limit) {
            self?.isCancelled(cancelId) ?? true
          }
          promise.resolve(["size": Double(result.size), "sha256": result.sha256])
        } catch let error as ZipExtractError {
          promise.reject(error.code, error.message)
        } catch {
          promise.reject("READ_FAILED", error.localizedDescription)
        }
      }
    }

    AsyncFunction("cancel") { (cancelId: String) -> Bool in
      self.lock.lock()
      self.cancelled.insert(cancelId)
      self.lock.unlock()
      return true
    }
  }

  private func isCancelled(_ id: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return cancelled.contains(id)
  }

  private func clearCancel(_ id: String) {
    lock.lock()
    cancelled.remove(id)
    lock.unlock()
  }
}
