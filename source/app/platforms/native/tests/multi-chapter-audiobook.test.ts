/**
 * Spec 026 (US1: T008, T008a, T009–T011): multi-chapter audiobooks on the phone — migration 004 rows written by
 * `persistImportedAudiobook` in ONE transaction, the `file_path` rule, `audio.getTracks` / `getChapters`, Desktop's
 * progress rule (a multi-chapter book needs its own `trackId`), the player preflight on the first chapter file, the host's
 * `trackFile` / `trackNav` validation and `NativeAudioElement` opening one chapter by `readmate-audio:{bookId}/{trackId}`.
 */
import { Book, audiobookParentSha256, chapterFileName, type AudioChapterRecord } from '@core'
import { beforeEach, describe, expect, it } from 'vitest'
import { NativeAudioElement, nativeAudioSource, resetNativeAudioForTests } from '../bridge/native-audio-element'
import { createAudioService } from '../host/audio-service'
import { RPC_VERSION } from '../host/protocol'
import { createRpcDispatcher } from '../host/rpc'
import { MobileBookRuleError, bookFilePath, bookTrackPath } from '../stores/library-store'
import { FakeAudioPort } from './fake-audio-port'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

const HEX = (n: number) => n.toString(16).padStart(64, '0')

function chaptersOf(bookId: string, count: number): AudioChapterRecord[] {
  return Array.from({ length: count }, (_, position) => {
    const id = testUuid()
    return {
      id,
      bookId,
      position,
      title: `Chapter ${position + 1}`,
      fileName: chapterFileName(position, id, 'mp3'),
      sourcePath: `book/${position + 1}.mp3`,
      fileFormat: 'mp3',
      sizeBytes: 3,
      sha256: (bookId.replaceAll('-', '') + String(position)).padEnd(64, '0').slice(0, 64),
      durationSeconds: 60 + position,
    }
  })
}

