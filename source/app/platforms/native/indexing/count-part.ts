/**
 * Counting one part (spec 020-5, T024; research R8): paragraphs in; chunks with their word counts per language and
 * the folded FTS text out — `chunkParagraphs` + `foldForSearch`, the computer's chunk worker's work. The word lists
 * (Vietnamese / Thai) are loaded the first time a part needs them and kept in `dicts` for the book.
 *
 * Runs inside `book-index.worker.ts` in the app, and in-thread in the tests (and where `Worker` is missing).
 */
import {
  chunkParagraphs,
  dictionariesNeeded,
  foldForSearch,
  loadWordDictionaries,
  type TextParagraph,
  type WordContext,
  type WordDictionaries,
  type WordDictionaryLanguage,
} from '@core'
import type { IndexChunkInput } from '../stores/book-index-store'

export interface CountPartRequest {
  paragraphs: TextParagraph[]
  /** The book's language (`bookLang` of the word rule). */
  context: { bookLang?: string }
  partIndex: number
}

export interface CountPartResult {
  chunks: IndexChunkInput[]
  /** `ftsRows[i]` = the folded text of `chunks[i]`. */
  ftsRows: string[]
  words: number
}

/** Counts parts of ONE book; the worker (or an in-thread stand-in) is made per book and disposed after it. */
export interface PartCounter {
  count(request: CountPartRequest): Promise<CountPartResult>
  dispose(): void
}

export async function countPart(request: CountPartRequest, dicts: WordDictionaries): Promise<CountPartResult> {
  const { bookLang } = request.context
  const paragraphs = request.paragraphs.map((p) => ({ ...p, partIndex: request.partIndex }))
  const missing = new Set<WordDictionaryLanguage>()
  for (const paragraph of paragraphs) {
    const context: WordContext = {}
    if (paragraph.langs) context.declaredLangs = paragraph.langs
    if (bookLang) context.bookLang = bookLang
    for (const lang of dictionariesNeeded(paragraph.text, context)) if (!dicts[lang]) missing.add(lang)
  }
  if (missing.size > 0) await loadWordDictionaries(missing, dicts)
  const chunks: IndexChunkInput[] = []
  const ftsRows: string[] = []
  let words = 0
  for (const chunk of chunkParagraphs(paragraphs, bookLang ? { bookLang, dicts } : { dicts })) {
    chunks.push({
      content: chunk.content,
      locationStart: chunk.locationStart,
      locationEnd: chunk.locationEnd,
      wordCount: chunk.wordCount,
      wordLangs: chunk.wordLangs,
    })
    ftsRows.push(foldForSearch(chunk.content).folded)
    words += chunk.wordCount
  }
  return { chunks, ftsRows, words }
}

/** The same work on the calling thread (tests; a WebView without module workers). */
export function createInThreadPartCounter(): PartCounter {
  const dicts: WordDictionaries = {}
  return {
    count: (request) => countPart(request, dicts),
    dispose() {},
  }
}

type WorkerReply = { id: number; ok: true; result: CountPartResult } | { id: number; ok: false; message: string }

/** A new Web Worker for one book. Falls back to in-thread counting when module workers cannot start. */
export function createWorkerPartCounter(): PartCounter {
  let worker: Worker
  try {
    worker = new Worker(new URL('./book-index.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return createInThreadPartCounter()
  }
  let nextId = 1
  const pending = new Map<number, { resolve: (r: CountPartResult) => void; reject: (e: Error) => void }>()
  const failAll = (error: Error) => {
    for (const p of pending.values()) p.reject(error)
    pending.clear()
  }
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const reply = event.data
    const waiting = pending.get(reply.id)
    if (!waiting) return
    pending.delete(reply.id)
    if (reply.ok) waiting.resolve(reply.result)
    else waiting.reject(new Error(reply.message))
  }
  worker.onerror = (event) => failAll(new Error(event.message || 'book index worker failed'))
  return {
    count(request) {
      const id = nextId++
      return new Promise<CountPartResult>((resolve, reject) => {
        pending.set(id, { resolve, reject })
        worker.postMessage({ id, request })
      })
    },
    dispose() {
      worker.terminate()
      failAll(new Error('book index worker stopped'))
    },
  }
}
