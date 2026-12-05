/**
 * The phone's book text index (spec 020-5, data-model.md, contract §4) on the Mobile `SqlDriver`, with the SQL shared
 * with Desktop (core `bookIndexStatements`).
 *
 * - `beginPart` is its own write, BEFORE the part runs (R9): a crash during the part leaves the raised counter.
 * - `commitPart` is ONE host transaction: the part's chunks, their FTS rows (when the FTS table exists), `next_part`
 *   and the cleared counter. A failure writes nothing.
 * - A book whose `rule_version` is not `WORD_RULE_VERSION` is reset (`prepare`): chunks deleted, state `building`.
 *
 * A batch cannot read, so where the next part continues (`chunk_index`, `word_start`) is read just before the batch;
 * the bridge's single write queue keeps that order (as `MobileLibraryStore` relies on).
 */
import {
  WORD_RULE_VERSION,
  bookIndexCodec,
  bookIndexStatements as q,
  type BookChunkRow,
  type BookIndexState,
  type BookIndexStateRow,
  type BookIndexStatus,
  type SkippedPart,
  type Statement,
} from '@core'
import { queryOne, type SqlDriver, type SqlStatement } from '../db/sql-driver'
import { chunkIdOf } from '../indexing/chunk-id'

/** One chunk of a part, as the indexer produced it (`chunkParagraphs`). */
export interface IndexChunkInput {
  /** Default: `chunkIdOf(bookId, chunkIndex, content)` with the book-wide index the store assigns. */
  id?: string
  content: string
  locationStart: string
  locationEnd: string
  wordCount: number
  wordLangs: Record<string, number>
}

export interface BookChunkStats {
  chunkCount: number
  totalWords: number
}

export interface WordTotal {
  lang: string
  words: number
}

const toSql = (statement: Statement): SqlStatement => ({ sql: statement.sql, params: statement.params })

/** `page` for a PDF part, `section` for every other format (data-model `skipped_json`). */
export function skippedUnitOf(format: string): SkippedPart['unit'] {
  return format === 'pdf' ? 'page' : 'section'
}

export class MobileBookIndexStore {
  private ftsFlag: boolean | null = null