function multiBook(id: string, chapters: readonly AudioChapterRecord[], filePath = bookTrackPath(id, chapters[0]!.fileName)): Book {
  return new Book({
    id,
    title: 'Zipped book',
    filePath,
    format: 'mp3' as Book['format'],
    sha256: audiobookParentSha256(chapters.map((c) => c.sha256)),
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
}

/** A multi-chapter book: rows in the fake host's database, files in its file system. */
async function addMultiBook(host: FakeHost, count = 3, { files = true } = {}) {
  const id = testUuid()
  const chapters = chaptersOf(id, count)
  await host.ctx.library.persistImportedAudiobook(multiBook(id, chapters), chapters, ['Narrator'])
  if (files) for (const c of chapters) host.fs.files.set(bookTrackPath(id, c.fileName), new Uint8Array([1, 2, 3]))
  return { id, chapters }
}

describe('multi-chapter audiobook rows (migration 004)', () => {
  let host: FakeHost
  beforeEach(async () => {
    host = await createFakeHost()
  })

  it('persistImportedAudiobook writes the book, its author and every chapter in playback order', async () => {
    const { id, chapters } = await addMultiBook(host)
    expect((await host.ctx.library.listAudioChapters(id)).map((c) => c.id)).toEqual(chapters.map((c) => c.id))
    expect(await host.ctx.library.hasAudioChapters(id)).toBe(true)
    expect(await host.ctx.library.getAudioChapter(id, chapters[1]!.id)).toMatchObject({ position: 1, fileName: chapters[1]!.fileName })
    expect(await host.ctx.library.authorNamesForBook(id)).toBe('Narrator')
  })

  it('refuses file_path = books/{id}/file, chapters of another book, or out-of-order positions — nothing is written', async () => {
    const id = testUuid()
    const chapters = chaptersOf(id, 2)
    await expect(host.ctx.library.persistImportedAudiobook(multiBook(id, chapters, bookFilePath(id)), chapters)).rejects.toBeInstanceOf(MobileBookRuleError)
    const foreign = chaptersOf(testUuid(), 2)
    await expect(host.ctx.library.persistImportedAudiobook(multiBook(id, chapters), foreign)).rejects.toBeInstanceOf(MobileBookRuleError)
    const swapped = [chapters[1]!, chapters[0]!]
    await expect(host.ctx.library.persistImportedAudiobook(multiBook(id, chapters), swapped)).rejects.toBeInstanceOf(MobileBookRuleError)
    expect(await host.ctx.library.findById(id)).toBeUndefined()
  })

  it('a failing chapter row rolls the book back (one transaction)', async () => {
    const id = testUuid()
    const chapters = chaptersOf(id, 2)
    // A duplicate id passes no core check here, so break the table's UNIQUE (book_id, file_name) through a second book row.
    await host.ctx.library.persistImportedAudiobook(multiBook(id, chapters), chapters)
    const again = multiBook(testUuid(), chapters)
    const stolen = chapters.map((c) => ({ ...c, bookId: again.id, sha256: HEX(99) }))
    await expect(host.ctx.library.persistImportedAudiobook(again, stolen)).rejects.toThrow()
    expect(await host.ctx.library.findById(again.id)).toBeUndefined()
  })

  it('a single-file save still requires books/{id}/file', async () => {
    const id = testUuid()
    const chapters = chaptersOf(id, 2)
    await expect(host.ctx.library.save(multiBook(id, chapters))).rejects.toBeInstanceOf(MobileBookRuleError)
  })

  it('removeAudiobook deletes its chapter rows and files; removeBook refuses a multi-chapter book (Desktop rule)', async () => {
    const { id } = await addMultiBook(host)
    expect(await host.api.library.removeBook(id)).toEqual({ ok: false })
    expect(await host.api.library.removeAudiobook(id)).toMatchObject({ ok: true })
    expect(host.sql.db.prepare('SELECT COUNT(*) AS n FROM book_audio_chapters WHERE book_id = ?').get(id)).toEqual({ n: 0 })
    expect([...host.fs.files.keys()].some((k) => k.startsWith(`books/${id}/`))).toBe(false)
  })
})

describe('audio bridge for multi-chapter books', () => {
  let host: FakeHost
  beforeEach(async () => {
    resetNativeAudioForTests()
    host = await createFakeHost()
  })

  it('getTracks lists the chapters in order; getChapters is [] (the chapters ARE the tracks)', async () => {
    const { id, chapters } = await addMultiBook(host)
    expect(await host.api.audio.getTracks(id)).toEqual({
      ok: true,
      tracks: chapters.map((c) => ({ id: c.id, title: c.title, durationSeconds: c.durationSeconds })),
    })
    expect(await host.api.audio.getChapters(id)).toEqual({ ok: true, chapters: [] })
    expect(await host.api.audio.getTracks('not-a-uuid')).toEqual({ ok: false, tracks: [] })
  })

  it('progress: a multi-chapter book needs a trackId of THIS book; a single-file book refuses one', async () => {
    const { id, chapters } = await addMultiBook(host)
    const other = await addMultiBook(host)
    expect(await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 5, playbackRate: 1 } as never)).toEqual({ ok: false })
    expect(await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 5, playbackRate: 1, trackId: other.chapters[0]!.id } as never)).toEqual({ ok: false })
    expect(await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 5, playbackRate: 1, trackId: chapters[1]!.id } as never)).toEqual({ ok: true })
    expect(await host.api.overlay.getAudioProgress(id)).toMatchObject({ trackId: chapters[1]!.id, positionSeconds: 5 })

    const single = testUuid()
    await host.ctx.library.save(
      new Book({ id: single, title: 'One file', filePath: bookFilePath(single), format: 'mp3' as Book['format'], sha256: HEX(7), addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
    )
    expect(await host.api.overlay.saveAudioProgress({ bookId: single, positionSeconds: 5, playbackRate: 1, trackId: chapters[0]!.id } as never)).toEqual({ ok: false })
  })

  it('openBookContent preflight checks the first chapter file (missing → missing_file)', async () => {
    const { id } = await addMultiBook(host)
    expect(await host.api.library.openBookContent(id)).toMatchObject({ ok: true, byteLength: 0 })
    const gone = await addMultiBook(host, 2, { files: false })
    expect(await host.api.library.openBookContent(gone.id)).toMatchObject({ ok: false, errorCode: 'missing_file' })
  })
})

