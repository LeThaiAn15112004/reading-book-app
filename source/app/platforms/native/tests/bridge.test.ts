/**
 * Mobile Bridge (spec 008, T047): `DesktopApi` satisfied, not-available behaviour, safe empty results, serialized
 * writes, the chunked `openBookContent` route and its 20 MB refusal. Runs the real bridge against the real host
 * services (`fake-host.ts`).
 */
import { defaultTypewriterStyle, emptyTypewriterDoc } from '@core'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { DEV_BOOK_MAX_BYTES } from '../host/protocol'
import type { DesktopApi } from '../bridge'
import { FOREGROUND_EVENT, MEMORY_LOW_EVENT } from '../bridge/app'
import { createBookContentSource } from '../bridge/book-content'
import { createWriteQueue, type HostClient } from '../bridge/host-client'
import { NotAvailableOnPlatformError } from '../bridge/unavailable'
import { SCAN_WINDOW_CHUNKS, createSearchGroup } from '../bridge/search'
import { createWordCountGroup } from '../bridge/word-count'
import { MobileBookIndexStore } from '../stores/book-index-store'
import { bookFilePath } from '../stores/library-store'
import { count, createFakeHost, testUuid, type FakeHost } from './fake-host'

let host: FakeHost
afterEach(() => {
  host?.sql.db.close()
  host = undefined as unknown as FakeHost
})

async function importText(name: string, body: string | Uint8Array) {
  host.fs.queuePick(name, body)
  const result = await host.api.import.fromFile()
  expect(result).toMatchObject({ ok: true })
  return result.bookId!
}

describe('the DesktopApi shape', () => {
  it('is the DesktopApi type, and every group the UI imports exists', async () => {
    host = await createFakeHost()
    expectTypeOf(host.api).toEqualTypeOf<DesktopApi>()
    const groups = ['library', 'import', 'overlay', 'txt', 'graphics', 'attachments', 'annotationTransfer', 'zipImport', 'audio', 'bookIndex', 'search', 'wordCount', 'cloud', 'notifications', 'background', 'updates', 'storage', 'translation', 'transcription'] as const
    for (const g of groups) expect(host.api[g], g).toBeTypeOf('object')
    expect(await host.api.ping()).toBe('pong')
    expect(await host.api.getAppInfo()).toMatchObject({ name: 'Readmate', transcriptionSupported: false })
  })
})

describe('not available on this platform', () => {
  it('rejects with NotAvailableOnPlatformError for methods without a failure shape', async () => {
    host = await createFakeHost()
    const error = await host.api.cloud.connect('google_drive').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NotAvailableOnPlatformError)
    expect(error).toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM', method: 'cloud.connect' })
    await expect(host.api.library.showInFolder('x')).rejects.toMatchObject({ method: 'library.showInFolder' })
    // Spec 020-7: translation is answered on the phone now (tests/translation-bridge.test.ts); transcription is not.
    await expect(host.api.transcription.getInfo('x')).rejects.toBeInstanceOf(NotAvailableOnPlatformError)
  })

  it('resolves with the method’s own failure shape and not_available when it has one', async () => {
    host = await createFakeHost()
    expect(await host.api.library.relinkBook('x')).toMatchObject({ ok: false, errorCode: 'not_available' })
    expect(await host.api.import.fromUrl('https://example.com/a.epub')).toMatchObject({ ok: false, bookId: null, errorCode: 'not_available' })
  })
})

describe('safe empty results', () => {
  it('answers what the Reader calls while reading, without errors', async () => {
    host = await createFakeHost()
    expect(await host.api.overlay.listPdfAnnotationConflicts('b')).toEqual([])
    expect(await host.api.overlay.watchPdfEmbeddedAnnotations('b')).toEqual({ ok: true })
    expect(await host.api.overlay.unwatchPdfEmbeddedAnnotations('b')).toEqual({ ok: true })
    expect(await host.api.getFullscreen()).toBe(false)
    expect(await host.api.getGoogleOAuthConfig()).toBeNull()
    for (const off of [
      host.api.onFullscreenChanged(() => {}),
      host.api.overlay.onPdfEmbeddedAnnotationsChanged(() => {}),
      host.api.bookIndex.onStatus(() => {}),
      host.api.notifications.onOpenBook(() => {}),
      host.api.transcription.onProgress(() => {}),
    ]) {
      expect(off).toBeTypeOf('function')
      expect(() => off()).not.toThrow()
    }
  })
})

