/**
 * SQL of the book text index (spec 020-5, data-model.md; Desktop migration 031, Mobile migration 002) as `Statement`
 * builders, shared by both hosts. No driver, no I/O.
 *
 * FTS rows are written by the part's transaction, never by a trigger (triggers cannot run NFKC): the rowid of a
 * `book_chunks_fts` row is the chunk's `seq`, found by `(book_id, chunk_index)` so a batch needs no returned ids.
 */
import type { SqlValue, Statement } from '../driver.js'
import type { BookChunkValues, BookIndexStatus, SkippedPart } from './codec.js'

const s = (sql: string, ...params: SqlValue[]): Statement => ({ sql, params })

/** `app_meta` key whose presence means the FTS5 `trigram` table exists. */
export const BOOK_INDEX_FTS_META_KEY = 'book_index.fts'

// ---------------------------------------------------------------------------------------------------------------
// book_index_state
// ---------------------------------------------------------------------------------------------------------------

export const selectBookIndexState = (bookId: string) =>
  s(
    `SELECT book_id, rule_version, status, parts_total, next_part, attempt_part, attempts, skipped_json, updated_at
     FROM book_index_state WHERE book_id = ?`,
    bookId,
  )

/** Books to resume at start-up: still building, or built under another rule version (contract §4). */
export const selectBooksToResume = (ruleVersion: number) =>
  s(
    `SELECT s.book_id, b.added_at FROM book_index_state s JOIN books b ON b.id = s.book_id
     WHERE s.status = 'building' OR s.rule_version <> ?`,
    ruleVersion,
  )

/** Start (or restart) a book: `building`, nothing written yet. Existing chunks must be deleted in the same batch. */
export const resetBookIndexState = (bookId: string, ruleVersion: number, now: string) =>
  s(
    `INSERT INTO book_index_state
       (book_id, rule_version, status, parts_total, next_part, attempt_part, attempts, skipped_json, updated_at)
     VALUES (?, ?, 'building', NULL, 0, NULL, 0, '[]', ?)
     ON CONFLICT(book_id) DO UPDATE SET
       rule_version = excluded.rule_version, status = 'building', parts_total = NULL, next_part = 0,
       attempt_part = NULL, attempts = 0, skipped_json = '[]', updated_at = excluded.updated_at`,
    bookId,
    ruleVersion,
    now,
  )

export const setBookIndexPartsTotal = (bookId: string, partsTotal: number, now: string) =>
  s('UPDATE book_index_state SET parts_total = ?, updated_at = ? WHERE book_id = ?', partsTotal, now, bookId)

/** Raised BEFORE the part starts, in its own write (R9): a crash during the part leaves the count behind. */
export const beginBookIndexPart = (bookId: string, part: number, now: string) =>
  s(
    `UPDATE book_index_state
     SET attempts = CASE WHEN attempt_part = ? THEN attempts + 1 ELSE 1 END, attempt_part = ?, updated_at = ?
     WHERE book_id = ?`,
    part,
    part,
    now,
    bookId,
  )

/** In the part's transaction: the part is written, the next one is due, the attempt counter is cleared. */
export const finishBookIndexPart = (bookId: string, part: number, now: string) =>
  s(
    `UPDATE book_index_state SET next_part = ? + 1, attempt_part = NULL, attempts = 0, updated_at = ?
     WHERE book_id = ?`,
    part,
    now,
    bookId,
  )

/** The part is skipped (over the size limit, or started twice without being done) and the next one is due. */
export const skipBookIndexPart = (bookId: string, skipped: SkippedPart, now: string) =>
  s(
    `UPDATE book_index_state
     SET skipped_json = json_insert(COALESCE(skipped_json, '[]'), '$[#]', json(?)),
         next_part = ? + 1, attempt_part = NULL, attempts = 0, updated_at = ?
     WHERE book_id = ?`,
    JSON.stringify({ part: skipped.part, chapterIndex: skipped.chapterIndex, unit: skipped.unit, reason: skipped.reason }),
    skipped.part,
    now,
    bookId,
  )

export const setBookIndexStatus = (bookId: string, status: BookIndexStatus, now: string) =>
  s('UPDATE book_index_state SET status = ?, updated_at = ? WHERE book_id = ?', status, now, bookId)

/**
 * The book's state row, for removing a book where the cascade cannot be relied on (the phone's host transaction runs
 * on its own connection, without `foreign_keys`).
 */
export const deleteBookIndexState = (bookId: string) => s('DELETE FROM book_index_state WHERE book_id = ?', bookId)

