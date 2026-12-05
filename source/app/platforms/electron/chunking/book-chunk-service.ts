import { BrowserWindow } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { resolveBookFile } from '../files/sandbox'
import { BookIndexChannels } from '../ipc/channels'
import type { BookIndexStatusDto, EnsureBookIndexResult } from '../ipc/api-types'
import { getDatabase } from '../persistence/db'
import { getLibraryStore } from '../persistence/sqlite-library-store'
import { currentTxtIndexSource } from '../txt/txt-storage'
import { hasBookChunks, resetBookIndexRows } from './book-chunk-writer'
import type { BookChunkControlMessage, BookChunkJob, BookChunkWorkerMessage } from './book-chunk-job'
import { isOpening, onReaderOpeningChange } from '../perf/reader-opening-gate'
import { isChunkableFormat } from './extract-book-text'

/** Emitted next to main.js by the extra bundle entry in vite.config.ts. */
const WORKER_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'book-chunk.worker.js',
)

/** Chunking a huge book must not be able to starve the app of memory. */
const WORKER_HEAP_LIMIT_MB = 768

const running = new Map<string, Worker>()
/** Books whose slot is claimed but whose worker isn't started yet (async lookup window). */
const pending = new Set<string>()
/** Books that yielded no text this session (image-only EPUB…) — don't respawn on every open. */
const yieldedNoText = new Set<string>()

function broadcast(status: BookIndexStatusDto): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(BookIndexChannels.status, status)
    }
  }
}

/** Returns false when the worker could not even be created (status `error` already sent). */
function spawnWorker(job: BookChunkJob): boolean {
  const { bookId } = job
  let worker: Worker
  try {
    worker = new Worker(WORKER_PATH, {
      workerData: job,
      resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_LIMIT_MB },
    })
  } catch (err) {
    broadcast({
      bookId,
      state: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    })
    return false
  }

  running.set(bookId, worker)
  // Spec 017 (US3, FR-018): the worker pauses between paragraphs while a book is opening.
  const tellOpening = (opening: boolean) => {
    try {
      worker.postMessage({ type: 'opening', opening } satisfies BookChunkControlMessage)
    } catch {
      // the worker is gone
    }
  }
  tellOpening(isOpening())
  const stopTelling = onReaderOpeningChange(tellOpening)
  let settled = false
  const settle = (status: BookIndexStatusDto): void => {
    if (settled) return
    settled = true
    stopTelling()
    running.delete(bookId)
    broadcast(status)
  }

  worker.on('message', (message: BookChunkWorkerMessage) => {
    if (message.type === 'progress') {
      if (!settled) {
        broadcast({ bookId, state: 'indexing', progress: { partsDone: message.partsDone, partsTotal: message.partsTotal } })
      }
      return
    }
    if (message.type === 'done') {
      if (message.chunkCount === 0) yieldedNoText.add(bookId)
      settle({ bookId, state: 'done', chunkCount: message.chunkCount })
    } else {
      settle({ bookId, state: 'error', errorMessage: message.message })
    }
  })
  worker.on('error', (err) => {
    settle({ bookId, state: 'error', errorMessage: err instanceof Error ? err.message : String(err) })
  })
  worker.on('exit', (code) => {
    // A clean run already settled via 'message'; this covers crashes / OOM / terminate().
    settle({ bookId, state: 'error', errorMessage: `Chunk worker exited with code ${code}` })
  })

  broadcast({ bookId, state: 'indexing' })
  return true
}

/**
 * Make sure a book has rows in `book_chunks`, without ever blocking the caller on the work.
 *
 * - Already indexed under the current word rule (`book_index_state` `ready` / `no_text`) -> `ready`
 *   (one primary-key read, no CPU spent).
 * - Not yet, or only partly (spec 020-5: a run resumes at `next_part`), or under another rule -> a
 *   worker thread is started and `indexing` is returned immediately; progress after each part and
 *   the outcome arrive later as `bookIndex:status` broadcasts (`indexing` + `progress`, `done` / `error`).
 *
 * Safe to call repeatedly / concurrently (e.g. React StrictMode double effects): the slot is
 * claimed synchronously, before the first `await`.
 */
export async function ensureBookChunks(bookId: string): Promise<EnsureBookIndexResult> {
  const id = bookId.trim()
  if (!id) return { state: 'error' }
  if (pending.has(id) || running.has(id)) return { state: 'indexing' }
  if (yieldedNoText.has(id)) return { state: 'ready' }
  if (hasBookChunks(getDatabase(), id)) return { state: 'ready' }

  pending.add(id)
  try {
    const book = await getLibraryStore().findById(id)
    if (!book) return { state: 'error' }
    if (!isChunkableFormat(book.format)) return { state: 'unsupported' }

    // Existing chunks keep serving search / word count when the file is gone (checked above), so
    // a missing or moved book file only blocks *creating* chunks.
    const file = await resolveBookFile(book)
    if (!file.ok) return { state: 'error' }

    // A TXT book the user edited is indexed from the app's edited copy, so search and word count
    // describe the text on screen (docs/implementation_plan/txt_reader.md §5).
    const editedCopy = book.format === 'txt' ? await currentTxtIndexSource(id) : undefined

    const started = spawnWorker({
      bookId: id,
      filePath: editedCopy ?? file.path,
      format: book.format,
      dbPath: getDatabase().name,
    })
    return { state: started ? 'indexing' : 'error' }
  } finally {
    // `running` (set synchronously inside spawnWorker) takes over the claim.
    pending.delete(id)
  }
}

/**
 * Spec 020-5 (FR-006b): a TXT book's text changed, so its chunks describe the old text. Stop a run
 * that may be reading it, delete the book's chunks (the FTS trigger follows), reset
 * `book_index_state` to `building` from part 0, and start chunking again from the new text.
 */
export function resetBookIndex(bookId: string): void {
  const id = bookId.trim()
  if (!id) return
  const worker = running.get(id)
  if (worker) {
    running.delete(id)
    void worker.terminate()
  }
  yieldedNoText.delete(id)
  resetBookIndexRows(getDatabase(), id)
  void ensureBookChunks(id).catch((err) => console.warn('[book-index] restarting the index failed', err))
}

/** Whether any book is being chunked right now (Clear Cache must wait for it). */
export function isBookChunkingActive(): boolean {
  return running.size > 0 || pending.size > 0
}

/**
 * Settings → Storage → Clear Cache: drop every derived chunk / FTS5 row. They are rebuilt from the
 * book file the next time a book is opened (`ensureBookChunks`). Only `book_chunks` is touched —
 * the FTS5 index follows through its delete trigger; books, notes, sessions, collections and
 * metadata are untouched. Returns false (and deletes nothing) while chunking is in progress.
 */
export function clearBookChunkCache(): boolean {
  if (isBookChunkingActive()) return false
  const db = getDatabase()
  // Spec 020-5: the state rows go too, so every book is indexed again (and is not taken as `ready`).
  db.transaction(() => {
    db.prepare('DELETE FROM book_chunks').run()
    db.prepare('DELETE FROM book_index_state').run()
  }).immediate()
  db.prepare("INSERT INTO book_chunks_fts(book_chunks_fts) VALUES ('optimize')").run()
  yieldedNoText.clear()
  return true
}

/** Stop in-flight workers on app quit so they can't outlive the DB / process. */
export function disposeBookChunkWorkers(): void {
  for (const worker of running.values()) {
    void worker.terminate()
  }
  running.clear()
}