describe('NativeAudioElement on one chapter', () => {
  let host: FakeHost
  beforeEach(async () => {
    resetNativeAudioForTests()
    host = await createFakeHost()
    host.audio.durationOfFile = () => 61
  })

  async function open(src: string) {
    const el = new NativeAudioElement()
    const seen: string[] = []
    for (const type of ['loadedmetadata', 'error'] as const) el.addEventListener(type, () => seen.push(type))
    el.src = src
    for (let i = 0; i < 100 && seen.length === 0; i++) await host.settle()
    return { el, seen }
  }

  it('readmate-audio:{bookId}/{trackId} opens that chapter file by name; the UI never sends it', async () => {
    const { id, chapters } = await addMultiBook(host)
    const { el, seen } = await open(nativeAudioSource(id, chapters[1]!.id))
    expect(seen).toEqual(['loadedmetadata'])
    expect(el.duration).toBe(61)
    expect(host.audio.calls).toContain(`open ${id} ${chapters[1]!.fileName}`)
  })

  it('a chapter of another book, or a missing chapter file, is an error and nothing plays', async () => {
    const { id } = await addMultiBook(host)
    const other = await addMultiBook(host)
    expect((await open(nativeAudioSource(id, other.chapters[0]!.id))).seen).toEqual(['error'])
    const gone = await addMultiBook(host, 2, { files: false })
    const { el, seen } = await open(nativeAudioSource(gone.id, gone.chapters[0]!.id))
    expect(seen).toEqual(['error'])
    expect(el.nativeErrorCode).toBe('NOT_FOUND')
  })

  it('a malformed chapter token never reaches the host', async () => {
    const { id } = await addMultiBook(host)
    expect(() => nativeAudioSource(id, '../x')).toThrow()
    const el = new NativeAudioElement()
    el.src = `readmate-audio:${id}/not-a-uuid`
    el.src = `readmate-audio:${id}/${testUuid()}/extra`
    await host.settle()
    expect(host.requests.filter((r) => r === 'audio.open')).toEqual([])
  })

  it('the system next / previous reach onTrackCommand only where setTrackNav allows them', async () => {
    const { id, chapters } = await addMultiBook(host)
    const { el } = await open(nativeAudioSource(id, chapters[0]!.id))
    const commands: string[] = []
    el.onTrackCommand = (command) => commands.push(command)
    el.setTrackNav({ hasPrevious: false, hasNext: true })
    await host.settle()
    expect(host.audio.pressTrack('previous')).toBe(false)
    expect(host.audio.pressTrack('next')).toBe(true)
    for (let i = 0; i < 20 && commands.length === 0; i++) await host.settle()
    expect(commands).toEqual(['next'])
  })
})

describe('host audio.open with a chapter file', () => {
  const BOOK = '11111111-1111-4111-8111-111111111111'
  const ORIGIN = 'http://127.0.0.1:47821'
  const base = {
    bookId: BOOK,
    startSeconds: 0,
    playbackRate: 1,
    volume: 1,
    muted: false,
    skipBackSeconds: 15,
    skipForwardSeconds: 30,
    metadata: { title: 'Book', hasCover: false },
    chapters: [],
  }

  async function call(port: FakeAudioPort, method: string, args: unknown) {
    const dispatcher = createRpcDispatcher({ allowedOrigin: ORIGIN, services: { audio: createAudioService({ port, emit: () => undefined }) } })
    return (await dispatcher.handle(JSON.stringify({ v: RPC_VERSION, id: 'r1', service: 'audio', method, args }), `${ORIGIN}/index.html`)) as {
      ok: boolean
      error?: { code: string }
    }
  }

  it.each([
    ['a path', '../file'],
    ['a nested path', 'tracks/0000-abcdef12.mp3'],
    ['an unknown extension', '0000-abcdef12.exe'],
    ['a number', 7],
  ])('refuses %s as trackFile (INVALID_ARGUMENT) before the native player', async (_name, trackFile) => {
    const port = new FakeAudioPort()
    expect(await call(port, 'open', { ...base, trackFile })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(port.calls).toEqual([])
  })

  it('passes a chapter file name through; the same book on another chapter is a new session', async () => {
    const port = new FakeAudioPort()
    port.trackFileOf = () => new Uint8Array([1])
    expect(await call(port, 'open', { ...base, trackFile: '0000-abcdef12.mp3' })).toMatchObject({ ok: true })
    expect(await call(port, 'open', { ...base, trackFile: '0001-abcdef13.mp3' })).toMatchObject({ ok: true, result: { attached: false } })
    expect(port.calls).toEqual([`open ${BOOK} 0000-abcdef12.mp3`, `open ${BOOK} 0001-abcdef13.mp3`])
  })

  it('validates trackNav in setSessionInfo', async () => {
    const port = new FakeAudioPort()
    expect(await call(port, 'setSessionInfo', { sessionId: BOOK, trackNav: { hasPrevious: 'yes', hasNext: true } })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    })
  })
})

describe('host files for multi-chapter books', () => {
  it('trackExists answers for a chapter file name only; writeCover accepts a book that has chapter files', async () => {
    const host = await createFakeHost()
    const { id, chapters } = await addMultiBook(host)
    expect(await host.ctx.client.call('files', 'trackExists', { bookId: id, fileName: chapters[0]!.fileName })).toEqual({ exists: true, size: 3 })
    expect(await host.ctx.client.call('files', 'trackExists', { bookId: id, fileName: '0009-00000000.mp3' })).toEqual({ exists: false })
    await expect(host.ctx.client.call('files', 'trackExists', { bookId: id, fileName: '../file' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const base64 = btoa(String.fromCharCode(...png))
    expect(await host.ctx.client.call('files', 'writeCover', { bookId: id, base64 })).toMatchObject({ path: `covers/${id}.png` })
  })
})
