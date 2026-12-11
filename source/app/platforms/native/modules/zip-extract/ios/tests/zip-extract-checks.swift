// sources: ../ZipEntryExtractor.swift ../Crc32.swift ../ZipPaths.swift
// Spec 027 T034: the iOS ZIP entry extractor — sizes, CRC, SHA-256, damaged archives, prefixes, paths, cancel.
import CryptoKit
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
  if ok { print("  ok  \(what)") } else { failures += 1; print("  FAIL \(what) (line \(line))") }
}
func code(_ block: () throws -> Any) -> String? {
  do { _ = try block(); return nil } catch let e as ZipExtractError { return e.code } catch { return "OTHER:\(error)" }
}
func hex(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }

var crc = Crc32()
crc.update(Data("123456789".utf8))
check(crc.value == 0xCBF4_3926, "CRC-32 of 123456789")

let fm = FileManager.default
let work = fm.temporaryDirectory.appendingPathComponent("zipchk-\(UUID().uuidString)").resolvingSymlinksInPath()
defer { try? fm.removeItem(at: work) }
let docs = work.appendingPathComponent("Documents")
let src = work.appendingPathComponent("src")
try! fm.createDirectory(at: src, withIntermediateDirectories: true)
try! fm.createDirectory(at: docs.appendingPathComponent("zip-import/job"), withIntermediateDirectories: true)

// Sources: a compressible text and incompressible random bytes (larger than one buffer).
let text = Data(String(repeating: "Readmate audiobook chapter text. ", count: 40_000).utf8)
var random = Data(count: 700_000)
random.withUnsafeMutableBytes { p in for i in 0..<p.count { p[i] = UInt8.random(in: 0...255) } }
try! text.write(to: src.appendingPathComponent("a.txt"))
try! random.write(to: src.appendingPathComponent("b.bin"))

func zip(_ name: String, _ args: [String]) -> URL {
  let out = docs.appendingPathComponent("zip-import/job/\(name)")
  let p = Process()
  p.executableURL = URL(fileURLWithPath: "/usr/bin/zip")
  p.currentDirectoryURL = src
  p.arguments = ["-q", "-X"] + args + [out.path, "a.txt", "b.bin"]
  try! p.run()
  p.waitUntilExit()
  return out
}
let deflated = zip("deflated.zip", ["-9"])
let stored = zip("stored.zip", ["-0"])

/// Central directory → entries by name (the core reader's job; enough of it for the checks).
func entries(_ url: URL) -> [String: ZipEntrySpec] {
  let d = try! Data(contentsOf: url)
  func u16(_ i: Int) -> UInt64 { UInt64(d[i]) | UInt64(d[i + 1]) << 8 }
  func u32(_ i: Int) -> UInt64 { u16(i) | u16(i + 2) << 16 }
  var eocd = d.count - 22
  while u32(eocd) != 0x0605_4b50 { eocd -= 1 }
  var at = Int(u32(eocd + 16))
  var out: [String: ZipEntrySpec] = [:]
  for _ in 0..<Int(u16(eocd + 10)) {
    let nameLen = Int(u16(at + 28)), extra = Int(u16(at + 30)), comment = Int(u16(at + 32))
    let name = String(data: d[(at + 46)..<(at + 46 + nameLen)], encoding: .utf8)!
    out[name] = ZipEntrySpec(
      localOffset: u32(at + 42), method: Int(u16(at + 10)), compressedSize: u32(at + 20), size: u32(at + 24),
      crc32: UInt32(u32(at + 16)))
    at += 46 + nameLen + extra + comment
  }
  return out
}

var n = 0
func dest() -> URL { n += 1; return docs.appendingPathComponent("zip-import/job/out-\(n)") }

for (label, archive) in [("deflated", deflated), ("stored", stored)] {
  let e = entries(archive)
  check(e["a.txt"]!.method == (label == "stored" ? 0 : 8), "\(label): method of a.txt")
  for (name, bytes) in [("a.txt", text), ("b.bin", random)] {
    let d = dest()
    let r = try? ZipEntryExtractor.extract(archive: archive, entry: e[name]!, dest: d)
    check(r?.size == UInt64(bytes.count) && r?.sha256 == hex(bytes), "\(label) \(name): size and SHA-256")
    check((try? Data(contentsOf: d)) == bytes, "\(label) \(name): bytes")
  }
  // A probe prefix: the first bytes, no CRC check.
  let d = dest()
  let r = try? ZipEntryExtractor.extract(archive: archive, entry: e["b.bin"]!, dest: d, limit: 1000)
  check(r?.size == 1000 && r?.sha256 == hex(random.prefix(1000)), "\(label): limit writes a prefix")
}