  constructor(
    private readonly driver: SqlDriver,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  private query<Row>(statement: Statement): Promise<Row[]> {
    return this.driver.query<Row>(statement.sql, statement.params)
  }

  private one<Row>(statement: Statement): Promise<Row | undefined> {
    return queryOne<Row>(this.driver, statement.sql, statement.params)
  }

  private run(statement: Statement) {
    return this.driver.run(statement.sql, statement.params)
  }

  async getState(bookId: string): Promise<BookIndexState | null> {
    const row = await this.one<BookIndexStateRow>(q.selectBookIndexState(bookId))
    return row ? bookIndexCodec.decodeBookIndexState(row) : null
  }

  /** The state to index from: created when absent, reset when it was built under another rule version. */
  async prepare(bookId: string): Promise<BookIndexState> {
    const state = await this.getState(bookId)
    if (state && state.ruleVersion === WORD_RULE_VERSION) return state
    await this.reset(bookId)
    return (await this.getState(bookId))!
  }

  /** Chunks deleted (their FTS rows follow by trigger) and the state back to `building` from part 0. */
  async reset(bookId: string): Promise<void> {
    await this.driver.transaction([toSql(q.deleteBookChunks(bookId)), toSql(q.resetBookIndexState(bookId, WORD_RULE_VERSION, this.now()))])
  }

  async setPartsTotal(bookId: string, partsTotal: number): Promise<void> {
    await this.run(q.setBookIndexPartsTotal(bookId, partsTotal, this.now()))
  }

  /** Raise the attempt counter of `part` (its own write) and return it. */
  async beginPart(bookId: string, part: number): Promise<number> {
    await this.run(q.beginBookIndexPart(bookId, part, this.now()))
    return (await this.getState(bookId))?.attempts ?? 0
  }

  /** Whether the FTS5 table exists (`app_meta` flag row). Read once. */
  async hasFts(): Promise<boolean> {
    if (this.ftsFlag === null) {
      const row = await this.one<{ value: string }>(q.selectAppMeta(q.BOOK_INDEX_FTS_META_KEY))
      this.ftsFlag = row !== undefined
    }
    return this.ftsFlag
  }

  /**
   * Write one part in ONE transaction: its chunks after the ones already written (continuous `chunk_index`,
   * `word_start`), their FTS rows (`ftsRows[i]` = the folded text of `chunks[i]`) when the FTS table exists,
   * `next_part = part + 1` and the cleared counter.
   */
  async commitPart(bookId: string, part: number, chunks: readonly IndexChunkInput[], ftsRows: readonly string[]): Promise<void> {
    if (ftsRows.length !== chunks.length) throw new Error('commitPart: one FTS row per chunk')
    const tail = await this.one<{ next_chunk_index: number; words: number }>(q.selectBookChunkTail(bookId))
    let chunkIndex = Number(tail?.next_chunk_index ?? 0)
    let wordStart = Number(tail?.words ?? 0)
    const now = this.now()
    const fts = await this.hasFts()
    const statements: SqlStatement[] = []
    chunks.forEach((chunk, i) => {
      statements.push(
        toSql(
          q.insertBookChunk(
            bookId,
            {
              id: chunk.id ?? chunkIdOf(bookId, chunkIndex, chunk.content),
              chunkIndex,
              partIndex: part,
              content: chunk.content,
              locationStart: chunk.locationStart,
              locationEnd: chunk.locationEnd,
              wordStart,
              wordCount: chunk.wordCount,
              wordLangs: chunk.wordLangs,
            },
            now,
          ),
        ),
      )
      if (fts) statements.push(toSql(q.insertBookChunkFts(bookId, chunkIndex, ftsRows[i]!)))
      chunkIndex += 1
      wordStart += chunk.wordCount
    })
    statements.push(toSql(q.finishBookIndexPart(bookId, part, now)))
    await this.driver.transaction(statements)
  }

  /** The part is not indexed (over the size limit, or started twice) and the next one is due. */
  async skipPart(bookId: string, skipped: SkippedPart): Promise<void> {
    await this.run(q.skipBookIndexPart(bookId, skipped, this.now()))
  }

  async setStatus(bookId: string, status: BookIndexStatus): Promise<void> {
    await this.run(q.setBookIndexStatus(bookId, status, this.now()))
  }

  markReady(bookId: string): Promise<void> {
    return this.setStatus(bookId, 'ready')
  }

  markNoText(bookId: string): Promise<void> {
    return this.setStatus(bookId, 'no_text')
  }

  /** A page of chunks in reading order (the ordered scan). */
  pageOfChunks(bookId: string, fromChunkIndex: number, limit: number): Promise<BookChunkRow[]> {
    return this.query<BookChunkRow>(q.selectBookChunkPage(bookId, fromChunkIndex, limit))
  }

  /** FTS candidates for a `toTrigramMatchExpression` phrase; `[]` when the FTS table does not exist. */
  async ftsCandidates(bookId: string, match: string, limit: number): Promise<(BookChunkRow & { rank: number })[]> {
    if (!(await this.hasFts())) return []
    return this.query<BookChunkRow & { rank: number }>(q.selectFtsCandidates(bookId, match, limit))
  }

  async stats(bookId: string): Promise<BookChunkStats> {
    const row = await this.one<{ chunk_count: number; total_words: number }>(q.selectBookChunkStats(bookId))
    return { chunkCount: Number(row?.chunk_count ?? 0), totalWords: Number(row?.total_words ?? 0) }
  }

  /** Words per language, for the book or a `chapterIndex` range. */
  async wordTotals(bookId: string, range?: { from: number; to: number }): Promise<WordTotal[]> {
    const rows = await this.query<{ lang: string; words: number }>(q.selectWordTotalsByLang(bookId, range))
    return rows.map((r) => ({ lang: r.lang, words: Number(r.words) }))
  }

  /** Books to resume at start-up: still `building`, or built under another rule version (contract §4). */
  async booksToResume(): Promise<{ bookId: string; addedAt: string }[]> {
    const rows = await this.query<{ book_id: string; added_at: string }>(q.selectBooksToResume(WORD_RULE_VERSION))
    return rows.map((r) => ({ bookId: r.book_id, addedAt: r.added_at }))
  }
}
