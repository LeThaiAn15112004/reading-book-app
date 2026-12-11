import Compression
import CryptoKit
import Foundation

/// One entry as core `readZipDirectory` describes it.
struct ZipEntrySpec {
  let localOffset: UInt64
  let method: Int
  let compressedSize: UInt64
  let size: UInt64
  let crc32: UInt32
}

/// Spec 027 (contract `ios-zip-extract-module.md`; the iOS side of Android `ZipEntryExtractor.kt`): streams ONE stored /
/// deflated entry of an untrusted ZIP into a new file, never holding it whole (256 KiB buffers). The local header is read
/// here (its signature and the data range are checked again, whatever the WebView computed); the byte count is enforced
/// on the ACTUAL output and the CRC-32 checked at the end; the output is hashed (SHA-256) while it is written. With
/// `limit` below the entry size only that prefix is written (a probe: no CRC). On any failure the destination is deleted.
/// Raw DEFLATE through the Compression framework (`COMPRESSION_ZLIB` is RFC 1951 without a zlib header).
enum ZipEntryExtractor {
  private static let sigLocal: UInt32 = 0x0403_4b50
  private static let localHeader = 30
  static let bufferSize = 256 * 1024

  struct Result: Equatable {
    let size: UInt64
    let sha256: String
  }

  static func extract(
    archive: URL, entry: ZipEntrySpec, dest: URL, limit: UInt64? = nil, isCancelled: () -> Bool = { false }
  ) throws -> Result {
    guard entry.method == 0 || entry.method == 8 else { throw integrity("Unsupported compression method") }
    if entry.method == 0 && entry.compressedSize != entry.size { throw integrity("Damaged entry") }
    let want = limit.map { min($0, entry.size) } ?? entry.size
    let partial = want < entry.size
    let fm = FileManager.default
    if fm.fileExists(atPath: dest.path) { throw integrity("The destination already exists") }
    do {
      try fm.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
    } catch {
      throw ioError(error)
    }
    do {
      return try run(archive: archive, entry: entry, dest: dest, want: want, partial: partial, isCancelled: isCancelled)
    } catch let error as ZipExtractError {
      try? fm.removeItem(at: dest)
      throw error
    } catch {
      try? fm.removeItem(at: dest)
      throw ioError(error)
    }
  }

  private static func run(
    archive: URL, entry: ZipEntrySpec, dest: URL, want: UInt64, partial: Bool, isCancelled: () -> Bool
  ) throws -> Result {
    let input: FileHandle
    do {
      input = try FileHandle(forReadingFrom: archive)
    } catch {
      throw ZipExtractError(code: "READ_FAILED", message: "The archive cannot be read")
    }
    defer { try? input.close() }
    let fileSize = try input.seekToEnd()
    guard entry.localOffset + UInt64(localHeader) <= fileSize else { throw integrity("Entry outside the archive") }
    try input.seek(toOffset: entry.localOffset)
    guard let header = try input.read(upToCount: localHeader), header.count == localHeader else {
      throw integrity("The archive is truncated")
    }
    guard le32(header, 0) == sigLocal else { throw integrity("Damaged entry header") }
    // The local header's method must match the directory's (a mismatch is a crafted archive).
    guard Int(le16(header, 8)) == entry.method else { throw integrity("Damaged entry header") }
    let start = entry.localOffset + UInt64(localHeader) + UInt64(le16(header, 26)) + UInt64(le16(header, 28))
    guard start + entry.compressedSize <= fileSize else { throw integrity("Entry outside the archive") }
    try input.seek(toOffset: start)

    guard FileManager.default.createFile(atPath: dest.path, contents: nil) else {
      throw ZipExtractError(code: "READ_FAILED", message: "The destination cannot be created")
    }
    let out = try FileHandle(forWritingTo: dest)
    defer { try? out.close() }

    var hasher = SHA256()
    var crc = Crc32()
    var written: UInt64 = 0
    /// Writes what fits in `want`; true when a probe prefix is complete (stop reading).
    func emit(_ bytes: UnsafeRawBufferPointer) throws -> Bool {
      let room = want - written
      let n = Int(min(UInt64(bytes.count), room))
      if n > 0 {
        let slice = UnsafeRawBufferPointer(rebasing: bytes[0..<n])
        let data = Data(slice)
        do {
          try out.write(contentsOf: data)
        } catch {
          throw ioError(error)
        }
        hasher.update(bufferPointer: slice)
        crc.update(slice)
        written += UInt64(n)
      }
      if !partial && UInt64(bytes.count) > room { throw integrity("An entry is larger than the archive says") }
      return partial && written >= want
    }

    var remaining = entry.compressedSize
    func readChunk() throws -> Data {
      let count = Int(min(UInt64(bufferSize), remaining))
      guard let data = try input.read(upToCount: count), !data.isEmpty else { throw integrity("The archive is truncated") }
      remaining -= UInt64(data.count)
      return data
    }

    if entry.method == 0 {
      while remaining > 0 {
        if isCancelled() { throw ZipExtractError(code: "CANCELLED", message: "Cancelled") }
        let data = try readChunk()
        if try data.withUnsafeBytes({ try emit($0) }) { break }
      }
    } else {
      try inflate(readChunk: readChunk, hasMore: { remaining > 0 }, isCancelled: isCancelled, emit: emit)
    }
    if !partial {
      guard written == entry.size else { throw integrity("An entry is smaller than the archive says") }
      guard crc.value == entry.crc32 else { throw integrity("Checksum mismatch") }
    }
    let hex = hasher.finalize().map { String(format: "%02x", $0) }.joined()
    return Result(size: written, sha256: hex)
  }

