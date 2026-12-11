/**
 * Spec 026 (research R1): the bounded central-directory reader of the audiobook ZIP import, shared by both hosts.
 * Moved from Desktop's `electron/zip-import/zip-reader.ts` unchanged in behaviour: it reads only the End Of Central
 * Directory record (last ≤ 64 KiB + 22 B), an optional ZIP64 record and the central directory (≤ 16 MiB) — never entry
 * data — and rejects the whole archive on anything unsafe. Entry data is the host's job (Node `zlib` on Desktop, the
 * native `ZipExtract` module on the phone); {@link entryDataRange} gives both the same bounds check.
 *
 * Pure: the file access is the injected {@link RandomAccessSource}. The archive is untrusted: every failure is a
 * {@link ZipFormatError} with a stable code.
 */
import { ZIP_IMPORT_LIMITS, collisionKey, normalizeArchivePath, type ZipRejectCode } from '../audio/audio-zip-import.js'
import { decodeUtf8, type RandomAccessSource } from './ranged-zip.js'

export class ZipFormatError extends Error {
  constructor(
    readonly code: ZipRejectCode | 'unsupported_entry' | 'size_mismatch' | 'cancelled',
    message: string,
  ) {
    super(message)
    this.name = 'ZipFormatError'
  }
}

export interface ZipEntryRecord {
  /** Index in the central directory; the preview id is `e<index>`. */
  index: number
  /** Normalised, safe relative path (no trailing slash). */
  path: string
  isDirectory: boolean
  isSymlink: boolean
  encrypted: boolean
  method: number
  crc32: number
  compressedSize: number
  size: number
  localOffset: number
}

export interface ZipDirectory {
  fileSize: number
  entries: ZipEntryRecord[]
}

const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50
const SIG_ZIP64_EOCD = 0x06064b50
const SIG_CENTRAL = 0x02014b50
const SIG_LOCAL = 0x04034b50
const EOCD_MIN = 22
const MAX_COMMENT = 0xffff
const LOCAL_HEADER = 30

const invalid = (message: string): ZipFormatError => new ZipFormatError('invalid_zip', message)

function dv(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function u64(view: DataView, at: number, what: string): number {
  const value = view.getBigUint64(at, true)
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid(`${what} out of range`)
  return Number(value)
}

async function readAt(source: RandomAccessSource, position: number, length: number): Promise<Uint8Array> {
  if (position < 0 || position + length > source.size) throw invalid('archive is truncated')
  if (length === 0) return new Uint8Array(0)
  const bytes = await source.read(position, length)
  if (bytes.length !== length) throw invalid('archive is truncated')
  return bytes
}

/** True when `bytes` is well-formed UTF-8 (no overlongs, no surrogates, ≤ U+10FFFF). */
function isValidUtf8(bytes: Uint8Array): boolean {
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i] as number
    if (b < 0x80) {
      i += 1
      continue
    }
    let need: number
    let min: number
    if (b >= 0xc2 && b <= 0xdf) [need, min] = [1, 0x80]
    else if (b >= 0xe0 && b <= 0xef) [need, min] = [2, 0x800]
    else if (b >= 0xf0 && b <= 0xf4) [need, min] = [3, 0x10000]
    else return false
    let cp = b & (need === 1 ? 0x1f : need === 2 ? 0x0f : 0x07)
    for (let k = 1; k <= need; k += 1) {
      const c = bytes[i + k]
      if (c === undefined || (c & 0xc0) !== 0x80) return false
      cp = (cp << 6) | (c & 0x3f)
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false
    i += need + 1
  }
  return true
}

/** Entry name: UTF-8 when flagged or valid, else Latin-1 (old archivers), as Desktop did with `TextDecoder({ fatal })`. */
function decodeName(raw: Uint8Array, flags: number): string {
  if (flags & 0x800 || isValidUtf8(raw)) return decodeUtf8(raw)
  let out = ''
  for (const b of raw) out += String.fromCharCode(b)
  return out
}

/**
 * Read and validate the central directory. Rejects the whole archive on: not a ZIP, empty, too many entries,
 * unsafe or too deep paths, duplicate (normalised) paths, any entry or the total above the size limits.
 */
