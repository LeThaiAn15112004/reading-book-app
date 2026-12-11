/**
 * Spec 026 (T002 / T004): the shared central-directory reader of the audiobook ZIP import (`zip/zip-directory.ts`, moved
 * from Desktop). Every archive Desktop refuses is refused here with the same code, only the directory is read, and the
 * entry data range is checked before any extractor uses it.
 */
import { describe, expect, it } from 'vitest'
import { ZIP_IMPORT_LIMITS } from '../../src/audio/audio-zip-import'
import type { RandomAccessSource } from '../../src/zip/ranged-zip'
import { ZipFormatError, entryDataRange, readZipDirectory, sniffImageMime } from '../../src/zip/zip-directory'
import { buildZip } from './zip-fixtures'

function source(bytes: Uint8Array) {
  let read = 0
  const s: RandomAccessSource = {
    size: bytes.length,
    read: async (offset, length) => {
      read += length
      return bytes.slice(offset, offset + length)
    },
  }
  return { s, read: () => read }
}

const bytes = (n: number) => new Uint8Array(n).fill(7)

async function codeOf(zip: Uint8Array): Promise<string> {
  try {
    await readZipDirectory(source(zip).s)
    return 'ok'
  } catch (e) {
    return e instanceof ZipFormatError ? e.code : `other: ${(e as Error).message}`
  }
}

describe('readZipDirectory (core, shared with Desktop)', () => {
  it('lists entries with normalised paths, folders, sizes and offsets — reading only the directory', async () => {
    const big = bytes(200_000)
    const zip = buildZip([{ name: 'Book/' }, { name: 'Book/./01 Intro.mp3', data: big }, { name: 'Book/cover.jpg', data: bytes(10) }])
    const { s, read } = source(zip)
    const dir = await readZipDirectory(s)
    expect(dir.fileSize).toBe(zip.length)
    expect(dir.entries.map((e) => [e.index, e.path, e.isDirectory, e.method, e.size])).toEqual([
      [0, 'Book', true, 0, 0],
      [1, 'Book/01 Intro.mp3', false, 0, 200_000],
      [2, 'Book/cover.jpg', false, 0, 10],
    ])
    // The EOCD tail (≤ 64 KiB + 22 B) and the directory, never the 200 KB of entry data.
    expect(read()).toBeLessThan(70_000)
  })

  it('reads ZIP64 end records', async () => {
    const dir = await readZipDirectory(source(buildZip([{ name: 'a.mp3', data: bytes(3) }], { zip64: true })).s)
    expect(dir.entries.map((e) => e.path)).toEqual(['a.mp3'])
  })

  it('decodes UTF-8 names (flag or valid bytes) and falls back to Latin-1', async () => {
    const vi = 'Chương 1 — Mở đầu.mp3'
    const latin1 = Uint8Array.from([0x43, 0x61, 0x66, 0xe9, 0x2e, 0x6d, 0x70, 0x33]) // "Café.mp3" in Latin-1
    const unflaggedUtf8 = new Uint8Array(Buffer.from('Đề.mp3', 'utf8'))
    const dir = await readZipDirectory(source(buildZip([{ name: vi }, { name: latin1 }, { name: unflaggedUtf8 }])).s)
    expect(dir.entries.map((e) => e.path)).toEqual([vi, 'Café.mp3', 'Đề.mp3'])
  })

  it('marks symlinks and encrypted entries', async () => {
    const dir = await readZipDirectory(source(buildZip([{ name: 'link.mp3', unixMode: 0o120777 }, { name: 'secret.mp3', flags: 0x801 }])).s)
    expect(dir.entries.map((e) => [e.isSymlink, e.encrypted])).toEqual([
      [true, false],
      [false, true],
    ])
  })

  it.each([
    ['not a ZIP', bytes(100), 'invalid_zip'],
    ['too short', bytes(5), 'invalid_zip'],
    ['empty', buildZip([]), 'empty_zip'],
    ['path traversal', buildZip([{ name: '../x.mp3' }]), 'unsafe_path'],
    ['absolute path', buildZip([{ name: '/etc/x.mp3' }]), 'unsafe_path'],
    ['drive letter', buildZip([{ name: 'C:/x.mp3' }]), 'unsafe_path'],
    ['backslash', buildZip([{ name: 'a\\x.mp3' }]), 'unsafe_path'],
    ['control character', buildZip([{ name: 'a\u0001.mp3' }]), 'unsafe_path'],
    ['too deep', buildZip([{ name: `${'d/'.repeat(ZIP_IMPORT_LIMITS.maxPathDepth)}x.mp3` }]), 'path_too_deep'],
    ['case duplicates', buildZip([{ name: 'A.mp3' }, { name: 'a.mp3' }]), 'duplicate_path'],
    ['one entry too large', buildZip([{ name: 'a.mp3', declaredSize: ZIP_IMPORT_LIMITS.maxAudioEntryBytes + 1 }]), 'too_large'],
    [
      'total too large',
      buildZip(Array.from({ length: 5 }, (_, i) => ({ name: `${i}.mp3`, declaredSize: ZIP_IMPORT_LIMITS.maxAudioEntryBytes }))),
      'too_large',
    ],
    ['too many entries', buildZip([{ name: 'a.mp3' }], { totalOverride: ZIP_IMPORT_LIMITS.maxEntries + 1 }), 'too_many_entries'],
    ['directory count past its bytes', buildZip([{ name: 'a.mp3' }], { totalOverride: 2 }), 'invalid_zip'],
  ])('refuses %s', async (_name, zip, code) => {
    expect(await codeOf(zip)).toBe(code)
  })
})

describe('entryDataRange', () => {
  it('gives the data start after the local header, inside the archive', async () => {
    const zip = buildZip([{ name: 'a.mp3', data: bytes(5) }])
    const { s } = source(zip)
    const [entry] = (await readZipDirectory(s)).entries
    const range = await entryDataRange(s, entry!)
    expect(range).toEqual({ start: 30 + 'a.mp3'.length, length: 5 })
  })

  it('refuses folders, symlinks, encrypted entries, unknown methods and a bad local header', async () => {
    const zip = buildZip([{ name: 'd/' }, { name: 'l.mp3', unixMode: 0o120777 }, { name: 'e.mp3', flags: 0x801 }])
    const { s } = source(zip)
    const dir = await readZipDirectory(s)
    for (const entry of dir.entries) await expect(entryDataRange(s, entry)).rejects.toMatchObject({ code: 'unsupported_entry' })
    await expect(entryDataRange(s, { ...dir.entries[1]!, isSymlink: false, method: 12 })).rejects.toMatchObject({ code: 'unsupported_entry' })
    await expect(entryDataRange(s, { ...dir.entries[1]!, isSymlink: false, localOffset: 3 })).rejects.toMatchObject({ code: 'invalid_zip' })
  })
})

describe('sniffImageMime', () => {
  it('recognises JPEG, PNG, GIF and WebP by their bytes only', () => {
    expect(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0]))).toBe('image/jpeg')
    expect(sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png')
    expect(sniffImageMime(new Uint8Array(Buffer.from('GIF89a', 'latin1')))).toBe('image/gif')
    expect(sniffImageMime(new Uint8Array(Buffer.from('RIFF\0\0\0\0WEBP', 'latin1')))).toBe('image/webp')
    expect(sniffImageMime(new Uint8Array(Buffer.from('not an image', 'latin1')))).toBeNull()
  })
})
