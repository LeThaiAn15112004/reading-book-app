// sources: ../AudioPaths.swift
// Spec 027 T018: the files the iOS player may open, all under Documents; nothing from JS is a path.
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
  if ok { print("  ok  \(what)") } else { failures += 1; print("  FAIL \(what) (line \(line))") }
}

let fm = FileManager.default
let docs = fm.temporaryDirectory.appendingPathComponent("docs-\(UUID().uuidString)").resolvingSymlinksInPath()
defer { try? fm.removeItem(at: docs) }
try! fm.createDirectory(at: docs.appendingPathComponent("zip-import/job"), withIntermediateDirectories: true)
try! fm.createDirectory(at: docs.appendingPathComponent("books/b1/tracks"), withIntermediateDirectories: true)
try! fm.createDirectory(at: docs.appendingPathComponent("outside"), withIntermediateDirectories: true)
try! Data([1]).write(to: docs.appendingPathComponent("zip-import/job/a.mp3"))
try! Data([1]).write(to: docs.appendingPathComponent("outside/secret.mp3"))
try! Data([1]).write(to: docs.appendingPathComponent("books/b1/tracks/0001-0123abcd.mp3"))
try! fm.createSymbolicLink(at: docs.appendingPathComponent("zip-import/job/link.mp3"), withDestinationURL: docs.appendingPathComponent("outside/secret.mp3"))
try! fm.createSymbolicLink(at: docs.appendingPathComponent("books/b1/tracks/0002-0123abcd.mp3"), withDestinationURL: docs.appendingPathComponent("outside/secret.mp3"))

check(AudioPaths.bookFile("b1", documents: docs)?.path == docs.appendingPathComponent("books/b1/file").path, "bookFile")
check(AudioPaths.bookFile("../x", documents: docs) == nil && AudioPaths.bookFile("..", documents: docs) == nil, "bookFile refuses traversal")

check(AudioPaths.probeFile("zip-import/job/a.mp3", documents: docs) != nil, "probeFile inside zip-import")
check(AudioPaths.probeFile("zip-import/job/../../outside/secret.mp3", documents: docs) == nil, "probeFile refuses ..")
check(AudioPaths.probeFile(docs.appendingPathComponent("zip-import/job/a.mp3").path, documents: docs) == nil, "probeFile refuses absolute")
check(AudioPaths.probeFile("zip-import/job/link.mp3", documents: docs) == nil, "probeFile refuses a symlink leaving zip-import")
check(AudioPaths.probeFile("zip-import/job", documents: docs) == nil, "probeFile refuses a folder")
check(AudioPaths.probeFile("zip-import/job/missing.mp3", documents: docs) == nil, "probeFile refuses a missing file")
check(AudioPaths.probeFile("outside/secret.mp3", documents: docs) == nil, "probeFile refuses outside zip-import")

check(AudioPaths.isTrackFileName("0001-0123abcd.mp3") && AudioPaths.isTrackFileName("123456-89abcdef.opus"), "chapter basenames accepted")
for bad in ["1-0123abcd.mp3", "0001-0123ABCD.mp3", "0001-0123abcd.exe", "../0001-0123abcd.mp3", "0001-0123abcd.mp3/x"] {
  check(!AudioPaths.isTrackFileName(bad), "chapter basename refused: \(bad)")
}
check(AudioPaths.trackFile("b1", "0001-0123abcd.mp3", documents: docs) != nil, "trackFile inside tracks/")
check(AudioPaths.trackFile("b1", "0002-0123abcd.mp3", documents: docs) == nil, "trackFile refuses a symlink leaving tracks/")
check(AudioPaths.coverFile("b1", documents: docs)?.lastPathComponent == "b1.png", "cover file")

if failures > 0 { print("\(failures) check(s) failed"); exit(1) }
