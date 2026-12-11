// sources: ../AudioSniff.swift
// Spec 027: a single-file book is `books/{id}/file` (no extension); the sniffer names its container for AVFoundation.
import Foundation

var failures = 0
func check(_ ok: Bool, _ label: String) {
  if !ok { failures += 1; print("FAIL \(label)") } else { print("ok   \(label)") }
}

func bytes(_ s: String) -> [UInt8] { Array(s.utf8) }
check(AudioSniff.mimeOfHead([0, 0, 0, 0x20] + bytes("ftypM4A ")) == "audio/mp4", "ftyp → audio/mp4")
check(AudioSniff.mimeOfHead(bytes("RIFF") + [1, 2, 3, 4] + bytes("WAVEfmt ")) == "audio/wav", "RIFF/WAVE → audio/wav")
check(AudioSniff.mimeOfHead(bytes("fLaC") + [0, 0, 0, 0]) == "audio/flac", "fLaC → audio/flac")
check(AudioSniff.mimeOfHead(bytes("OggS") + [0, 0, 0, 0]) == "audio/ogg", "OggS → audio/ogg")
check(AudioSniff.mimeOfHead([0xFF, 0xF1, 0x50, 0x80]) == "audio/aac", "ADTS sync → audio/aac")
check(AudioSniff.mimeOfHead([0xFF, 0xFB, 0x90, 0x64]) == "audio/mpeg", "MPEG layer III sync → audio/mpeg")
check(AudioSniff.mimeOfHead(bytes("RIFF") + [1, 2, 3, 4] + bytes("AVI LIST")) == nil, "RIFF/AVI → nil")
check(AudioSniff.mimeOfHead(bytes("%PDF-1.7")) == nil, "PDF → nil")

let dir = FileManager.default.temporaryDirectory.appendingPathComponent("sniff-\(UUID().uuidString)")
try! FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: dir) }
func write(_ name: String, _ data: [UInt8]) -> URL {
  let url = dir.appendingPathComponent(name)
  try! Data(data).write(to: url)
  return url
}
// ID3v2 tag of 4 bytes, then the frame decides.
let id3 = bytes("ID3") + [4, 0, 0, 0, 0, 0, 4] + [0, 0, 0, 0]
check(AudioSniff.mimeType(of: write("a", id3 + [0xFF, 0xFB, 0x90, 0x64])) == "audio/mpeg", "ID3 + MP3 frame → audio/mpeg")
check(AudioSniff.mimeType(of: write("b", id3 + [0xFF, 0xF1, 0x50, 0x80])) == "audio/aac", "ID3 + ADTS frame → audio/aac")
check(AudioSniff.mimeType(of: write("c", bytes("ID3") + [4, 0, 0, 0, 0, 0, 0x7F])) == "audio/mpeg", "ID3 cut short → audio/mpeg")
check(AudioSniff.mimeType(of: write("d", [1, 2])) == nil, "too short → nil")
check(AudioSniff.mimeType(of: dir.appendingPathComponent("missing")) == nil, "missing → nil")
// The override is only for a file without an extension.
let withExt = write("x.m4a", [0, 0, 0, 0x20] + bytes("ftypM4A "))
check(AudioSniff.overrideMimeType(for: withExt) == nil, "file with an extension → no override")
check(AudioSniff.overrideMimeType(for: write("file", [0, 0, 0, 0x20] + bytes("ftypM4A "))) == "audio/mp4", "`file` → override")

// Real fixtures, when present (the encoder-made files used on the Simulator).
if let fixtures = ProcessInfo.processInfo.environment["READMATE_AUDIO_FIXTURES"] {
  let expected = ["Long Spoken.m4a": "audio/mp4", "Long Book.m4b": "audio/mp4", "Long Adts.aac": "audio/aac",
    "Long Wave.wav": "audio/wav", "Long Flac.flac": "audio/flac", "Opening.mp3": "audio/mpeg"]
  for (name, mime) in expected.sorted(by: { $0.key < $1.key }) {
    let url = URL(fileURLWithPath: fixtures).appendingPathComponent(name)
    check(AudioSniff.mimeType(of: url) == mime, "fixture \(name) → \(mime)")
  }
}

if failures > 0 { print("\(failures) failed"); exit(1) }
print("all sniff checks passed")
