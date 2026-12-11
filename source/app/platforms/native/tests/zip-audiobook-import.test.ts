/**
 * Spec 026 (US3: T030, T031): importing an audiobook ZIP on the phone — preview → confirm → ONE multi-chapter audiobook
 * (chapters unpacked behind `.partial`, one transaction, cover, title from the ZIP), or the ordinary single-file import for
 * one track; and every failure path leaves no row and no file: cancel, no space, a track that does not play, a damaged
 * chapter, the archive copy changed, a database failure, a duplicate. Runs the real bridge + host services over the fake
 * disk, with the fake native extractor (real inflate) and probe.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildZip, type FixtureEntry } from '../../../../core/tests/zip/zip-fixtures'
import { prepareMobileStorage } from '../bridge'
import { createImportGroup } from '../bridge/import'
import { setAudioCoverConverter } from '../bridge/import-audio'
import { createZipAudiobookImporter } from '../bridge/zip-audiobook-import'
import { createZipImportGroup, type ZipImportBridge } from '../bridge/zip-import'
import { MOBILE_MIGRATIONS_WITHOUT_FTS } from './migrate-without-fts'
import { buildMp3 } from './audio-fixtures'
import { count, createFakeHost, type FakeHost } from './fake-host'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
const audio = (n: number, fill = 1) => new Uint8Array(n).fill(fill)

const BOOK_ZIP: FixtureEntry[] = [
  { name: 'Book/10 End.mp3', data: audio(3000, 3), deflate: true },
  { name: 'Book/1 Start.mp3', data: audio(1000, 1) },
  { name: 'Book/2 Middle.mp3', data: audio(2000, 2), deflate: true },
  { name: 'Book/cover.jpg', data: JPEG },
]

function bookPaths(host: FakeHost): string[] {
  return host.fs.paths().filter((p) => p.startsWith('books/') || p.startsWith('covers/'))
}

describe('phone audiobook ZIP import (US3)', () => {
  let host: FakeHost
  let zip: ZipImportBridge

  beforeEach(async () => {
    host = await createFakeHost()
    setAudioCoverConverter(async () => PNG)
    let importGroup: ReturnType<typeof createImportGroup> | null = null
    zip = createZipImportGroup(host.ctx, {
      importer: (request) => createZipAudiobookImporter(host.ctx, { importStaged: (input) => importGroup!.importStaged(input) })(request),
    })
    importGroup = createImportGroup(host.ctx, zip)
  })
  afterEach(() => setAudioCoverConverter(null))

  async function preview(entries: FixtureEntry[] = BOOK_ZIP, name = 'The Book.zip') {
    host.fs.queuePick(name, buildZip(entries))
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    return result.preview
  }

  it('two or more tracks → ONE audiobook: chapters in preview order, files under tracks/, cover, ZIP title; nothing left over', async () => {
    const p = await preview()
    const progress: string[] = []
    zip.onProgress((e) => progress.push(`${e.stage} ${e.done}/${e.total}`))
    const result = await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: p.defaultCoverId } })
    if (!result.ok) throw new Error(result.errorMessage)
    const bookId = result.bookId
    const book = await host.ctx.library.findById(bookId)
    expect(book).toMatchObject({ title: 'The Book', format: 'mp3', fileSizeBytes: 6000, coverPath: `covers/${bookId}.png` })
    const chapters = await host.ctx.library.listAudioChapters(bookId)
    expect(chapters.map((c) => [c.title, c.sourcePath, c.sizeBytes])).toEqual([
      ['1 Start', 'Book/1 Start.mp3', 1000],
      ['2 Middle', 'Book/2 Middle.mp3', 2000],
      ['10 End', 'Book/10 End.mp3', 3000],
    ])
    expect(book!.filePath).toBe(`books/${bookId}/tracks/${chapters[0]!.fileName}`)
    // The real bytes of each chapter are in its file (track 2 was deflated in the ZIP).
    expect(host.fs.files.get(`books/${bookId}/tracks/${chapters[1]!.fileName}`)).toEqual(audio(2000, 2))
    expect(bookPaths(host).sort()).toEqual([...chapters.map((c) => `books/${bookId}/tracks/${c.fileName}`), `covers/${bookId}.png`].sort())
    await host.settle()
    expect(host.fs.paths().filter((x) => x.startsWith('zip-import/'))).toEqual([])
    expect(progress.at(-1)).toBe('saving 3/3')
    expect(progress).toContain('extracting 3/3')
    // It plays as a multi-chapter book.
    expect(await host.api.audio.getTracks(bookId)).toMatchObject({ ok: true, tracks: chapters.map((c) => ({ id: c.id })) })
    expect(await host.api.library.getBook(bookId)).toMatchObject({ chapterCount: 3 })
  })

  it('the same ZIP again is a duplicate naming the existing book, and leaves nothing behind', async () => {
    const first = await preview()
    const done = await zip.confirm({ sessionId: first.sessionId, selection: { trackIds: first.trackOrder, coverId: null } })
    if (!done.ok) throw new Error(done.errorMessage)
    const before = bookPaths(host)
    const again = await preview()
    expect(await zip.confirm({ sessionId: again.sessionId, selection: { trackIds: again.trackOrder, coverId: null } })).toMatchObject({
      ok: false,
      errorCode: 'duplicate',
      bookId: done.bookId,
    })
    expect(bookPaths(host)).toEqual(before)
    expect(count(host, 'books')).toBe(1)
  })

  it('ONE selected track goes through the ordinary single-file import (books/{id}/file, no chapters)', async () => {
    const mp3 = buildMp3({ title: 'Chapter Two' })
    const p = await preview([BOOK_ZIP[0]!, { name: 'Book/2 Middle.mp3', data: mp3, deflate: true }, BOOK_ZIP[3]!])
    const result = await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: [p.trackOrder[0]!], coverId: p.defaultCoverId } })
    if (!result.ok) throw new Error(result.errorMessage)
    expect(host.fs.files.get(`books/${result.bookId}/file`)).toEqual(mp3)
    expect(await host.ctx.library.hasAudioChapters(result.bookId)).toBe(false)
    expect((await host.ctx.library.findById(result.bookId))?.format).toBe('mp3')
  })

  it('cancel while chapters are unpacked → cancelled, no row, no book folder', async () => {
    const p = await preview()
    let n = 0
    host.zipExtract.beforeExtract = async () => {
      if (++n === 2) await zip.cancelImport()
    }
    expect(await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: null } })).toMatchObject({ ok: false, errorCode: 'cancelled' })
    expect(count(host, 'books')).toBe(0)
    expect(bookPaths(host)).toEqual([])
  })

  it('not enough space for the chapters → insufficient_space before anything is written', async () => {
    const p = await preview()
    host.fs.available = 1000
    expect(await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: null } })).toMatchObject({
      ok: false,
      errorCode: 'insufficient_space',
    })
    expect(bookPaths(host)).toEqual([])
  })

  it('a chapter that does not play once unpacked → invalid_track naming it; everything rolled back', async () => {
    const p = await preview()
    const real = host.zipProbe.probeFile.bind(host.zipProbe)
    host.zipProbe.probeFile = async (rel) => {
      if (rel.includes('/out/0001-')) throw Object.assign(new Error('no'), { code: 'NOT_PLAYABLE' })
      return real(rel)
    }
    const result = await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: p.defaultCoverId } })
    expect(result).toMatchObject({ ok: false, errorCode: 'invalid_track' })
    expect(!result.ok && result.errorMessage).toContain('2 Middle.mp3')
    expect(bookPaths(host)).toEqual([])
    expect(count(host, 'books')).toBe(0)
  })

  it('the archive copy changed after the preview → archive_changed, nothing written', async () => {
    const p = await preview()
    const archive = `zip-import/${p.sessionId}/archive.zip`
    host.fs.files.set(archive, buildZip([...BOOK_ZIP.slice(0, 3).map((e) => ({ ...e, data: audio(900, 9) })), BOOK_ZIP[3]!]).slice(0, host.fs.files.get(archive)!.length))
    expect(await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: null } })).toMatchObject({ ok: false, errorCode: 'archive_changed' })
    expect(bookPaths(host)).toEqual([])
  })

  it('a database failure after the files and cover were placed → import_failed, folder and cover removed', async () => {
    const p = await preview()
    host.ctx.library.persistImportedAudiobook = async () => {
      throw new Error('disk I/O error')
    }
    expect(await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: p.defaultCoverId } })).toMatchObject({
      ok: false,
      errorCode: 'import_failed',
    })
    expect(bookPaths(host)).toEqual([])
  })

  it('a crash before the database write leaves a .partial folder the start-up sweep removes and reports once', async () => {
    const p = await preview()
    host.ctx.library.persistImportedAudiobook = async () => {
      // The app is "killed" here: the host side is never told; reload = a new page load that sweeps.
      throw Object.assign(new Error('killed'), { killed: true })
    }
    const abort = host.ctx.client.call.bind(host.ctx.client)
    host.ctx.client.call = (async (service: string, method: string, args?: unknown, options?: unknown) =>
      service === 'zip' && method === 'abortBook' ? undefined : abort(service, method, args, options as never)) as typeof host.ctx.client.call
    await zip.confirm({ sessionId: p.sessionId, selection: { trackIds: p.trackOrder, coverId: null } })
    expect(host.fs.paths().some((x) => x.endsWith('/.partial'))).toBe(true)
    host.ctx.client.call = abort
    await prepareMobileStorage(host.ctx, MOBILE_MIGRATIONS_WITHOUT_FTS)
    expect(bookPaths(host)).toEqual([])
    expect(await zip.interruptedImports!()).toBe(1)
    expect(await zip.interruptedImports!()).toBe(0)
  })
})

describe('host zip.extractEntries refusals', () => {
  it('refuses fewer than 2 chapters, bad file names, duplicates, an existing folder; abortBook needs the .partial marker', async () => {
    const host = await createFakeHost()
    const zip = createZipImportGroup(host.ctx)
    host.fs.queuePick('x.zip', buildZip(BOOK_ZIP))
    const r = await zip.pick()
    if (!r.ok) throw new Error(r.errorMessage)
    const sessionId = r.preview.sessionId
    const bookId = '33333333-3333-4333-8333-333333333333'
    const e = { localOffset: 0, method: 0, compressedSize: 1000, size: 1000, crc32: 0 }
    const call = (method: string, args: unknown) => host.ctx.client.call('zip', method, args)
    await expect(call('extractEntries', { sessionId, bookId, entries: [{ entry: e, fileName: '0000-abcdef12.mp3' }] })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(
      call('extractEntries', { sessionId, bookId, entries: [{ entry: e, fileName: '../x.mp3' }, { entry: e, fileName: '0001-abcdef12.mp3' }] }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(
      call('extractEntries', { sessionId, bookId, entries: [{ entry: e, fileName: '0000-abcdef12.mp3' }, { entry: e, fileName: '0000-abcdef12.mp3' }] }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    host.fs.mkdirp(`books/${bookId}`)
    await expect(
      call('extractEntries', { sessionId, bookId, entries: [{ entry: e, fileName: '0000-abcdef12.mp3' }, { entry: e, fileName: '0001-abcdef12.mp3' }] }),
    ).rejects.toMatchObject({ code: 'ALREADY_EXISTS' })
    await expect(call('abortBook', { bookId })).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
    expect(host.fs.exists(`books/${bookId}`)).toBe(true)
  })
})
