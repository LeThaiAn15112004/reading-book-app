import Foundation

/// CRC-32 (IEEE 802.3, reflected polynomial 0xEDB88320) — the ZIP entry checksum, computed incrementally while an entry
/// is written (spec 027 T035). Table-driven; Foundation only (the Swift checks compile it).
struct Crc32 {
  private static let table: [UInt32] = (0..<256).map { n -> UInt32 in
    var c = UInt32(n)
    for _ in 0..<8 { c = (c & 1) != 0 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 }
    return c
  }

  private var state: UInt32 = 0xFFFF_FFFF

  mutating func update(_ bytes: UnsafeRawBufferPointer) {
    var c = state
    for b in bytes { c = Self.table[Int((c ^ UInt32(b)) & 0xFF)] ^ (c >> 8) }
    state = c
  }

  mutating func update(_ data: Data) {
    data.withUnsafeBytes { update($0) }
  }

  var value: UInt32 { state ^ 0xFFFF_FFFF }
}
