// sources: ../CheckpointWriter.swift ../AudioPaths.swift ../SleepTimer.swift
// Spec 027 T017 (+ T027's pure part): the iOS checkpoint file and sleep timer follow Android's rules and JSON keys.
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
  if ok { print("  ok  \(what)") } else { failures += 1; print("  FAIL \(what) (line \(line))") }
}

let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cp-\(UUID().uuidString)")
try! FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: dir) }
let file = dir.appendingPathComponent(CheckpointWriter.fileName)
var now: Int64 = 1_700_000_000_000
let writer = CheckpointWriter(file: file, clock: { now })

// One entry per book, latest wins; strictly increasing stamps even with a frozen clock.
let a1 = writer.writeNow("book-a", 10, 100, 1, nil)
let a2 = writer.writeNow("book-a", 12, 100, 1.5, nil)
check(a2.updatedAt > a1.updatedAt, "updatedAt strictly increases")
writer.writeNow("book-b", 3, nil, 1, "0001-0123abcd.mp3")
var entries = writer.read()
check(entries.count == 2, "one entry per book")
check(entries.first { $0.bookId == "book-a" }?.positionSeconds == 12, "latest wins")
check(entries.first { $0.bookId == "book-b" }?.trackFile == "0001-0123abcd.mp3", "trackFile kept")
check(entries.first { $0.bookId == "book-b" }?.durationSeconds == nil, "unknown duration is null")

// JSON keys are Android's.
let json = try! JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
check((json["v"] as? Int) == 1, "v = 1")
let keys = Set(((json["entries"] as! [[String: Any]]).first { $0["bookId"] as? String == "book-b" })!.keys)
check(keys == ["bookId", "positionSeconds", "durationSeconds", "playbackRate", "updatedAt", "trackFile"], "Android field names")
let keysA = Set(((json["entries"] as! [[String: Any]]).first { $0["bookId"] as? String == "book-a" })!.keys)
check(!keysA.contains("trackFile"), "no trackFile key for a single-file book")

// ack only with the matching stamp.
check(!writer.ack("book-a", a1.updatedAt), "ack with an old stamp keeps the entry")
check(writer.ack("book-a", a2.updatedAt), "ack with the current stamp removes it")
check(writer.read().map(\.bookId) == ["book-b"], "only book-b left")
writer.drop("book-b")
check(writer.read().isEmpty, "drop removes whatever the stamp")

// Interval rule: 5 s AND moved ≥ 1 s.
now += 10_000
check(writer.onTick("book-c", 1, 50, 1, nil), "first tick writes")
now += 1_000
check(!writer.onTick("book-c", 5, 50, 1, nil), "within 5 s: no write")
now += 5_000
check(!writer.onTick("book-c", 1.5, 50, 1, nil), "moved < 1 s: no write")
check(writer.onTick("book-c", 2.5, 50, 1, nil), "after 5 s and ≥ 1 s: writes")

// An unreadable file reads as empty and is rewritten.
try! Data("not json".utf8).write(to: file)
check(writer.read().isEmpty, "unreadable file reads as empty")
writer.writeNow("book-d", 1, 2, 1, nil)
check(writer.read().map(\.bookId) == ["book-d"], "rewritten on the next write")

// A trackFile that is not a chapter basename is dropped on read.
try! JSONSerialization.data(withJSONObject: ["v": 1, "entries": [["bookId": "x", "positionSeconds": 1, "durationSeconds": NSNull(), "playbackRate": 1, "updatedAt": "t", "trackFile": "../evil.mp3"]]]).write(to: file)
check(writer.read().first?.trackFile == nil, "foreign trackFile ignored")

// ISO stamp format.
check(CheckpointWriter.iso(0) == "1970-01-01T00:00:00.000Z", "ISO UTC with milliseconds")

// Sleep timer (pure part of T027).
var clock: Int64 = 1000
let sleep = SleepTimer(clock: { clock })
check(!sleep.check(10), "off never fires")
sleep.set(.at(epochMs: 2000))
check(!sleep.check(0), "at: not yet")
clock = 2000
check(sleep.check(0), "at: fires at the time")
check(!sleep.check(0), "fires once")
sleep.set(.position(seconds: 60))
check(!sleep.check(59.6), "position: before the margin")
check(sleep.check(59.71), "position: fires within 0.3 s")
check(SleepOption.parse(["kind": "position", "seconds": 12.5]) == .position(seconds: 12.5), "parse position")
check(SleepOption.parse(["kind": "at", "atEpochMs": 5]) == .at(epochMs: 5), "parse at")
check(SleepOption.parse(["kind": "nope"]) == .off, "parse other → off")

// Chapter title rule.
let chapters = ChapterMark.parse([["startSeconds": 0, "title": "One"], ["startSeconds": 60, "title": " "], ["startSeconds": 30, "title": "Two"]])
check(ChapterMark.titleAt(chapters, 45) == "Two", "chapter at the position")
check(ChapterMark.titleAt(chapters, 70) == nil, "blank title → nil")
check(ChapterMark.clamp(-3, duration: 10) == 0 && ChapterMark.clamp(12, duration: 10) == 10 && ChapterMark.clamp(12, duration: nil) == 12, "clamp")

if failures > 0 { print("\(failures) check(s) failed"); exit(1) }