describe('serialized writes', () => {
  it('runs queued tasks one at a time, in order, and a failure does not stop the next', async () => {
    const queue = createWriteQueue()
    const order: string[] = []
    let active = 0
    let maxActive = 0
    const task = (name: string, fail = false) => () =>
      new Promise<string>((resolve, reject) => {
        active++
        maxActive = Math.max(maxActive, active)
        setTimeout(() => {
          active--
          order.push(name)
          if (fail) reject(new Error(name))
          else resolve(name)
        }, 3)
      })
    const results = await Promise.allSettled([queue.run(task('a')), queue.run(task('b', true)), queue.run(task('c'))])
    expect(order).toEqual(['a', 'b', 'c'])
    expect(maxActive).toBe(1)
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
  })

  it('never lets two host transactions overlap, however many saves the UI fires at once', async () => {
    host = await createFakeHost()
    const bookId = await importText('Notes.md', '# Title\n\nSome text.')
    const original = host.sql.engine.exclusiveTransaction.bind(host.sql.engine)
    let active = 0
    let maxActive = 0
    host.sql.engine.exclusiveTransaction = async (taskFn) => {
      active++
      maxActive = Math.max(maxActive, active)
      try {
        await new Promise((r) => setTimeout(r, 2))
        return await original(taskFn)
      } finally {
        active--
      }
    }
    const locatorRef = JSON.stringify({ kind: 'text-offset', offset: 0, blockId: 'md', chapterIndex: 0 })
    const saves = Array.from({ length: 12 }, (_, i) =>
      i % 3 === 0 ? host.api.library.addBookToCollection('missing', bookId) : host.api.overlay.saveBookmark({ bookId, locatorRef, label: `b${i}` }),
    )
    saves.push(host.api.library.markAsReading(bookId), host.api.library.markAsReading(bookId))
    await Promise.all(saves)
    expect(maxActive).toBe(1)
    expect((await host.api.overlay.listBookmarks(bookId)).length).toBe(8)
  })
})

describe('library.restartBook ("Read again", spec 013)', () => {
  it('restarts an existing book: status reading, no resumable location, 0 %', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', 'Once upon a time.')
    expect(await host.api.library.markAsCompleted(bookId)).toEqual({ ok: true })
    expect(await host.api.library.restartBook(bookId)).toEqual({ ok: true })
    const [book] = await host.api.library.listBooks()
    expect(book).toMatchObject({ id: bookId, readingStatus: 'reading' })
    // The `Started` label (no Location JSON): the Reader opens at the beginning; same label as markAsReading.
    expect(book?.lastReadLocation).toBe('Started')
    expect(book?.progressPercent ?? 0).toBe(0)
  })

  it('refuses an unknown or empty id and writes nothing', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', 'Once upon a time.')
    expect(await host.api.library.markAsCompleted(bookId)).toEqual({ ok: true })
    expect(await host.api.library.restartBook(testUuid())).toEqual({ ok: false })
    expect(await host.api.library.restartBook('')).toEqual({ ok: false })
    const [book] = await host.api.library.listBooks()
    expect(book).toMatchObject({ id: bookId, readingStatus: 'completed' })
  })
})

