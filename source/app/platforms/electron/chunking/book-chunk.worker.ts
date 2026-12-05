/**
 * Worker-thread entry: extract → plan parts → chunk → write one book, part by part. Built as its own bundle entry
 * (see vite.config.ts) and started by book-chunk-service.ts. Must not import `electron`.
 *
 * Spec 020-5 (research R9): the text is cut into parts (core `planParts`); each part is counted by THE word rule
 * (the Vietnamese / Thai lists are loaded when a run of that language appears) and written in ONE better-sqlite3
 * transaction — its chunks, their FTS rows and `book_index_state.next_part`. The attempt counter is raised before a
 * part runs, so a part the app died in twice is skipped and listed, never retried forever. A run resumes at
 * `next_part`. Text extraction and chunking hold no database lock.
 */
import Database from 'better-sqlite3'
import { parentPort, workerData } from 'node:worker_threads'
import {
  beginBookIndexPart,
  commitBookIndexPart,
  countBookChunks,
  prepareBookIndex,
  setBookIndexPartsTotal,
  setBookIndexStatus,
  skipBookIndexPart,
} from './book-chunk-writer'
import type { BookChunkControlMessage, BookChunkJob, BookChunkWorkerMessage } from './book-chunk-job'
import {
  BOOK_INDEX_MAX_ATTEMPTS,
  chunkParagraphs,
  dictionariesNeeded,
  loadWordDictionaries,
  planParts,
  type TextParagraph,
  type WordContext,
  type WordDictionaries,
  type WordDictionaryLanguage,
} from '@core'
import { extractBookParagraphs, type BookTextMeta } from './extract-book-text'

// Spec 017 (US3, FR-018): while a book is opening (told by Main) extraction pauses between paragraphs — each pause at
// most 10 s, like Main's own gate, so a lost "drawn" never blocks the index.
const OPENING_MAX_MS = 10_000
const PARAGRAPHS_PER_CHECK = 64
let opening = false
let resumeWaiters: (() => void)[] = []

parentPort?.on('message', (message: BookChunkControlMessage) => {
  if (message?.type !== 'opening') return
  opening = message.opening
  if (!opening) {
    for (const resolve of resumeWaiters) resolve()
    resumeWaiters = []
  }
})

function whenNotOpening(): Promise<void> | undefined {
  if (!opening) return undefined
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t)
      resolve()
    }
    const t = setTimeout(done, OPENING_MAX_MS)
    resumeWaiters.push(done)
  })
}

function post(message: BookChunkWorkerMessage): void {
  parentPort?.postMessage(message)
}

/** The word lists a part needs and that are not loaded yet. */
function missingDictionaries(paragraphs: readonly TextParagraph[], bookLang: string | undefined, dicts: WordDictionaries): WordDictionaryLanguage[] {
  const needed = new Set<WordDictionaryLanguage>()
  for (const paragraph of paragraphs) {
    const context: WordContext = {}
    if (paragraph.langs) context.declaredLangs = paragraph.langs
    if (bookLang) context.bookLang = bookLang
    for (const lang of dictionariesNeeded(paragraph.text, context)) if (!dicts[lang]) needed.add(lang)
  }
  return [...needed]
}

async function run(job: BookChunkJob): Promise<number> {
  const meta: BookTextMeta = {}
  const paragraphs: TextParagraph[] = []
  for await (const paragraph of extractBookParagraphs(job.filePath, job.format, meta)) {
    paragraphs.push(paragraph)
    if (paragraphs.length % PARAGRAPHS_PER_CHECK === 0) await whenNotOpening()
  }
  await whenNotOpening()

  const parts = planParts(paragraphs)
  paragraphs.length = 0
  const db = new Database(job.dbPath, { timeout: 10_000 })
  try {
    db.pragma('foreign_keys = ON')
    const { bookId } = job
    const state = prepareBookIndex(db, bookId)
    setBookIndexPartsTotal(db, bookId, parts.length)
    const dicts: WordDictionaries = {}
    for (const part of parts) {
      if (part.partIndex < state.nextPart) continue
      await whenNotOpening()
      const attempts = beginBookIndexPart(db, bookId, part.partIndex)
      if (attempts >= BOOK_INDEX_MAX_ATTEMPTS) {
        skipBookIndexPart(db, bookId, {
          part: part.partIndex,
          chapterIndex: part.chapterIndex,
          unit: job.format === 'pdf' ? 'page' : 'section',
          reason: 'failed_twice',
        })
      } else {
        const missing = missingDictionaries(part.paragraphs, meta.bookLang, dicts)
        if (missing.length > 0) await loadWordDictionaries(missing, dicts)
        const options = meta.bookLang ? { bookLang: meta.bookLang, dicts } : { dicts }
        commitBookIndexPart(db, bookId, part.partIndex, [...chunkParagraphs(part.paragraphs, options)])
      }
      post({ type: 'progress', partsDone: part.partIndex + 1, partsTotal: parts.length })
    }
    const chunkCount = countBookChunks(db, bookId)
    setBookIndexStatus(db, bookId, chunkCount > 0 ? 'ready' : 'no_text')
    return chunkCount
  } finally {
    db.close()
  }
}

run(workerData as BookChunkJob).then(
  (chunkCount) => post({ type: 'done', chunkCount }),
  (err: unknown) =>
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) }),
).finally(() => parentPort?.removeAllListeners('message'))
