import type { Database } from 'better-sqlite3'
import { createHash } from 'node:crypto'
import {
  WORD_RULE_VERSION,
  bookIndexCodec,
  bookIndexStatements as q,
  foldForSearch,
  type BookIndexState,
  type BookIndexStateRow,
  type BookIndexStatus,
  type SkippedPart,
  type Statement,
  type TextChunk,
} from '@core'

/**
 * The computer's book text index writes (spec 020-5, data-model.md): the SQL is core `bookIndexStatements`, shared
 * with the phone (`platforms/native/stores/book-index-store.ts`), run on better-sqlite3.
 */

/** Deterministic id: the same book text always yields the same row ids. `chunkIndex` is the book-wide index. */
export function chunkId(bookId: string, chunkIndex: number, content: string): string {
  return createHash('sha1').update(bookId).update('\n').update(String(chunkIndex)).update('\n').update(content).digest('hex')
}

function get<Row>(db: Database, statement: Statement): Row | undefined {
  return db.prepare(statement.sql).get(...statement.params) as Row | undefined
}

function run(db: Database, statement: Statement): void {
  db.prepare(statement.sql).run(...statement.params)
}

const now = () => new Date().toISOString()

export function readBookIndexState(db: Database, bookId: string): BookIndexState | null {
  const row = get<BookIndexStateRow>(db, q.selectBookIndexState(bookId))
  return row ? bookIndexCodec.decodeBookIndexState(row) : null
}

/**
 * The book's index is complete under the current word rule: `ready` (or `no_text`: nothing to index) with
 * `rule_version` = `WORD_RULE_VERSION`. A book still `building`, or built under another rule, is not.
 */
export function hasBookChunks(db: Database, bookId: string): boolean {
  const state = readBookIndexState(db, bookId)
  return state !== null && state.ruleVersion === WORD_RULE_VERSION && (state.status === 'ready' || state.status === 'no_text')
}

/** Chunks deleted (their FTS rows follow by trigger) and the state back to `building` from part 0, in one transaction. */
export function resetBookIndexRows(db: Database, bookId: string): void {
  db.transaction(() => {
    run(db, q.deleteBookChunks(bookId))
    run(db, q.resetBookIndexState(bookId, WORD_RULE_VERSION, now()))
  }).immediate()
}

/** The state to index from: created when absent, reset when built under another rule version. */
export function prepareBookIndex(db: Database, bookId: string): BookIndexState {
  const state = readBookIndexState(db, bookId)
  if (state && state.ruleVersion === WORD_RULE_VERSION) return state
  resetBookIndexRows(db, bookId)
  return readBookIndexState(db, bookId)!
}

export function setBookIndexPartsTotal(db: Database, bookId: string, partsTotal: number): void {
  run(db, q.setBookIndexPartsTotal(bookId, partsTotal, now()))
}

/** Raise the attempt counter of `part` in its own write, BEFORE the part runs (R9), and return it. */
export function beginBookIndexPart(db: Database, bookId: string, part: number): number {
  run(db, q.beginBookIndexPart(bookId, part, now()))
  return readBookIndexState(db, bookId)?.attempts ?? 0
}

export function skipBookIndexPart(db: Database, bookId: string, skipped: SkippedPart): void {
  run(db, q.skipBookIndexPart(bookId, skipped, now()))
}

export function setBookIndexStatus(db: Database, bookId: string, status: BookIndexStatus): void {
  run(db, q.setBookIndexStatus(bookId, status, now()))
}

function hasFtsTable(db: Database): boolean {
  return get(db, q.selectAppMeta(q.BOOK_INDEX_FTS_META_KEY)) !== undefined
}

/**
 * Write one part in ONE transaction (IMMEDIATE: the write lock is taken up front): its chunks after the ones already
 * written (book-wide `chunk_index`, continuous `word_start`), their FTS rows (`foldForSearch`, the text the matcher
 * folds the query with), `next_part = part + 1` and the cleared counter. Returns the number of chunks written.
 */
export function commitBookIndexPart(db: Database, bookId: string, part: number, chunks: readonly TextChunk[]): number {
  // Folded before the lock is taken.
  const folded = chunks.map((chunk) => foldForSearch(chunk.content).folded)
  const fts = hasFtsTable(db)
  const write = db.transaction((): number => {
    const tail = get<{ next_chunk_index: number; words: number }>(db, q.selectBookChunkTail(bookId))
    let chunkIndex = Number(tail?.next_chunk_index ?? 0)
    let wordStart = Number(tail?.words ?? 0)
    const at = now()
    chunks.forEach((chunk, i) => {
      run(
        db,
        q.insertBookChunk(
          bookId,
          {
            id: chunkId(bookId, chunkIndex, chunk.content),
            chunkIndex,
            partIndex: part,
            content: chunk.content,
            locationStart: chunk.locationStart,
            locationEnd: chunk.locationEnd,
            wordStart,
            wordCount: chunk.wordCount,
            wordLangs: chunk.wordLangs,
          },
          at,
        ),
      )
      if (fts) run(db, q.insertBookChunkFts(bookId, chunkIndex, folded[i]!))
      chunkIndex += 1
      wordStart += chunk.wordCount
    })
    run(db, q.finishBookIndexPart(bookId, part, at))
    return chunks.length
  })
  return write.immediate()
}

export function countBookChunks(db: Database, bookId: string): number {
  return Number(get<{ chunk_count: number }>(db, q.selectBookChunkStats(bookId))?.chunk_count ?? 0)
}