// ---------------------------------------------------------------------------------------------------------------
// book_chunks
// ---------------------------------------------------------------------------------------------------------------

export const deleteBookChunks = (bookId: string) => s('DELETE FROM book_chunks WHERE book_id = ?', bookId)

export const insertBookChunk = (bookId: string, chunk: BookChunkValues, now: string) =>
  s(
    `INSERT INTO book_chunks
       (id, book_id, chunk_index, part_index, content, location_start, location_end, word_start, word_count,
        word_langs, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    chunk.id,
    bookId,
    chunk.chunkIndex,
    chunk.partIndex,
    chunk.content,
    chunk.locationStart,
    chunk.locationEnd,
    chunk.wordStart,
    chunk.wordCount,
    JSON.stringify(chunk.wordLangs),
    now,
  )

/** Where the next part continues: the next `chunk_index` and the words already written (`word_start`). */
export const selectBookChunkTail = (bookId: string) =>
  s(
    `SELECT COALESCE(MAX(chunk_index) + 1, 0) AS next_chunk_index, COALESCE(SUM(word_count), 0) AS words
     FROM book_chunks WHERE book_id = ?`,
    bookId,
  )

export const selectBookChunkStats = (bookId: string) =>
  s(
    `SELECT COUNT(*) AS chunk_count, COALESCE(SUM(word_count), 0) AS total_words,
            MIN(seq) AS min_seq, MAX(seq) AS max_seq
     FROM book_chunks WHERE book_id = ?`,
    bookId,
  )

/** A page of chunks in reading order, from `fromChunkIndex` (the ordered scan, R6). */
export const selectBookChunkPage = (bookId: string, fromChunkIndex: number, limit: number) =>
  s(
    `SELECT seq, chunk_index, part_index, content, location_start, location_end, word_start, word_count, word_langs
     FROM book_chunks WHERE book_id = ? AND chunk_index >= ? ORDER BY chunk_index LIMIT ?`,
    bookId,
    fromChunkIndex,
    limit,
  )

/**
 * Words per language (`json_each` over `word_langs`), for the whole book or for chunks whose start lies in the
 * `chapterIndex` range `[from, to]` (a chunk never crosses a chapter).
 */
export const selectWordTotalsByLang = (bookId: string, range?: { from: number; to: number }) =>
  range
    ? s(
        `SELECT je.key AS lang, SUM(je.value) AS words
         FROM book_chunks c, json_each(c.word_langs) je
         WHERE c.book_id = ? AND json_extract(c.location_start, '$.chapterIndex') BETWEEN ? AND ?
         GROUP BY je.key ORDER BY words DESC`,
        bookId,
        range.from,
        range.to,
      )
    : s(
        `SELECT je.key AS lang, SUM(je.value) AS words
         FROM book_chunks c, json_each(c.word_langs) je
         WHERE c.book_id = ?
         GROUP BY je.key ORDER BY words DESC`,
        bookId,
      )

// ---------------------------------------------------------------------------------------------------------------
// book_chunks_fts
// ---------------------------------------------------------------------------------------------------------------

/** The folded text (`foldForSearch(content).folded`) of a chunk written in the same batch. */
export const insertBookChunkFts = (bookId: string, chunkIndex: number, folded: string) =>
  s(
    `INSERT INTO book_chunks_fts (rowid, content)
     SELECT seq, ? FROM book_chunks WHERE book_id = ? AND chunk_index = ?`,
    folded,
    bookId,
    chunkIndex,
  )

/** Candidate chunks of one book for a `toTrigramMatchExpression` phrase, best first (`bm25`). */
export const selectFtsCandidates = (bookId: string, match: string, limit: number) =>
  s(
    `SELECT c.seq, c.chunk_index, c.part_index, c.content, c.location_start, c.location_end, c.word_start,
            c.word_count, c.word_langs, bm25(book_chunks_fts) AS rank
     FROM book_chunks_fts JOIN book_chunks c ON c.seq = book_chunks_fts.rowid
     WHERE book_chunks_fts MATCH ? AND c.book_id = ?
     ORDER BY rank LIMIT ?`,
    match,
    bookId,
    limit,
  )

// ---------------------------------------------------------------------------------------------------------------
// app_meta
// ---------------------------------------------------------------------------------------------------------------

export const selectAppMeta = (key: string) => s('SELECT value FROM app_meta WHERE key = ?', key)

export const upsertAppMeta = (key: string, value: string) =>
  s('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
