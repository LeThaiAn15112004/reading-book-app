/**
 * The phone's book indexer runner (spec 020-5, T025 / T027; contract §4) on the migrated Mobile schema (`node:sqlite`,
 * no FTS5), with a fake text source and the in-thread part counter.
 */
import { Book, DocumentFormat, bookIndexStatements as q, type BookIndexState } from '@core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createWriteQueue } from '../bridge/host-client'
import { createBookIndexer, FOREGROUND_EVENT, MEMORY_LOW_EVENT, type BookIndexer, type BookIndexStatus } from '../indexing/book-indexer'
import type { BookTextPart, BookTextSource } from '../indexing/book-text-source'
import { createInThreadPartCounter, type PartCounter } from '../indexing/count-part'
import { MobileBookIndexStore } from '../stores/book-index-store'
import { MobileLibraryStore, bookFilePath } from '../stores/library-store'
import { migrateWithoutFts } from './migrate-without-fts'
import { createNodeSqliteDriver, type NodeSqliteDriver } from './node-sqlite-driver'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

/** Each book's parts: one paragraph per part ('' = a part without text). */
const books: Record<string, { format: string; addedAt: string; parts: string[] }> = {}

let driver: NodeSqliteDriver
let library: MobileLibraryStore
let store: MobileBookIndexStore
let events: EventTarget
let indexers: BookIndexer[]
/** Parts whose counting waits until released: `${bookId}:${part}`. */
let blocked: Map<string, { gate: Promise<void>; release: () => void; markStarted: () => void }>
/** Every committed part, in order. */
let committed: string[]

function block(bookId: string, part: number) {
  let release!: () => void
  let markStarted!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  const started = new Promise<void>((resolve) => (markStarted = resolve))
  blocked.set(`${bookId}:${part}`, { gate, release, markStarted })
  return { started, release }
}

function fakeSource(bookId: string): BookTextSource {
  const parts = books[bookId]!.parts
  return {
    partsTotal: () => parts.length,
    async *parts(fromPart) {
      for (let i = fromPart; i < parts.length; i++) {
        const text = parts[i]!
        const part: BookTextPart = { part: i, chapterIndex: i, paragraphs: text ? [{ chapterIndex: i, offset: 0, text }] : [] }
        yield part
      }
    },
    async close() {},
  }
}

/** The in-thread counter; a blocked part waits for its release (a "kill" never releases it). */
function counterFor(bookIdOf: () => string): PartCounter {
  const inner = createInThreadPartCounter()
  return {
    async count(request) {
      const key = `${bookIdOf()}:${request.partIndex}`
      const gate = blocked.get(key)
      if (gate) {
        gate.markStarted()
        await gate.gate
        blocked.delete(key)
      }
      return inner.count(request)
    },
    dispose: () => inner.dispose(),
  }
}

function newIndexer(options: { autoRun?: boolean } = {}): BookIndexer {
  let lastOpened = ''
  const indexer = createBookIndexer({
    store: {
      getState: (id) => store.getState(id),
      prepare: (id) => store.prepare(id),
      setPartsTotal: (id, n) => store.setPartsTotal(id, n),
      beginPart: (id, part) => store.beginPart(id, part),
      async commitPart(id, part, chunks, fts) {
        await store.commitPart(id, part, chunks, fts)
        committed.push(`${id.slice(0, 1)}${part}`)
      },
      skipPart: (id, skipped) => store.skipPart(id, skipped),
      setStatus: (id, status) => store.setStatus(id, status),
      stats: (id) => store.stats(id),
      booksToResume: () => store.booksToResume(),
    },
    async findBook(bookId) {
      const book = await library.findById(bookId)
      return book ? { format: books[bookId]?.format ?? String(book.format), addedAt: book.addedAt } : null
    },
    async openSource(bookId, format) {
      lastOpened = bookId
      return format === 'docx' ? null : fakeSource(bookId)
    },
    createCounter: () => counterFor(() => lastOpened),
    writes: createWriteQueue(),
    events,
    autoRun: options.autoRun ?? true,
  })
  indexers.push(indexer)
  return indexer
}