describe('openBookContent', () => {
  it('assembles a book from 1 MiB chunks in Expo Go and returns the same ArrayBuffer result as Desktop', async () => {
    host = await createFakeHost()
    const bytes = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => (i * 7) % 251)
    host.fs.queuePick('Big.pdf', bytes)
    const { bookId } = await host.api.import.fromFile()
    host.requests.length = 0
    const result = await host.api.library.openBookContent(bookId!)
    expect(result).toMatchObject({ ok: true, bookId, format: 'pdf', byteLength: bytes.length })
    expect(Buffer.from(result.data!).equals(Buffer.from(bytes))).toBe(true)
    expect(host.requests.filter((r) => r === 'files.readChunk')).toHaveLength(3)
  })

  it('refuses a book above 20 MB in Expo Go with a clear too_large result, reading nothing', async () => {
    host = await createFakeHost()
    const bookId = await importText('Small.pdf', '%PDF-1.4 small')
    host.fs.files.set(bookFilePath(bookId), new Uint8Array(DEV_BOOK_MAX_BYTES + 1))
    const result = await host.api.library.openBookContent(bookId)
    expect(result).toMatchObject({ ok: false, errorCode: 'too_large' })
    expect(result.errorMessage).toMatch(/20 MB/)
  })

  it('reports a missing copy as missing_file, and an unknown id as not_found', async () => {
    host = await createFakeHost()
    const bookId = await importText('Gone.pdf', '%PDF-1.4')
    host.fs.remove(`books/${bookId}`)
    expect(await host.api.library.openBookContent(bookId)).toMatchObject({ ok: false, errorCode: 'missing_file' })
    expect(await host.api.library.openBookContent(testUuid())).toMatchObject({ ok: false, errorCode: 'not_found' })
  })

  it('sends nothing for TXT, as Desktop does (txt.open reads it)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Plain.txt', 'hello')
    expect(await host.api.library.openBookContent(bookId)).toMatchObject({ ok: true, format: 'txt', byteLength: 0 })
  })

  it('uses the local server in the real app: token-protected book and cover URLs, no bytes over postMessage', async () => {
    const urls: string[] = []
    const fakeFetch = (async (url: string) => {
      urls.push(url)
      return new Response(new Uint8Array([1, 2, 3]))
    }) as unknown as typeof fetch
    const neverCalled = { call: () => Promise.reject(new Error('no RPC expected')), onEvent: () => () => {} } as HostClient
    const source = createBookContentSource(neverCalled, { baseUrl: 'http://127.0.0.1:47821', token: 'tok' }, fakeFetch)
    const id = testUuid()
    expect(new Uint8Array(await source.read(id))).toEqual(new Uint8Array([1, 2, 3]))
    expect(urls).toEqual([`http://127.0.0.1:47821/books/${id}?t=tok`])
    expect(await source.coverUrl(id, '2026-01-01')).toBe(`http://127.0.0.1:47821/covers/${id}?t=tok&v=2026-01-01`)
  })
})