  private static func inflate(
    readChunk: () throws -> Data, hasMore: () -> Bool, isCancelled: () -> Bool,
    emit: (UnsafeRawBufferPointer) throws -> Bool
  ) throws {
    let stream = UnsafeMutablePointer<compression_stream>.allocate(capacity: 1)
    defer { stream.deallocate() }
    guard compression_stream_init(stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB) == COMPRESSION_STATUS_OK else {
      throw integrity("Damaged data")
    }
    defer { compression_stream_destroy(stream) }
    let source = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
    let target = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
    defer {
      source.deallocate()
      target.deallocate()
    }
    stream.pointee.src_size = 0
    stream.pointee.src_ptr = UnsafePointer(source)
    while true {
      if isCancelled() { throw ZipExtractError(code: "CANCELLED", message: "Cancelled") }
      if stream.pointee.src_size == 0 && hasMore() {
        let data = try readChunk()
        data.copyBytes(to: source, count: data.count)
        stream.pointee.src_ptr = UnsafePointer(source)
        stream.pointee.src_size = data.count
      }
      let finalize = !hasMore()
      stream.pointee.dst_ptr = target
      stream.pointee.dst_size = bufferSize
      let status = compression_stream_process(stream, finalize ? Int32(COMPRESSION_STREAM_FINALIZE.rawValue) : 0)
      if status == COMPRESSION_STATUS_ERROR { throw integrity("Damaged data") }
      let produced = bufferSize - stream.pointee.dst_size
      if produced > 0, try emit(UnsafeRawBufferPointer(start: target, count: produced)) { return }
      if status == COMPRESSION_STATUS_END { return }
      // No input left, none to read and nothing produced: the stream ended early (truncated / damaged data).
      if produced == 0 && stream.pointee.src_size == 0 && !hasMore() { throw integrity("Damaged data") }
    }
  }

  private static func integrity(_ message: String) -> ZipExtractError {
    ZipExtractError(code: "INTEGRITY", message: message)
  }

  private static func ioError(_ error: Error) -> ZipExtractError {
    if let e = error as? ZipExtractError { return e }
    let ns = error as NSError
    let noSpace = (ns.domain == NSPOSIXErrorDomain && ns.code == Int(ENOSPC))
      || (ns.domain == NSCocoaErrorDomain && ns.code == NSFileWriteOutOfSpaceError)
      || ((ns.userInfo[NSUnderlyingErrorKey] as? NSError).map { $0.domain == NSPOSIXErrorDomain && $0.code == Int(ENOSPC) } ?? false)
    return ZipExtractError(code: noSpace ? "NO_SPACE" : "READ_FAILED", message: ns.localizedDescription)
  }

  private static func le16(_ b: Data, _ at: Int) -> UInt16 {
    let i = b.startIndex + at
    return UInt16(b[i]) | (UInt16(b[i + 1]) << 8)
  }

  private static func le32(_ b: Data, _ at: Int) -> UInt32 {
    UInt32(le16(b, at)) | (UInt32(le16(b, at + 2)) << 16)
  }
}