async function addBook(id: string, addedAt: string, parts: string[], format = 'epub') {
  books[id] = { format, addedAt, parts }
  await library.save(
    new Book({ id, title: id, filePath: bookFilePath(id), format: DocumentFormat.Epub, sha256: id.replace(/-/g, '').padEnd(64, '0'), addedAt, updatedAt: addedAt }),
  )
}

const state = (id: string): Promise<BookIndexState | null> => store.getState(id)
const rows = (table: string, id: string) =>
  Number((driver.raw.prepare(`SELECT count(*) AS n FROM ${table} WHERE book_id = ?`).get(id) as { n: number }).n)
const foreground = (active: boolean) => events.dispatchEvent(new CustomEvent(FOREGROUND_EVENT, { detail: { active } }))

beforeEach(async () => {
  driver = createNodeSqliteDriver()
  await migrateWithoutFts(driver)
  library = new MobileLibraryStore(driver)
  store = new MobileBookIndexStore(driver)
  events = new EventTarget()
  indexers = []
  blocked = new Map()
  committed = []
  for (const key of Object.keys(books)) delete books[key]
  await addBook(A, '2026-01-01T00:00:00.000Z', ['alpha one', 'alpha two', 'alpha three'])
  await addBook(B, '2026-02-01T00:00:00.000Z', ['beta one', 'beta two'])
  await addBook(C, '2026-03-01T00:00:00.000Z', ['gamma one', 'gamma two'])
})

afterEach(async () => {
  for (const gate of [...blocked.values()]) gate.release()
  driver.close()
})

