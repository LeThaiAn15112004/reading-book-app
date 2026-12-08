/**
 * The phone's book indexer (spec 020-5, T025; research R8 – R11, contract §4): the runner around core's pure
 * `book-index-queue`. One book at a time, one part at a time:
 *
 *   next book → wait while a book opens (≤ 10 s) → `beginPart` (its own write) → extract (`book-text-source`) →
 *   count (`PartCounter`, a Web Worker per book) → `commitPart` (ONE host transaction) → `bookIndex` status.
 *
 * - The book open in the reader (`ensure`) goes first, after the part in progress of another book; that book resumes
 *   later at its `next_part`. Then the book already begun, then the others by `importedAt`, newest first.
 * - `readmate:foreground` `{ active: false }` pauses after the running part, `{ active: true }` resumes.
 *   `readmate:memory-low` pauses after the running part until the next `active` that follows a background (or the
 *   next launch), and says so in the status (`paused: 'memoryLow'`, R11).
 * - A part started twice without being done (the WebView died in it) is skipped (`failed_twice`); a PDF page over
 *   2 000 000 characters at once (`too_large`). Both land in `skipped_json`.
 * - Every write goes through the bridge's write queue. A removed book is cancelled first (`remove`, called before the
 *   rows are deleted): nothing is written for it afterwards.
 * - The worker is created per book and terminated when the book ends, another book takes over, or indexing pauses.
 */
import {
  WORD_RULE_VERSION,
  bookIndexQueueReducer,
  createBookIndexQueue,
  nextBookToIndex,
  type BookIndexQueueAction,
  type BookIndexState,
  type SkippedPart,
} from '@core'
import type { WriteQueue } from '../bridge/host-client'
import type { MobileBookIndexStore } from '../stores/book-index-store'
import { skippedUnitOf } from '../stores/book-index-store'
import { INDEXABLE_FORMATS, type BookTextPart, type BookTextSource } from './book-text-source'
import type { PartCounter } from './count-part'

type Api = Window['api']
export type BookIndexStatus = Parameters<Parameters<Api['bookIndex']['onStatus']>[0]>[0]
export type EnsureBookIndexAnswer = Awaited<ReturnType<Api['bookIndex']['ensure']>>

/** DOM events the runner listens to (dispatched by `bridge/app.ts`). */
export const FOREGROUND_EVENT = 'readmate:foreground'
export const MEMORY_LOW_EVENT = 'readmate:memory-low'

export type BookIndexerStore = Pick<
  MobileBookIndexStore,
  'getState' | 'prepare' | 'setPartsTotal' | 'beginPart' | 'commitPart' | 'skipPart' | 'setStatus' | 'stats' | 'booksToResume'
>

export interface BookIndexerDeps {
  store: BookIndexerStore
  /** The book's format and import time; null when the book is gone. */
  findBook(bookId: string): Promise<{ format: string; addedAt: string } | null>
  /** The book's text; null when its format has no extractor. */
  openSource(bookId: string, format: string): Promise<BookTextSource | null>
  /** A new counter for one book (a Web Worker in the app). */
  createCounter(): PartCounter
  writes: WriteQueue
  /** Resolves when no book is opening (the 016 / 017 gate), or after at most 10 s. */
  waitForOpening?(): Promise<void>
  /** Where `readmate:foreground` / `readmate:memory-low` arrive (the window in the app). */
  events?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  /** False: `enqueue` only queues; work starts on `ensure` or `run()` (tests that do not index). Default true. */
  autoRun?: boolean
}

export interface BookIndexer {
  /** The reader opened this book: index it first (or answer `ready`). */
  ensure(bookId: string): Promise<EnsureBookIndexAnswer>
  /** An import finished. */
  enqueue(bookId: string, importedAt: number): void
  /** The book is about to be removed: cancel its job; nothing is written for it afterwards. */
  remove(bookId: string): void
  onStatus(handler: (status: BookIndexStatus) => void): () => void
  /** Spec 020-5 (R11): why indexing is stopped now (`memoryLow`), or null. Search says so instead of waiting. */
  pausedReason(): 'memoryLow' | null
  /** Start-up: enqueue only the books still `building` or built under an old rule (FR-006a). */
  resumeAtStartup(): Promise<void>
  /** Start working on what is queued (when `autoRun` is false). */
  run(): void
  /** Resolves when no part is running and nothing can start now (tests). */
  idle(): Promise<void>
  dispose(): Promise<void>
}

interface Job {
  bookId: string
  format: string
  source: BookTextSource
  counter: PartCounter
  parts: AsyncGenerator<BookTextPart>
  storedTotal: number | null
}

const isComplete = (state: BookIndexState | null): boolean =>
  state !== null && state.ruleVersion === WORD_RULE_VERSION && (state.status === 'ready' || state.status === 'no_text')

const importedAtOf = (addedAt: string): number => {
  const ms = Date.parse(addedAt)
  return Number.isFinite(ms) ? ms : 0
}

