/**
 * SQL side of in-book search (spec 020-5, T031): the rows core `collectBookSearchHits` reads — FTS5 `trigram`
 * candidates (`bookSearchStatements.selectFtsCandidates`, `bm25` kept for relevance) or the chunks in reading order
 * (the ordered scan, for queries under 3 folded characters) — on a better-sqlite3 connection. No `electron` import, so
 * it runs against any connection (a worker thread, a spike).
 *
 * Why the counting is not done in SQL: FTS5 answers "which chunks can contain the phrase" (fast, indexed, folded, a
 * superset); the shared matcher answers "exactly where" with the user's Match case / Match diacritics / Whole words over
 * just those chunks, on the ORIGINAL text, the same way on both hosts.
 */
import type { Database } from 'better-sqlite3'
import {
  WORD_RULE_VERSION,
  bookIndexCodec,
  bookIndexStatements as q,
  chapterIndexOfLocation,
  type BookChunkRow,
  type BookIndexState,
  type BookIndexStateRow,
  type BookSearchRow,
  type BookSearchRowSource,
  type Statement,
} from '@core'

export interface BookChunkStats {
  chunkCount: number
  totalWords: number
}

function all<Row>(db: Database, statement: Statement): Row[] {
  return db.prepare(statement.sql).all(...statement.params) as Row[]
}

function get<Row>(db: Database, statement: Statement): Row | undefined {
  return db.prepare(statement.sql).get(...statement.params) as Row | undefined
}

/** Chunks and words of one book (the words under the rule its chunks were written with). */
export function readBookChunkStats(db: Database, bookId: string): BookChunkStats {
  const row = get<{ chunk_count: number; total_words: number }>(db, q.selectBookChunkStats(bookId))
  return { chunkCount: Number(row?.chunk_count ?? 0), totalWords: Number(row?.total_words ?? 0) }
}

/** The book's index state, or null when it was never indexed. */
export function readBookIndexStateRow(db: Database, bookId: string): BookIndexState | null {
  const row = get<BookIndexStateRow>(db, q.selectBookIndexState(bookId))
  return row ? bookIndexCodec.decodeBookIndexState(row) : null
}

/** Whether the FTS5 `trigram` table exists (`app_meta` flag; always in the app, FTS5 is required). */
export function hasBookIndexFts(db: Database): boolean {
  return get<{ value: string }>(db, q.selectAppMeta(q.BOOK_INDEX_FTS_META_KEY)) !== undefined
}

export function toSearchRow(row: BookChunkRow & { rank?: number }): BookSearchRow {
  const out: BookSearchRow = {
    chunkIndex: Number(row.chunk_index),
    chapterIndex: chapterIndexOfLocation(row.location_start),
    wordStart: Number(row.word_start),
    content: row.content,
    wordLangs: bookIndexCodec.decodeWordLangs(row.word_langs),
  }
  if (typeof row.rank === 'number') out.score = row.rank
  return out
}

/** The rows of one book for core search: every FTS candidate (no limit: totals are exact), and the ordered scan. */
export function bookSearchRowSource(db: Database, bookId: string, fts = hasBookIndexFts(db)): BookSearchRowSource {
  const source: BookSearchRowSource = {
    scan: (from, size) => all<BookChunkRow>(db, q.selectBookChunkPage(bookId, from, size)).map(toSearchRow),
  }
  if (fts) {
    // LIMIT -1 = no limit in SQLite.
    source.candidates = (match) => all<BookChunkRow & { rank: number }>(db, q.selectFtsCandidates(bookId, match, -1)).map(toSearchRow)
  }
  return source
}

/** The book's index is still being written under the current rule (results come from the parts already done). */
/** Words per language (`word_langs`) of the whole book, or of chunks starting in the `chapterIndex` range (spec 020-5). */
export function readWordTotalsByLang(db: Database, bookId: string, range?: { from: number; to: number }): { lang: string; words: number }[] {
  return all<{ lang: string; words: number }>(db, q.selectWordTotalsByLang(bookId, range)).map((r) => ({ lang: r.lang, words: Number(r.words) }))
}

export function isBuilding(state: BookIndexState | null): state is BookIndexState {
  return state !== null && state.ruleVersion === WORD_RULE_VERSION && state.status === 'building'
}