let e = entries(deflated)
let a = e["a.txt"]!
func refused(_ spec: ZipEntrySpec, _ what: String, archive: URL = deflated, expect: String = "INTEGRITY") {
  let d = dest()
  check(code { try ZipEntryExtractor.extract(archive: archive, entry: spec, dest: d) } == expect, what)
  check(!fm.fileExists(atPath: d.path), "\(what): no output left")
}
refused(ZipEntrySpec(localOffset: a.localOffset, method: 8, compressedSize: a.compressedSize, size: a.size, crc32: a.crc32 ^ 1), "wrong CRC → INTEGRITY")
refused(ZipEntrySpec(localOffset: a.localOffset, method: 8, compressedSize: a.compressedSize, size: a.size - 1, crc32: a.crc32), "larger than said → INTEGRITY")
refused(ZipEntrySpec(localOffset: a.localOffset, method: 8, compressedSize: a.compressedSize, size: a.size + 1, crc32: a.crc32), "smaller than said → INTEGRITY")
refused(ZipEntrySpec(localOffset: a.localOffset + 1, method: 8, compressedSize: a.compressedSize, size: a.size, crc32: a.crc32), "bad local signature → INTEGRITY")
refused(ZipEntrySpec(localOffset: a.localOffset, method: 0, compressedSize: a.size, size: a.size, crc32: a.crc32), "method ≠ local header → INTEGRITY")
refused(ZipEntrySpec(localOffset: a.localOffset, method: 12, compressedSize: a.compressedSize, size: a.size, crc32: a.crc32), "unsupported method → INTEGRITY")
refused(ZipEntrySpec(localOffset: 10_000_000, method: 8, compressedSize: 10, size: 10, crc32: 0), "outside the archive → INTEGRITY")

// Truncated archive: the data range runs past the end.
let truncated = docs.appendingPathComponent("zip-import/job/truncated.zip")
let full = try! Data(contentsOf: deflated)
try! full.prefix(Int(a.localOffset) + 200).write(to: truncated)
refused(a, "truncated → INTEGRITY", archive: truncated)

// Damaged DEFLATE data.
var damaged = full
let dataStart = Int(a.localOffset) + 30 + Int(UInt16(full[Int(a.localOffset) + 26]) | UInt16(full[Int(a.localOffset) + 27]) << 8)
for i in dataStart..<(dataStart + 64) { damaged[i] = 0xFF }
let damagedUrl = docs.appendingPathComponent("zip-import/job/damaged.zip")
try! damaged.write(to: damagedUrl)
refused(a, "damaged DEFLATE → INTEGRITY", archive: damagedUrl)

// An existing destination is refused and kept.
let existing = dest()
try! Data([7]).write(to: existing)
check(code { try ZipEntryExtractor.extract(archive: deflated, entry: a, dest: existing) } == "INTEGRITY", "existing destination → INTEGRITY")
check((try? Data(contentsOf: existing)) == Data([7]), "existing destination untouched")

// Cancel between buffers.
var calls = 0
let cancelled = dest()
check(code { try ZipEntryExtractor.extract(archive: stored, entry: entries(stored)["b.bin"]!, dest: cancelled, isCancelled: { calls += 1; return calls > 1 }) } == "CANCELLED", "cancel → CANCELLED")
check(!fm.fileExists(atPath: cancelled.path), "cancel leaves no output")

// Paths.
check((try? ZipPaths.resolve("zip-import/job/x", documents: docs)) != nil, "zip-import/ allowed")
check((try? ZipPaths.resolve("books/b/tracks/0001-0123abcd.mp3", documents: docs)) != nil, "books/ allowed (not yet existing)")
check((try? ZipPaths.resolve("staging/s/file", documents: docs)) != nil, "staging/ allowed")
for bad in ["../x", "zip-import/../secret", "/etc/passwd", "covers/x.png", "zip-import", ""] {
  check(code { try ZipPaths.resolve(bad, documents: docs) } == "PATH_DENIED", "path refused: '\(bad)'")
}
try! fm.createDirectory(at: work.appendingPathComponent("elsewhere"), withIntermediateDirectories: true)
try! fm.createSymbolicLink(at: docs.appendingPathComponent("zip-import/escape"), withDestinationURL: work.appendingPathComponent("elsewhere"))
check(code { try ZipPaths.resolve("zip-import/escape/x", documents: docs) } == "PATH_DENIED", "symlink leaving zip-import → PATH_DENIED")

if failures > 0 { print("\(failures) check(s) failed"); exit(1) }
