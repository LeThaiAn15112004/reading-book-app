/**
 * `bookIndex` on the phone (spec 020-5, T027; contract §2): `ensure` puts the open book first in the WebView's
 * indexer (`indexing/book-indexer.ts`) and answers like Desktop's `EnsureBookIndexResult`; `onStatus` carries the
 * indexer's status, with `progress` after each part (and `paused: 'memoryLow'`).
 */
import { openRangedZip, type RandomAccessSource } from '@core'
import { MobileBookIndexStore } from '../stores/book-index-store'
import { createBookIndexer, type BookIndexer } from '../indexing/book-indexer'
import { openBookTextSource, type PdfjsLike } from '../indexing/book-text-source'
import { createWorkerPartCounter } from '../indexing/count-part'
import { idOf, type BridgeContext } from './context'
import { bookSource, inflateRaw } from './ranged-book'
import { readTxtEditedCopy } from './txt'

type BookIndexGroup = Window['api']['bookIndex']

/** pdf.js (the WebView's legacy build, aliased in vite.native.config.ts) with its worker, as the cover drawer loads it. */
async function loadPdfjs(): Promise<PdfjsLike> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return pdfjs as unknown as PdfjsLike
}

/** Resolves once no book is opening (016 / 017 gate, ≤ 10 s). Loaded lazily: the store imports the bridge adapters. */
async function waitForOpening(): Promise<void> {
  const { waitUntilOpened } = await import('@app/hooks/reader/readerOpeningStore')
  await waitUntilOpened()
}

export interface BookIndexerOptions {
  /** False: queued books wait for `ensure` / `run()` (the bridge test suite). Default true. */
  autoRun?: boolean
}

type IndexerContext = Pick<BridgeContext, 'client' | 'db' | 'library' | 'overlay' | 'content' | 'writes'>

/** Bytes held in memory as a range source (the edited TXT copy is at most `PHONE_TXT_EDIT_MAX_CHARS` long). */
function memorySource(bytes: Uint8Array): RandomAccessSource {
  return { size: bytes.length, read: async (offset, length) => bytes.subarray(offset, offset + length) }
}

/**
 * The text source the phone indexes a book from. Spec 020-9: a TXT that was edited is indexed from its edited copy —
 * the text the reader shows — when the copy is intact (the same rule as `txt.open`), else from the original.
 */
export async function openMobileBookTextSource(ctx: Pick<IndexerContext, 'client' | 'overlay' | 'content'>, bookId: string, format: string) {
  if (format === 'txt') {
    const copy = await readTxtEditedCopy(ctx, bookId)
    if (copy.text !== null) return openBookTextSource(format, { range: memorySource(new TextEncoder().encode(copy.text)) })
  }
  const source = await bookSource(ctx, bookId)
  return openBookTextSource(format, {
    range: source,
    openArchive: () => openRangedZip(source, inflateRaw),
    loadPdfjs,
  })
}

/**
 * Spec 020-9 (contract §3 step 7): the book's text changed, so its index is stale — dropped (a running job cancelled)
 * and queued again. A failure is logged, never thrown: the commit it follows has succeeded.
 */
export function resetBookIndex(indexer: BookIndexer, bookId: string): void {
  try {
    indexer.remove(bookId)
    indexer.enqueue(bookId, Date.now())
  } catch (error) {
    console.warn('[bridge] resetting the book index failed', error)
  }
}

export function createMobileBookIndexer(
  ctx: IndexerContext,
  options: BookIndexerOptions = {},
): BookIndexer {
  const hasWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
  return createBookIndexer({
    store: new MobileBookIndexStore(ctx.db),
    async findBook(bookId) {
      const book = await ctx.library.findById(bookId)
      return book ? { format: String(book.format), addedAt: book.addedAt } : null
    },
    openSource: (bookId, format) => openMobileBookTextSource(ctx, bookId, format),
    createCounter: createWorkerPartCounter,
    writes: ctx.writes,
    waitForOpening: hasWindow ? waitForOpening : undefined,
    events: hasWindow ? window : undefined,
    autoRun: options.autoRun ?? true,
  })
}

export function createBookIndexGroup(indexer: BookIndexer): BookIndexGroup {
  return {
    async ensure(bookIdRaw) {
      const bookId = idOf(bookIdRaw)
      if (!bookId) return { state: 'error' }
      try {
        return await indexer.ensure(bookId)
      } catch (error) {
        console.warn('[bridge] bookIndex.ensure failed', error)
        return { state: 'error' }
      }
    },
    onStatus(handler) {
      return indexer.onStatus(handler)
    },
  }
}
