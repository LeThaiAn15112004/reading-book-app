import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import zlib from 'node:zlib'
import {
  ZipFormatError,
  entryDataRange,
  readZipDirectory as readCoreZipDirectory,
  type RandomAccessSource,
  type ZipDirectory,
  type ZipEntryRecord,
} from '@core'

/**
 * Minimal, bounded ZIP reader for the audiobook import preview. It reads only the end-of-central-directory
 * record and the central directory (never the whole archive), and extracts single entries by streaming them
 * through `zlib` with the byte count enforced on the ACTUAL output. `jszip` is deliberately not used: it needs the
 * whole archive in memory. The archive is untrusted: every failure here is a `ZipFormatError` with a stable code.
 */

export { ZipFormatError, type ZipDirectory, type ZipEntryRecord } from '@core'

/** A `RandomAccessSource` over an open file (core reads only the bytes it asks for). */
function fileSource(handle: fsp.FileHandle, size: number): RandomAccessSource {
  return {
    size,
    async read(offset, length) {
      const buf = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buf, 0, length, offset)
      return buf.subarray(0, bytesRead)
    },
  }
}

/**
 * Read and validate the central directory (spec 026: the parser lives in core `zip/zip-directory.ts`, shared with the
 * phone). Rejects the whole archive on: not a ZIP, empty, too many entries, unsafe or too deep paths, duplicate
 * (normalised) paths, any entry or the total above the size limits.
 */
export async function readZipDirectory(zipPath: string): Promise<ZipDirectory> {
  const handle = await fsp.open(zipPath, 'r')
  try {
    return await readCoreZipDirectory(fileSource(handle, (await handle.stat()).size))
  } finally {
    await handle.close().catch(() => {})
  }
}

/** Counts the real output and fails when it exceeds, or at the end differs from, the declared size. */
function sizeGuard(declared: number, signal?: AbortSignal): Transform {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (signal?.aborted) return cb(new ZipFormatError('cancelled', 'Cancelled'))
      seen += chunk.length
      if (seen > declared) return cb(new ZipFormatError('size_mismatch', 'An entry is larger than the archive says.'))
      cb(null, chunk)
    },
    flush(cb) {
      cb(seen === declared ? null : new ZipFormatError('size_mismatch', 'An entry is smaller than the archive says.'))
    },
  })
}

async function entryDataStream(zipPath: string, entry: ZipEntryRecord, fileSize: number, signal?: AbortSignal): Promise<Readable> {
  const handle = await fsp.open(zipPath, 'r')
  let dataStart: number
  try {
    dataStart = (await entryDataRange(fileSource(handle, fileSize), entry)).start
  } finally {
    await handle.close().catch(() => {})
  }
  if (entry.size === 0) return Readable.from([])

  const raw = fs.createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressedSize - 1 })
  const guard = sizeGuard(entry.size, signal)
  const source: Readable = entry.method === 8 ? raw.pipe(zlib.createInflateRaw()) : raw
  // pipe() does not forward errors; surface them on the returned stream.
  raw.on('error', (e) => guard.destroy(e))
  if (source !== raw) source.on('error', (e) => guard.destroy(new ZipFormatError('invalid_zip', `Damaged data (${e.message})`)))
  guard.once('close', () => {
    raw.destroy()
    source.destroy()
  })
  return source.pipe(guard)
}

/** Stream one entry to `dest`. The caller owns `dest` (and removes it on failure). */
export async function extractEntryToFile(
  zipPath: string,
  fileSize: number,
  entry: ZipEntryRecord,
  dest: string,
  signal?: AbortSignal,
): Promise<void> {
  const stream = await entryDataStream(zipPath, entry, fileSize, signal)
  await pipeline(stream, fs.createWriteStream(dest, { flags: 'wx' }))
}

/** The first `limit` bytes of an entry (the stream is abandoned once enough was read). */
export async function readEntryBytes(
  zipPath: string,
  fileSize: number,
  entry: ZipEntryRecord,
  limit: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const stream = await entryDataStream(zipPath, entry, fileSize, signal)
  const chunks: Buffer[] = []
  let got = 0
  try {
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer)
      got += (chunk as Buffer).length
      if (got >= limit) break
    }
  } finally {
    stream.destroy()
  }
  return Buffer.concat(chunks).subarray(0, limit)
}