describe('book indexer (phone)', () => {
  it('indexes the open book first, then the others newest first; marks each ready', async () => {
    const indexer = newIndexer({ autoRun: false })
    indexer.enqueue(A, Date.parse(books[A]!.addedAt))
    indexer.enqueue(B, Date.parse(books[B]!.addedAt))
    indexer.enqueue(C, Date.parse(books[C]!.addedAt))
    const statuses: BookIndexStatus[] = []
    indexer.onStatus((s) => statuses.push(s))
    expect(await indexer.ensure(A)).toEqual({ state: 'indexing' })
    await indexer.idle()
    expect(committed).toEqual(['10', '11', '12', '30', '31', '20', '21'])
    for (const id of [A, B, C]) expect(await state(id)).toMatchObject({ status: 'ready', nextPart: books[id]!.parts.length })
    expect(statuses.filter((s) => s.state === 'done').map((s) => s.bookId)).toEqual([A, C, B])
    expect(statuses).toContainEqual({ bookId: A, state: 'indexing', progress: { partsDone: 2, partsTotal: 3 } })
    expect(await indexer.ensure(A)).toEqual({ state: 'ready' })
  })

  it('the opened book takes over after the part in progress; the other resumes at its next part', async () => {
    const indexer = newIndexer({ autoRun: false })
    const gate = block(B, 0)
    indexer.enqueue(B, Date.parse(books[B]!.addedAt))
    indexer.run()
    await gate.started
    await indexer.ensure(A)
    gate.release()
    await indexer.idle()
    expect(committed).toEqual(['20', '10', '11', '12', '21'])
  })

  it('pauses after the running part when the app goes to the background, and resumes on active', async () => {
    const indexer = newIndexer()
    const gate = block(A, 1)
    await indexer.ensure(A)
    await gate.started
    foreground(false)
    gate.release()
    await indexer.idle()
    expect(await state(A)).toMatchObject({ status: 'building', nextPart: 2 })
    foreground(true)
    await indexer.idle()
    expect(await state(A)).toMatchObject({ status: 'ready', nextPart: 3 })
  })

  it('memory low pauses after the running part until an active that follows a background, and says so', async () => {
    const indexer = newIndexer()
    const statuses: BookIndexStatus[] = []
    indexer.onStatus((s) => statuses.push(s))
    const gate = block(A, 0)
    await indexer.ensure(A)
    await gate.started
    events.dispatchEvent(new CustomEvent(MEMORY_LOW_EVENT))
    gate.release()
    await indexer.idle()
    expect(await state(A)).toMatchObject({ nextPart: 1 })
    expect(statuses.some((s) => s.paused === 'memoryLow')).toBe(true)

    foreground(true) // no background since the signal: still paused
    await indexer.idle()
    expect(await state(A)).toMatchObject({ nextPart: 1 })

    foreground(false)
    foreground(true)
    await indexer.idle()
    expect(await state(A)).toMatchObject({ status: 'ready', nextPart: 3 })
  })

  it('after a kill during a part, the next launch resumes at next_part; the part started twice is skipped and listed', async () => {
    const first = newIndexer()
    const gate = block(A, 1)
    await first.ensure(A)
    await gate.started // part 1 began (counter raised), then the WebView "dies": the first indexer is abandoned
    expect(await state(A)).toMatchObject({ nextPart: 1, attemptPart: 1, attempts: 1 })

    blocked.clear()
    const second = newIndexer()
    await second.ensure(A)
    await second.idle()
    const after = await state(A)
    expect(after).toMatchObject({ status: 'ready', nextPart: 3 })
    expect(after?.skipped).toEqual([{ part: 1, chapterIndex: 1, unit: 'section', reason: 'failed_twice' }])
    expect(committed).toEqual(['10', '12'])
  })

  it('a part that fails in the app is retried once from next_part, then skipped', async () => {
    let calls = 0
    const indexer = createBookIndexer({
      store,
      findBook: async (id) => ({ format: 'epub', addedAt: books[id]!.addedAt }),
      openSource: async (id) => fakeSource(id),
      createCounter: () => {
        const inner = createInThreadPartCounter()
        return {
          count: async (request) => {
            if (request.partIndex === 1) {
              calls += 1
              throw new Error('boom')
            }
            return inner.count(request)
          },
          dispose: () => inner.dispose(),
        }
      },
      writes: createWriteQueue(),
    })
    indexers.push(indexer)
    await indexer.ensure(A)
    await indexer.idle()
    expect(calls).toBe(1)
    expect(await state(A)).toMatchObject({ status: 'ready', skipped: [{ part: 1, reason: 'failed_twice' }] })
  })

  it('a book removed during a part leaves no row behind', async () => {
    const indexer = newIndexer()
    const gate = block(A, 1)
    await indexer.ensure(A)
    await gate.started
    // What `library.removeBook` does: cancel, then delete the rows.
    indexer.remove(A)
    await library.deleteCascade(A)
    gate.release()
    await indexer.idle()
    expect(rows('book_chunks', A)).toBe(0)
    expect(rows('book_index_state', A)).toBe(0)
  })

  it('at start-up only building books are enqueued; a book with no state waits until it is opened', async () => {
    await store.prepare(B) // building, from part 0
    const indexer = newIndexer()
    await indexer.resumeAtStartup()
    await indexer.idle()
    expect(await state(B)).toMatchObject({ status: 'ready' })
    expect(await state(A)).toBeNull()
    expect(await state(C)).toBeNull()
  })

  it('a book with no text ends no_text; a format without extractor is unsupported', async () => {
    await addBook('44444444-4444-4444-8444-444444444444', '2026-04-01T00:00:00.000Z', ['', ''])
    await addBook('55555555-5555-4555-8555-555555555555', '2026-05-01T00:00:00.000Z', ['x'], 'docx')
    const indexer = newIndexer()
    await indexer.ensure('44444444-4444-4444-8444-444444444444')
    await indexer.idle()
    expect(await state('44444444-4444-4444-8444-444444444444')).toMatchObject({ status: 'no_text', nextPart: 2 })
    expect(await indexer.ensure('55555555-5555-4555-8555-555555555555')).toEqual({ state: 'unsupported' })
    expect(rows('book_chunks', '44444444-4444-4444-8444-444444444444')).toBe(0)
  })

  it('statements stay shared: the chunks of a part carry its part index and continuous word starts', async () => {
    const indexer = newIndexer()
    await indexer.ensure(A)
    await indexer.idle()
    const chunks = driver.raw
      .prepare('SELECT chunk_index, part_index, word_start, word_count FROM book_chunks WHERE book_id = ? ORDER BY chunk_index')
      .all(A) as { chunk_index: number; part_index: number; word_start: number; word_count: number }[]
    expect(chunks.map((c) => c.part_index)).toEqual([0, 1, 2])
    expect(chunks.map((c) => c.word_start)).toEqual([0, 2, 4])
    expect((await store.stats(A)).totalWords).toBe(6)
    expect(q.BOOK_INDEX_FTS_META_KEY).toBe('book_index.fts')
  })
})
