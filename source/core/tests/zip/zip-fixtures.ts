/**
 * Spec 026 (T002): a tiny ZIP writer for the audiobook ZIP import tests — stored / deflated entries, raw (non-UTF-8)
 * names, Unix symlink modes, encryption flag, faked declared sizes and entry counts, optional ZIP64 end records. Used by
 * core `zip-directory.test.ts` and the phone's `zip-import` tests.
 */
import { deflateRawSync } from 'node:zlib'

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const u16 = (v: number) => {
  const b = new Uint8Array(2)
  new DataView(b.buffer).setUint16(0, v, true)
  return b
}
const u32 = (v: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, v >>> 0, true)
  return b
}
const u64 = (v: number) => {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, BigInt(v), true)
  return b
}
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export interface FixtureEntry {
  name: string | Uint8Array
  data?: Uint8Array
  deflate?: boolean
  flags?: number
  /** Unix host + mode (symlink fixtures). */
  unixMode?: number
  /** Declared uncompressed size (to fake huge entries without the bytes). */
  declaredSize?: number
}

/** A tiny ZIP writer: stored / deflated entries, UTF-8 flag by default, optional ZIP64 end records. */
export function buildZip(entries: FixtureEntry[], options: { zip64?: boolean; totalOverride?: number } = {}): Uint8Array {
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const data = e.data ?? new Uint8Array(0)
    const body = e.deflate ? new Uint8Array(deflateRawSync(data)) : data
    const name = typeof e.name === 'string' ? new Uint8Array(Buffer.from(e.name, 'utf8')) : e.name
    const flags = e.flags ?? (typeof e.name === 'string' ? 0x800 : 0)
    const method = e.deflate ? 8 : 0
    const size = e.declaredSize ?? data.length
    const local = concat([u32(0x04034b50), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(crc32(data)), u32(body.length), u32(size), u16(name.length), u16(0), name, body])
    const madeBy = e.unixMode !== undefined ? (3 << 8) | 20 : 20
    const ext = e.unixMode !== undefined ? (e.unixMode << 16) >>> 0 : 0
    centrals.push(concat([u32(0x02014b50), u16(madeBy), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(crc32(data)), u32(body.length), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(ext), u32(offset), name]))
    locals.push(local)
    offset += local.length
  }
  const cd = concat(centrals)
  const total = options.totalOverride ?? entries.length
  const tail = options.zip64
    ? [
        concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(total), u64(total), u64(cd.length), u64(offset)]),
        concat([u32(0x07064b50), u32(0), u64(offset + cd.length), u32(1)]),
        concat([u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff), u32(0xffffffff), u32(0xffffffff), u16(0)]),
      ]
    : [concat([u32(0x06054b50), u16(0), u16(0), u16(total), u16(total), u32(cd.length), u32(offset), u16(0)])]
  return concat([...locals, cd, ...tail])
}