describe('library, overlay and txt over the bridge', () => {
  it('lists an imported book with Desktop’s DTO fields and a data: cover once one is generated', async () => {
    host = await createFakeHost()
    const bookId = await importText('My Book.pdf', '%PDF-1.4')
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    expect(await host.api.library.setGeneratedCover(bookId, png.buffer)).toEqual({ ok: true, coverUrl: expect.stringMatching(/^data:image\/png;base64,/) })
    expect(await host.api.library.setGeneratedCover(bookId, png.buffer)).toEqual({ ok: false })
    const [book] = await host.api.library.listBooks()
    expect(book).toMatchObject({ id: bookId, title: 'My Book', format: 'pdf', fileStorage: 'referenced', readingStatus: 'not-started' })
    expect(book!.coverUrl).toMatch(/^data:image\/png;base64,/)
    expect(JSON.stringify(book)).not.toMatch(/books\/|file:\/\//)
  })

  it('round-trips session state the way Desktop merges it (a settings-only save keeps the location)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Doc.md', '# A')
    const lastReadLocation = JSON.stringify({ kind: 'text-offset', offset: 4, blockId: 'md', chapterIndex: 0 })
    expect(await host.api.overlay.saveSessionState({ bookId, lastReadLocation, percent: 40, fontSize: 18 })).toEqual({ ok: true })
    expect(await host.api.overlay.saveSessionState({ bookId, fontSize: 20 })).toEqual({ ok: true })
    const state = await host.api.overlay.getSessionState(bookId)
    expect(state).toMatchObject({ bookId, percent: 40, fontSize: 20 })
    expect(JSON.parse(state!.lastReadLocation!)).toMatchObject({ kind: 'text-offset', offset: 4 })
  })

  it('saves text markup, and refuses TXT rows and kinds Mobile does not create (null, as Desktop)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Doc.md', '# A\n\nText')
    const locatorRef = JSON.stringify({ kind: 'text-offset', offset: 0, blockId: 'md', chapterIndex: 0 })
    const mdAnnotationRef = JSON.stringify({ startSegment: 0, startOffset: 0, endSegment: 0, endOffset: 1 })
    const saved = await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'highlight', colorHex: '#FFEB3B', mdAnnotationRef, note: ' n ' })
    expect(saved).toMatchObject({ bookId, styleKind: 'highlight', note: 'n', mdAnnotationRef })
    expect(await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'rectangle', colorHex: '#000' })).toBeNull()
    expect(await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'typewriter', colorHex: '#000' })).toBeNull()
    expect(await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'highlight', colorHex: '#000', txtAnnotationRef: '{"startOffset":0,"endOffset":1}' })).toBeNull()
    expect(await host.api.overlay.saveHighlight({ bookId, locatorRef: 'not json', styleKind: 'highlight', colorHex: '#000' })).toBeNull()
    expect(await host.api.overlay.listHighlights(bookId)).toHaveLength(1)
    expect(await host.api.overlay.deleteHighlight({ bookId, id: saved!.id })).toEqual({ ok: true })
    expect(count(host, 'notes')).toBe(0)
  })

  it('saves a typewriter note with its document (round-trip) and refuses one without it (spec 020-4)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Doc.pdf', '%PDF-1.4')
    const locatorRef = JSON.stringify({ kind: 'page-rect', page: 1, chapterIndex: 0 })
    const doc = emptyTypewriterDoc(defaultTypewriterStyle())
    const rect = { x: 0.1, y: 0.1, width: 0.3, height: 0.05, pageIndex: 0 }
    const pdfAnnotationRef = JSON.stringify({ pageIndex: 0, rects: [rect], typewriter: doc })
    const saved = await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'typewriter', colorHex: '#000000', note: 'Ghi chú ', pdfAnnotationRef })
    expect(saved).toMatchObject({ bookId, styleKind: 'typewriter', note: 'Ghi chú ' })
    expect(JSON.parse(saved!.pdfAnnotationRef!)).toMatchObject({ pageIndex: 0, typewriter: doc })
    const without = JSON.stringify({ pageIndex: 0, rects: [rect] })
    expect(await host.api.overlay.saveHighlight({ bookId, locatorRef, styleKind: 'typewriter', colorHex: '#000000', note: 'Ghi chú', pdfAnnotationRef: without })).toBeNull()
    expect(await host.api.overlay.listHighlights(bookId)).toHaveLength(1)
  })

  it('saves, lists and deletes PDF ink strokes with the validation of Main (spec 020-3)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Doc.md', '# A')
    const locatorRef = JSON.stringify({ kind: 'page-rect', page: 1, chapterIndex: 0 })
    const ink = { pageIndex: 0, penStyle: 'pen', width: 0.003, paths: [[[0.1, 0.1], [0.2, 0.2]]] }
    const pdfInkRef = JSON.stringify(ink)
    const good = { bookId, locatorRef, colorHex: '#1E88E5', opacity: 1, pdfInkRef }
    expect(await host.api.overlay.listInk(bookId)).toEqual([])
    const saved = await host.api.overlay.saveInk(good)
    expect(saved).toMatchObject({ bookId, colorHex: '#1E88E5', opacity: 1 })
    expect(JSON.parse(saved!.locatorRef)).toMatchObject({ kind: 'page-rect', page: 1 })
    expect(JSON.parse(saved!.pdfInkRef)).toMatchObject(ink)
    const refused = [
      { ...good, bookId: '' },
      { ...good, locatorRef: 'not json' },
      { ...good, pdfInkRef: 'not json' },
      { ...good, locatorRef: JSON.stringify({ kind: 'page-rect', page: 3, chapterIndex: 2 }) },
      { ...good, colorHex: 'blue' },
      { ...good, opacity: 0 },
      { ...good, opacity: 1.5 },
      { ...good, opacity: Number.NaN },
    ]
    for (const input of refused) expect(await host.api.overlay.saveInk(input)).toBeNull()
    expect(await host.api.overlay.listInk(bookId)).toHaveLength(1)
    expect(await host.api.overlay.listHighlights(bookId)).toEqual([])
    expect(await host.api.overlay.deleteInk({ bookId, id: saved!.id })).toEqual({ ok: true })
    expect(await host.api.overlay.listInk(bookId)).toEqual([])
    expect(await host.api.overlay.deleteInk({ bookId: 1 as never, id: saved!.id })).toEqual({ ok: false })
  })

  it('opens TXT decoded as Desktop decodes it (spec 020-9: editable under the phone limit)', async () => {
    host = await createFakeHost()
    const bookId = await importText('Poem.txt', new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Xin chào\r\nthế giới')]))
    expect(await host.api.txt.open(bookId)).toMatchObject({ ok: true, text: 'Xin chào\nthế giới', revision: 0, editable: true, edited: false, encoding: 'utf-8', highlights: [] })
    const legacy = await importText('Old.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9]))
    expect(await host.api.txt.open(legacy)).toMatchObject({ ok: true, text: 'café', notices: ['legacy_encoding'] })
  })

  it('runs onRequestFlushSession when the app goes to the background', async () => {
    host = await createFakeHost()
    let flushed = 0
    const off = host.api.onRequestFlushSession(() => {
      flushed++
    })
    host.emit('lifecycle', { state: 'active' })
    host.emit('lifecycle', { state: 'background' })
    await host.settle()
    expect(flushed).toBe(1)
    off()
    host.emit('lifecycle', { state: 'background' })
    await host.settle()
    expect(flushed).toBe(1)
  })

  it('spec 020-5: memoryLow becomes readmate:memory-low and does not flush; background still flushes', async () => {
    host = await createFakeHost()
    const target = new EventTarget()
    vi.stubGlobal('window', target)
    try {
      const seen: string[] = []
      target.addEventListener(MEMORY_LOW_EVENT, () => seen.push('memoryLow'))
      target.addEventListener(FOREGROUND_EVENT, (e) => seen.push((e as CustomEvent<{ active: boolean }>).detail.active ? 'active' : 'background'))
      let flushed = 0
      host.api.onRequestFlushSession(() => {
        flushed++
      })
      host.emit('lifecycle', { state: 'memoryLow' })
      await host.settle()
      expect(seen).toEqual(['memoryLow'])
      expect(flushed).toBe(0)
      host.emit('lifecycle', { state: 'background' })
      await host.settle()
      expect(seen).toEqual(['memoryLow', 'background'])
      expect(flushed).toBe(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('collections: bulk add and undo position (spec 015)', () => {
  async function setup(n: number) {
    host = await createFakeHost()
    const ids: string[] = []
    for (let i = 0; i < n; i++) ids.push(await importText(`Book ${i}.txt`, `Body number ${i}.`))
    const collection = await host.api.library.createCollection({ name: 'Shelf' })
    return { ids, collectionId: collection.id }
  }
  const bookIdsOf = async (collectionId: string) =>
    (await host.api.library.listCollections()).find((c) => c.id === collectionId)!.bookIds
  const updatedAtOf = (collectionId: string) =>
    (host.sql.db.prepare('SELECT updated_at FROM collections WHERE id = ?').get(collectionId) as { updated_at: string }).updated_at

  it('appends the given books in order after the existing ones, in one step', async () => {
    const { ids, collectionId } = await setup(4)
    expect(await host.api.library.addBookToCollection(collectionId, ids[3]!)).toEqual({ ok: true })
    const result = await host.api.library.addBooksToCollection(collectionId, [ids[1]!, ids[0]!, ids[2]!])
    expect(result).toEqual({ ok: true, added: [ids[1], ids[0], ids[2]], skipped: [] })
    expect(await bookIdsOf(collectionId)).toEqual([ids[3], ids[1], ids[0], ids[2]])
  })

  it('skips unknown, already present and repeated ids; the collection is touched once', async () => {
    const { ids, collectionId } = await setup(3)
    await host.api.library.addBookToCollection(collectionId, ids[0]!)
    host.sql.db.prepare("UPDATE collections SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(collectionId)
    const result = await host.api.library.addBooksToCollection(collectionId, [ids[0]!, 'unknown', ids[1]!, ids[1]!, ids[2]!])
    expect(result).toEqual({ ok: true, added: [ids[1], ids[2]], skipped: [ids[0], 'unknown', ids[1]] })
    expect(await bookIdsOf(collectionId)).toEqual([ids[0], ids[1], ids[2]])
    expect(updatedAtOf(collectionId)).not.toBe('2000-01-01T00:00:00.000Z')
  })

  it('refuses an unknown collection and an invalid list without changing anything', async () => {
    const { ids, collectionId } = await setup(1)
    const refused = { ok: false, added: [], skipped: [] }
    expect(await host.api.library.addBooksToCollection('missing', ids)).toEqual(refused)
    expect(await host.api.library.addBooksToCollection(collectionId, [])).toEqual(refused)
    expect(await host.api.library.addBooksToCollection(collectionId, [1 as unknown as string])).toEqual(refused)
    expect(await host.api.library.addBooksToCollection(collectionId, Array.from({ length: 2001 }, () => ids[0]!))).toEqual(refused)
    expect(await bookIdsOf(collectionId)).toEqual([])
  })

  it('rolls back the whole add when the transaction fails', async () => {
    const { ids, collectionId } = await setup(2)
    host.sql.failNextTransactionMatching(/INSERT OR IGNORE INTO collection_books/)
    expect(await host.api.library.addBooksToCollection(collectionId, ids)).toEqual({ ok: false, added: [], skipped: [] })
    expect(await bookIdsOf(collectionId)).toEqual([])
  })

  it('remove returns the sort order, and adding with it restores the same order (Undo)', async () => {
    const { ids, collectionId } = await setup(4)
    await host.api.library.addBooksToCollection(collectionId, ids)
    const removed = await host.api.library.removeBookFromCollection(collectionId, ids[1]!)
    expect(removed).toEqual({ ok: true, sortOrder: 1 })
    expect(await host.api.library.removeBookFromCollection(collectionId, ids[1]!)).toEqual({ ok: false })
    expect(await host.api.library.addBookToCollection(collectionId, ids[1]!, removed.sortOrder)).toEqual({ ok: true })
    expect(await bookIdsOf(collectionId)).toEqual(ids)
  })

  it('refuses a sort order that is not an integer in 0…2^31-1, and an undo after the collection or book is gone', async () => {
    const { ids, collectionId } = await setup(2)
    for (const bad of [-1, 1.5, Number.NaN, 2 ** 31, '3' as unknown as number]) {
      expect(await host.api.library.addBookToCollection(collectionId, ids[0]!, bad), String(bad)).toEqual({ ok: false })
    }
    expect(await host.api.library.removeBook(ids[1]!)).toMatchObject({ ok: true })
    expect(await host.api.library.addBookToCollection(collectionId, ids[1]!, 0)).toEqual({ ok: false })
    expect(await host.api.library.deleteCollection(collectionId)).toEqual({ ok: true })
    expect(await host.api.library.addBookToCollection(collectionId, ids[0]!, 0)).toEqual({ ok: false })
  })
})

describe('search.searchBook (spec 020-5, T030; scan path)', () => {
  const loc = (chapterIndex: number) => JSON.stringify({ kind: 'text-offset', chapterIndex, offset: 0 })
  const chunk = (chapterIndex: number, content: string) => ({
    content,
    locationStart: loc(chapterIndex),
    locationEnd: loc(chapterIndex),
    wordCount: content.split(/\s+/).filter(Boolean).length,
    wordLangs: { en: content.split(/\s+/).filter(Boolean).length },
  })

  async function bookWithIndex(parts: string[][][], options: { status?: 'building' | 'ready'; partsTotal?: number } = {}) {
    const bookId = await importText('Lamps.txt', 'placeholder')
    const store = new MobileBookIndexStore(host.ctx.db)
    await store.prepare(bookId)
    for (const [part, chapters] of parts.entries()) {
      await store.beginPart(bookId, part)
      await store.commitPart(
        bookId,
        part,
        chapters.flatMap((texts, chapterIndex) => texts.map((t) => chunk(part * 10 + chapterIndex, t))),
        chapters.flat().map((t) => t),
      )
    }
    await store.setPartsTotal(bookId, options.partsTotal ?? parts.length)
    if ((options.status ?? 'ready') === 'ready') await store.markReady(bookId)
    return { bookId, store }
  }

  function group(paused: 'memoryLow' | null = null) {
    return createSearchGroup(host.ctx, { ensure: async () => ({ state: 'indexing' }), pausedReason: () => paused })
  }

  it('finds all 12 matches with snippets and chapter indexes (acceptance 1)', async () => {
    host = await createFakeHost()
    const { bookId } = await bookWithIndex([
      [['a lamp here and a lamp there', 'no light'], ['lamp lamp lamp']],
      [['the lamp lamp', 'lamplight lamp'], ['lamp, lamp. lamp!']],
    ])
    const result = await group().searchBook({ bookId, query: 'lamp' })
    expect(result.state).toBe('ok')
    if (result.state !== 'ok') return
    expect(result.totalMatches).toBe(12)
    expect(result.matches).toHaveLength(12)
    expect(result.matches.map((m) => m.chapterIndex)).toEqual([0, 0, 1, 1, 1, 10, 10, 10, 10, 11, 11, 11])
    expect(result.matches[0]!.snippet).toMatchObject({ before: 'a ', match: 'lamp' })
    expect(result.scan).toEqual({ next: null })
    expect(result.index).toBeUndefined()
  })

  it('answers no match with a total of 0', async () => {
    host = await createFakeHost()
    const { bookId } = await bookWithIndex([[['nothing to see']]])
    expect(await group().searchBook({ bookId, query: 'lamp' })).toMatchObject({ state: 'ok', totalMatches: 0, matches: [] })
  })

  it('searches the parts already done while the book is building', async () => {
    host = await createFakeHost()
    const { bookId } = await bookWithIndex([[['one lamp']]], { status: 'building', partsTotal: 4 })
    const result = await group().searchBook({ bookId, query: 'lamp' })
    expect(result).toMatchObject({ state: 'ok', totalMatches: 1, index: { state: 'building', partsDone: 1, partsTotal: 4 } })
  })

  it('says paused while the indexer waits for memory', async () => {
    host = await createFakeHost()
    const { bookId } = await bookWithIndex([[['one lamp']]], { status: 'building', partsTotal: 3 })
    const result = await group('memoryLow').searchBook({ bookId, query: 'lamp' })
    expect(result).toMatchObject({ state: 'ok', totalMatches: 1, index: { state: 'paused', partsDone: 1, partsTotal: 3 } })
  })

  it('reports skipped parts as not searched, by unit', async () => {
    host = await createFakeHost()
    const { bookId, store } = await bookWithIndex([[['one lamp']]], { status: 'building', partsTotal: 3 })
    await store.skipPart(bookId, { part: 1, chapterIndex: 1, unit: 'section', reason: 'too_large' })
    await store.markReady(bookId)
    const result = await group().searchBook({ bookId, query: 'lamp' })
    expect(result).toMatchObject({ state: 'ok', notSearched: { count: 1, unit: 'section' } })
    await store.skipPart(bookId, { part: 2, chapterIndex: 2, unit: 'page', reason: 'failed_twice' })
    expect(await group().searchBook({ bookId, query: 'lamp' })).toMatchObject({ notSearched: { count: 2, unit: 'page' } })
  })

  it('answers a long scan in windows that continue from scan.next, with exact totals at the end', async () => {
    host = await createFakeHost()
    const many = Array.from({ length: SCAN_WINDOW_CHUNKS + 50 }, (_, i) => (i % 2 === 0 ? 'ox here' : 'nothing'))
    const { bookId } = await bookWithIndex([[many]])
    const first = await group().searchBook({ bookId, query: 'ox' })
    if (first.state !== 'ok') throw new Error(first.state)
    expect(first.scan?.next).toBe(SCAN_WINDOW_CHUNKS)
    expect(first.totalMatches).toBe(SCAN_WINDOW_CHUNKS / 2)
    const second = await group().searchBook({ bookId, query: 'ox', scanFrom: first.scan!.next! })
    if (second.state !== 'ok') throw new Error(second.state)
    expect(second.scan).toEqual({ next: null })
    expect(first.totalMatches + second.totalMatches).toBe((SCAN_WINDOW_CHUNKS + 50) / 2)
  })

  it('returns an error for an unknown book', async () => {
    host = await createFakeHost()
    expect(await host.api.search.searchBook({ bookId: 'nope', query: 'lamp' })).toMatchObject({ state: 'error' })
  })
})

describe('wordCount.getStats (spec 020-5, T046)', () => {
  const loc = (chapterIndex: number) => JSON.stringify({ kind: 'text-offset', chapterIndex, offset: 0 })
  const chunk = (chapterIndex: number, content: string, langs: Record<string, number>) => ({
    content,
    locationStart: loc(chapterIndex),
    locationEnd: loc(chapterIndex),
    wordCount: Object.values(langs).reduce((n, v) => n + v, 0),
    wordLangs: langs,
  })

  async function indexed(status: 'building' | 'ready' = 'ready') {
    const bookId = await importText('Mixed.txt', 'placeholder')
    const store = new MobileBookIndexStore(host.ctx.db)
    await store.prepare(bookId)
    await store.beginPart(bookId, 0)
    await store.commitPart(
      bookId,
      0,
      [chunk(0, 'one two three', { en: 3 }), chunk(1, 'bốn năm four', { vi: 2, en: 1 }), chunk(2, 'sáu bảy', { vi: 2 })],
      ['one two three', 'bốn năm four', 'sáu bảy'],
    )
    await store.setPartsTotal(bookId, 2)
    if (status === 'ready') await store.markReady(bookId)
    return { bookId, store }
  }
  const group = () => createWordCountGroup(host.ctx, { ensure: async () => ({ state: 'indexing' }) })

  it('counts the book, words per language and the chapter range', async () => {
    host = await createFakeHost()
    const { bookId } = await indexed()
    const result = await group().getStats(bookId, { kind: 'chapter', from: 1, to: 2, label: 'Two' })
    expect(result).toMatchObject({ state: 'ok', words: 8, notCounted: { count: 0 } })
    if (result.state !== 'ok') return
    expect(Object.fromEntries(result.byLanguage.map((e) => [e.lang, e.words]))).toEqual({ en: 4, vi: 4 })
    expect(result.chapter).toMatchObject({ label: 'Two', words: 5 })
    expect(Object.fromEntries(result.chapter!.byLanguage.map((e) => [e.lang, e.words]))).toEqual({ en: 1, vi: 4 })
    expect(result.charactersWithSpaces).toBeGreaterThan(result.charactersNoSpaces)
  })

  it('answers indexing with progress while the book is being indexed, and reports parts not counted', async () => {
    host = await createFakeHost()
    const { bookId, store } = await indexed('building')
    expect(await group().getStats(bookId)).toEqual({ state: 'indexing', partsDone: 1, partsTotal: 2 })
    await store.skipPart(bookId, { part: 1, chapterIndex: 3, unit: 'page', reason: 'too_large' })
    await store.markReady(bookId)
    expect(await group().getStats(bookId)).toMatchObject({ state: 'ok', notCounted: { count: 1, unit: 'page' } })
  })

  it('ignores a bad range and refuses an unknown book', async () => {
    host = await createFakeHost()
    const { bookId } = await indexed()
    const result = await group().getStats(bookId, { kind: 'chapter', from: 3, to: 1, label: 'x' })
    expect(result.state === 'ok' && result.chapter).toBe(undefined)
    expect(await host.api.wordCount.getStats('nope')).toMatchObject({ state: 'error' })
  })
})