export function createBookIndexer(deps: BookIndexerDeps): BookIndexer {
  const { store } = deps
  let queue = createBookIndexQueue()
  let job: Job | null = null
  let pumping: Promise<void> | null = null
  let autoRun = deps.autoRun ?? true
  let disposed = false
  /** Books being removed: their writes are dropped even when already queued. */
  const removed = new Set<string>()
  /** `memoryLow` lifts on the next `active` that FOLLOWS a background. */
  let backgroundSinceMemoryLow = false
  const listeners = new Set<(status: BookIndexStatus) => void>()
  const progress = new Map<string, { partsDone: number; partsTotal: number | null }>()

  const dispatch = (action: BookIndexQueueAction) => {
    queue = bookIndexQueueReducer(queue, action)
  }
  const emit = (status: BookIndexStatus) => {
    for (const listener of listeners) {
      try {
        listener(status)
      } catch (error) {
        console.warn('[bookIndex] status listener failed', error)
      }
    }
  }
  const write = <T>(task: () => Promise<T>) => deps.writes.run(task)
  const emitProgress = (bookId: string) => {
    const p = progress.get(bookId)
    const status: BookIndexStatus = { bookId, state: 'indexing' }
    if (p) status.progress = p
    if (queue.paused.includes('memoryLow')) status.paused = 'memoryLow'
    emit(status)
  }

  async function closeJob(): Promise<void> {
    const current = job
    job = null
    if (!current) return
    current.counter.dispose()
    try {
      await current.parts.return(undefined)
    } catch {
      // nothing to finish
    }
    try {
      await current.source.close()
    } catch {
      // best effort
    }
  }

  /** The book leaves the queue (done, gone, unsupported or failed). */
  function drop(bookId: string) {
    dispatch({ type: 'remove', bookId })
    if (queue.cancel === bookId) dispatch({ type: 'cancelled', bookId })
    progress.delete(bookId)
  }

  async function openJob(bookId: string): Promise<Job | null> {
    const book = await deps.findBook(bookId)
    if (!book || removed.has(bookId)) {
      drop(bookId)
      return null
    }
    if (!INDEXABLE_FORMATS.has(book.format)) {
      await write(async () => {
        if (removed.has(bookId)) return
        await store.prepare(bookId)
        await store.setStatus(bookId, 'unsupported')
      })
      drop(bookId)
      return null
    }
    const state = await write(() => store.prepare(bookId))
    if (isComplete(state)) {
      drop(bookId)
      return null
    }
    let source: BookTextSource | null
    try {
      source = await deps.openSource(bookId, book.format)
    } catch (error) {
      console.warn('[bookIndex] the book could not be read; it is tried again at the next launch', error)
      emit({ bookId, state: 'error', errorMessage: error instanceof Error ? error.message : String(error) })
      drop(bookId)
      return null
    }
    if (!source) {
      await write(async () => {
        if (!removed.has(bookId)) await store.setStatus(bookId, 'unsupported')
      })
      drop(bookId)
      return null
    }
    const opened: Job = {
      bookId,
      format: book.format,
      source,
      counter: deps.createCounter(),
      parts: source.parts(state.nextPart, {
        begin: (part) => write(() => store.beginPart(bookId, part)),
      }),
      storedTotal: state.partsTotal,
    }
    progress.set(bookId, { partsDone: state.nextPart, partsTotal: source.partsTotal() })
    emitProgress(bookId)
    return opened
  }

  async function finishBook(current: Job): Promise<void> {
    const { bookId } = current
    const total = current.source.partsTotal()
    let chunkCount = 0
    await write(async () => {
      if (removed.has(bookId)) return
      if (total !== null && total !== current.storedTotal) await store.setPartsTotal(bookId, total)
      chunkCount = (await store.stats(bookId)).chunkCount
      await store.setStatus(bookId, chunkCount > 0 ? 'ready' : 'no_text')
    })
    await closeJob()
    drop(bookId)
    if (!removed.has(bookId)) emit({ bookId, state: 'done', chunkCount })
  }

  /** One part of `bookId`. */
  async function step(bookId: string): Promise<void> {
    if (job && job.bookId !== bookId) await closeJob()
    if (!job) job = await openJob(bookId)
    const current = job
    if (!current) return

    let next: IteratorResult<BookTextPart>
    try {
      next = await current.parts.next()
    } catch (error) {
      // Extraction failed without the WebView dying: stop this book (the next launch tries again from `next_part`).
      console.warn('[bookIndex] reading the book failed', error)
      await closeJob()
      drop(bookId)
      emit({ bookId, state: 'error', errorMessage: error instanceof Error ? error.message : String(error) })
      return
    }
    if (next.done) {
      await finishBook(current)
      return
    }
    const part = next.value
    if (removed.has(bookId)) {
      await closeJob()
      drop(bookId)
      return
    }
    const attempts = part.attempts ?? (await write(() => store.beginPart(bookId, part.part)))
    dispatch({ type: 'partStarted', bookId, part: part.part, attempts })
    try {
      if (queue.running?.decision === 'skip' || part.tooLarge) {
        const skipped: SkippedPart = {
          part: part.part,
          chapterIndex: part.chapterIndex,
          unit: skippedUnitOf(current.format),
          reason: part.tooLarge ? 'too_large' : 'failed_twice',
        }
        await write(async () => {
          if (!removed.has(bookId)) await store.skipPart(bookId, skipped)
        })
      } else {
        const counted =
          part.paragraphs.length > 0
            ? await current.counter.count({
                paragraphs: part.paragraphs,
                context: current.source.bookLang ? { bookLang: current.source.bookLang } : {},
                partIndex: part.part,
              })
            : { chunks: [], ftsRows: [], words: 0 }
        await write(async () => {
          if (!removed.has(bookId)) await store.commitPart(bookId, part.part, counted.chunks, counted.ftsRows)
        })
      }
    } catch (error) {
      // The part is retried once from `next_part` (its counter is already raised), then skipped.
      console.warn('[bookIndex] a part failed', error)
      dispatch({ type: 'partFailed', bookId, part: part.part })
      await closeJob()
      return
    }
    if (queue.cancel === bookId || removed.has(bookId)) {
      dispatch({ type: 'cancelled', bookId })
      await closeJob()
      drop(bookId)
      return
    }
    dispatch({ type: 'partDone', bookId, part: part.part, bookDone: false })
    const total = current.source.partsTotal()
    if (total !== null && total !== current.storedTotal) {
      await write(async () => {
        if (!removed.has(bookId)) await store.setPartsTotal(bookId, total)
      })
      current.storedTotal = total
    }
    progress.set(bookId, { partsDone: part.part + 1, partsTotal: total })
    emitProgress(bookId)
  }

  async function pump(): Promise<void> {
    while (!disposed) {
      if (!nextBookToIndex(queue)) break
      await deps.waitForOpening?.()
      const bookId = nextBookToIndex(queue)
      if (!bookId) break
      try {
        await step(bookId)
      } catch (error) {
        // A store write failed outside a part (prepare, status): leave the book for the next launch.
        console.warn('[bookIndex] indexing stopped for a book', error)
        await closeJob()
        drop(bookId)
      }
    }
    // Paused, empty or disposed: the worker and the book's reader are released.
    await closeJob()
  }

  function kick() {
    if (disposed || pumping || !autoRun) return
    pumping = pump().finally(() => {
      pumping = null
      if (nextBookToIndex(queue)) kick()
    })
  }

  const onForeground = (event: Event) => {
    const active = (event as CustomEvent<{ active?: boolean }>).detail?.active
    if (active === false) {
      dispatch({ type: 'pause', reason: 'background' })
      if (queue.paused.includes('memoryLow')) backgroundSinceMemoryLow = true
    } else if (active === true) {
      dispatch({ type: 'resume', reason: 'background' })
      if (backgroundSinceMemoryLow) {
        backgroundSinceMemoryLow = false
        dispatch({ type: 'resume', reason: 'memoryLow' })
      }
      kick()
    }
  }
  const onMemoryLow = () => {
    dispatch({ type: 'pause', reason: 'memoryLow' })
    backgroundSinceMemoryLow = false
    const bookId = job?.bookId ?? queue.current
    if (bookId) emitProgress(bookId)
  }
  deps.events?.addEventListener(FOREGROUND_EVENT, onForeground)
  deps.events?.addEventListener(MEMORY_LOW_EVENT, onMemoryLow)

  return {
    pausedReason() {
      return queue.paused.includes('memoryLow') ? 'memoryLow' : null
    },
    async ensure(bookId) {
      const book = await deps.findBook(bookId)
      if (!book) return { state: 'error' }
      if (!INDEXABLE_FORMATS.has(book.format)) return { state: 'unsupported' }
      const state = await store.getState(bookId)
      if (isComplete(state)) return { state: 'ready' }
      if (state?.ruleVersion === WORD_RULE_VERSION && state.status === 'unsupported') return { state: 'unsupported' }
      removed.delete(bookId)
      dispatch({ type: 'openBook', bookId, importedAt: importedAtOf(book.addedAt) })
      autoRun = true
      kick()
      return { state: 'indexing' }
    },
    enqueue(bookId, importedAt) {
      removed.delete(bookId)
      dispatch({ type: 'enqueue', bookId, importedAt })
      kick()
    },
    remove(bookId) {
      removed.add(bookId)
      const running = queue.running?.bookId === bookId
      drop(bookId)
      // Between parts (or paused) the open job is released now; a running part sees `removed` and stops.
      if (!running && job?.bookId === bookId && !pumping) void closeJob()
    },
    onStatus(handler) {
      listeners.add(handler)
      return () => listeners.delete(handler)
    },
    async resumeAtStartup() {
      for (const row of await store.booksToResume()) {
        dispatch({ type: 'enqueue', bookId: row.bookId, importedAt: importedAtOf(row.addedAt) })
      }
      kick()
    },
    run() {
      autoRun = true
      kick()
    },
    async idle() {
      while (pumping) await pumping
    },
    async dispose() {
      disposed = true
      deps.events?.removeEventListener(FOREGROUND_EVENT, onForeground)
      deps.events?.removeEventListener(MEMORY_LOW_EVENT, onMemoryLow)
      while (pumping) await pumping
      await closeJob()
    },
  }
}