export async function readZipDirectory(source: RandomAccessSource): Promise<ZipDirectory> {
  const fileSize = source.size
  if (fileSize < EOCD_MIN) throw invalid('not a ZIP archive')

  const tailLen = Math.min(fileSize, EOCD_MIN + MAX_COMMENT)
  const tail = await readAt(source, fileSize - tailLen, tailLen)
  const tv = dv(tail)
  let eocd = -1
  for (let i = tail.length - EOCD_MIN; i >= 0; i -= 1) {
    if (tv.getUint32(i, true) === SIG_EOCD && i + EOCD_MIN + tv.getUint16(i + 20, true) === tail.length) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw invalid('not a ZIP archive')

  let total = tv.getUint16(eocd + 10, true)
  let cdSize = tv.getUint32(eocd + 12, true)
  let cdOffset = tv.getUint32(eocd + 16, true)
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locatorPos = fileSize - tailLen + eocd - 20
    if (locatorPos < 0) throw invalid('missing ZIP64 locator')
    const locator = dv(await readAt(source, locatorPos, 20))
    if (locator.getUint32(0, true) !== SIG_ZIP64_LOCATOR) throw invalid('missing ZIP64 locator')
    const z64Pos = u64(locator, 8, 'ZIP64 offset')
    if (z64Pos + 56 > fileSize) throw invalid('bad ZIP64 record')
    const z64 = dv(await readAt(source, z64Pos, 56))
    if (z64.getUint32(0, true) !== SIG_ZIP64_EOCD) throw invalid('bad ZIP64 record')
    total = u64(z64, 32, 'entry count')
    cdSize = u64(z64, 40, 'directory size')
    cdOffset = u64(z64, 48, 'directory offset')
  }

  if (total === 0) throw new ZipFormatError('empty_zip', 'The archive is empty.')
  if (total > ZIP_IMPORT_LIMITS.maxEntries) {
    throw new ZipFormatError('too_many_entries', `The archive has more than ${ZIP_IMPORT_LIMITS.maxEntries} files.`)
  }
  if (cdSize > ZIP_IMPORT_LIMITS.maxCentralDirectoryBytes) {
    throw new ZipFormatError('too_large', 'The archive directory is too large.')
  }
  if (cdOffset + cdSize > fileSize) throw invalid('directory is outside the archive')

  const cdBytes = await readAt(source, cdOffset, cdSize)
  const cd = dv(cdBytes)
  const entries: ZipEntryRecord[] = []
  const seen = new Set<string>()
  let declaredTotal = 0
  let pos = 0
  for (let index = 0; index < total; index += 1) {
    if (pos + 46 > cdBytes.length || cd.getUint32(pos, true) !== SIG_CENTRAL) throw invalid('damaged directory')
    const madeBy = cd.getUint16(pos + 4, true)
    const flags = cd.getUint16(pos + 8, true)
    const method = cd.getUint16(pos + 10, true)
    const crc32 = cd.getUint32(pos + 16, true)
    let compressedSize = cd.getUint32(pos + 20, true)
    let size = cd.getUint32(pos + 24, true)
    const nameLen = cd.getUint16(pos + 28, true)
    const extraLen = cd.getUint16(pos + 30, true)
    const commentLen = cd.getUint16(pos + 32, true)
    const extAttr = cd.getUint32(pos + 38, true)
    let localOffset = cd.getUint32(pos + 42, true)
    const next = pos + 46 + nameLen + extraLen + commentLen
    if (next > cdBytes.length) throw invalid('damaged directory')

    if (size === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      let e = pos + 46 + nameLen
      const extraEnd = e + extraLen
      while (e + 4 <= extraEnd) {
        const id = cd.getUint16(e, true)
        const len = cd.getUint16(e + 2, true)
        if (id === 0x0001) {
          let f = e + 4
          const end = e + 4 + len
          const take = (): number => {
            if (f + 8 > end) throw invalid('bad ZIP64 extra field')
            const v = u64(cd, f, 'entry field')
            f += 8
            return v
          }
          if (size === 0xffffffff) size = take()
          if (compressedSize === 0xffffffff) compressedSize = take()
          if (localOffset === 0xffffffff) localOffset = take()
          break
        }
        e += 4 + len
      }
      if (size === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
        throw invalid('bad ZIP64 entry')
      }
    }

    const rawName = decodeName(cdBytes.subarray(pos + 46, pos + 46 + nameLen), flags)
    const isDirectory = rawName.endsWith('/')
    const normalized = normalizeArchivePath(rawName)
    if (!normalized.ok) {
      throw new ZipFormatError(normalized.code, `The archive contains an unsafe path (${normalized.reason}).`)
    }
    const key = collisionKey(normalized.path)
    if (seen.has(key)) {
      throw new ZipFormatError('duplicate_path', 'The archive contains two entries with the same path.')
    }
    seen.add(key)

    if (size > ZIP_IMPORT_LIMITS.maxAudioEntryBytes) {
      throw new ZipFormatError('too_large', 'A file in the archive is too large.')
    }
    declaredTotal += size
    if (declaredTotal > ZIP_IMPORT_LIMITS.maxTotalBytes) {
      throw new ZipFormatError('too_large', 'The archive is too large when unpacked.')
    }

    entries.push({
      index,
      path: normalized.path,
      isDirectory,
      // Unix host (3) with S_IFLNK in the high word of the external attributes.
      isSymlink: madeBy >> 8 === 3 && ((extAttr >>> 16) & 0o170000) === 0o120000,
      encrypted: (flags & 1) !== 0,
      method,
      crc32,
      compressedSize,
      size,
      localOffset,
    })
    pos = next
  }
  return { fileSize, entries }
}

/**
 * Where an entry's (compressed) data lies, after the checks every extractor needs: a regular, unencrypted, stored or
 * deflated file whose local header is real and whose data stays inside the archive.
 */
export async function entryDataRange(source: RandomAccessSource, entry: ZipEntryRecord): Promise<{ start: number; length: number }> {
  if (entry.isDirectory || entry.isSymlink) throw new ZipFormatError('unsupported_entry', 'Not a regular file.')
  if (entry.encrypted) throw new ZipFormatError('unsupported_entry', 'The file is password protected.')
  if (entry.method !== 0 && entry.method !== 8) {
    throw new ZipFormatError('unsupported_entry', `Unsupported compression method (${entry.method}).`)
  }
  if (entry.method === 0 && entry.compressedSize !== entry.size) throw invalid('damaged entry')
  const header = dv(await readAt(source, entry.localOffset, LOCAL_HEADER))
  if (header.getUint32(0, true) !== SIG_LOCAL) throw invalid('damaged entry header')
  const start = entry.localOffset + LOCAL_HEADER + header.getUint16(26, true) + header.getUint16(28, true)
  if (start + entry.compressedSize > source.size) throw invalid('entry is outside the archive')
  return { start, length: entry.compressedSize }
}

/** Raster formats a cover may be; checked on the bytes, not the name. */
export function sniffImageMime(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return 'image/png'
  if (b.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'image/gif'
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}
