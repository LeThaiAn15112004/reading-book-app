/**
 * Spec 026: stand-ins for the native ZIP extractor (`modules/zip-extract`) and the audio player's `probeFile`, over the
 * fake host's in-memory disk. The extractor really inflates (Node `zlib`) and checks the local header, size and CRC-32,
 * like the Kotlin `ZipEntryExtractor`, so the bridge's preview / import run against real archives.
 */
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import type { ZipEntryArg, ZipExtractPort, ZipProbePort } from '../host/zip-service'
import { crc32 } from '../../../../core/tests/zip/zip-fixtures'
import type { MemoryFs } from './fake-host'

const coded = (code: string, message: string) => Object.assign(new Error(message), { code })

export class FakeZipExtract implements ZipExtractPort {
  readonly calls: { dest: string; limit?: number }[] = []
  private readonly cancelled = new Set<string>()
  /** Called before each extraction (tests use it to cancel mid-way). */
  beforeExtract: ((cancelId: string) => void | Promise<void>) | null = null

  constructor(private readonly fs: MemoryFs) {}

  async extractEntry(options: { archive: string; dest: string; entry: ZipEntryArg; limit?: number; cancelId: string }) {
    this.calls.push({ dest: options.dest, limit: options.limit })
    await this.beforeExtract?.(options.cancelId)
    if (this.cancelled.delete(options.cancelId)) throw coded('CANCELLED', 'Cancelled')
    if (!/^(zip-import|books|staging)\//.test(options.dest) || options.dest.includes('..')) throw coded('PATH_DENIED', 'path')
    const zip = this.fs.files.get(options.archive)
    if (!zip) throw coded('READ_FAILED', 'no archive')
    const { entry } = options
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    if (entry.localOffset + 30 > zip.length || view.getUint32(entry.localOffset, true) !== 0x04034b50) throw coded('INTEGRITY', 'header')
    const start = entry.localOffset + 30 + view.getUint16(entry.localOffset + 26, true) + view.getUint16(entry.localOffset + 28, true)
    if (start + entry.compressedSize > zip.length) throw coded('INTEGRITY', 'range')
    const raw = zip.subarray(start, start + entry.compressedSize)
    let data: Uint8Array
    try {
      data = entry.method === 8 ? new Uint8Array(inflateRawSync(raw)) : raw
    } catch {
      throw coded('INTEGRITY', 'damaged')
    }
    const partial = options.limit !== undefined && options.limit < entry.size
    if (!partial && (data.length !== entry.size || crc32(data) !== entry.crc32)) throw coded('INTEGRITY', 'size / crc')
    const out = partial ? data.slice(0, options.limit) : data.slice()
    this.fs.files.set(options.dest, out)
    return { size: out.length, sha256: createHash('sha256').update(out).digest('hex') }
  }

  async cancel(cancelId: string) {
    this.cancelled.add(cancelId)
    return true
  }
}

/** Plays every file unless its first byte is 0xEE ("does not play"); a whole file reports `durationOf(bytes)`. */
export class FakeZipProbe implements ZipProbePort {
  readonly probed: string[] = []
  durationOf: (bytes: Uint8Array) => number = (bytes) => bytes.length / 1000
  constructor(private readonly fs: MemoryFs) {}
  async probeFile(rel: string) {
    this.probed.push(rel)
    const bytes = this.fs.files.get(rel)
    if (!bytes) throw coded('NOT_FOUND', 'no file')
    if (bytes[0] === 0xee) throw coded('NOT_PLAYABLE', 'does not play')
    return { durationSeconds: this.durationOf(bytes) }
  }
}
