/**
 * Mobile's `LibraryStore` (spec 008, T044): the SDK port over the host's SQLite, writing `books` rows that mean
 * exactly what Desktop's `SqliteLibraryStore` rows mean (FR-021; checked by the contract fixtures, T046). Row
 * mapping reuses the SDK's JSON helpers (`parseMetadata`, `signatureInfoFromMetadata`, `normalizeGenreNames`).
 *
 * Mobile-only rules (data-model.md), enforced on every save:
 *   - `id` is a UUID;
 *   - `sha256` is unique, lowercase hex, the same SHA-256 of the file bytes Desktop uses;
 *   - `file_path` is relative, `books/{id}/file`, never absolute (absolute paths change after iOS app updates); a
 *     multi-chapter audiobook (spec 026) instead has `books/{id}/tracks/{chapter-0 file name}`, accepted only by
 *     `persistImportedAudiobook`, together with its chapter rows;
 *   - `cover_path` is relative, `covers/{id}.png`, or absent;
 *   - `file_format` is `epub`, `pdf`, `txt`, `md` or (spec 022) one of the audio formats of the shared schema;
 *   - `signatureStatus` stays absent (not checked; Mobile never verifies signatures).
 */
import {
  Book,
  STARTED_LOCATION_LABEL,
  audioProgressPatch,
  bookIndexStatements,
  isAudioFormat,
  overlayStatements,
  parseAudioProgress,
  isDocumentFormat,
  isPersistedLocationJson,
  libraryCodec,
  libraryStatements as q,
  normalizeGenreNames,
  parseReadingState,
  type BookAuthor,
  type BookMetadataJson,
  type LibraryStore,
  type ReadingStateJson,
  type AudioChapterRecord,
  isChapterFileName,
  validateChapterRecords,
} from '@core'
import type { SqlDriver, SqlStatement } from '../db/sql-driver'

// The SQL (core `libraryStatements`) and the row codecs (`libraryCodec`) are shared with Desktop (spec 009 T032);
// this store keeps the Mobile rules, the control flow and the batch transactions.
type BookRow = libraryCodec.BookRow
export type ReadingSessionSummary = libraryCodec.ReadingSessionSummary
export type BookListItem = libraryCodec.BookListItem
export type CollectionListItem = libraryCodec.CollectionListItem

const queryOne = async <Row>(db: SqlDriver, statement: SqlStatement): Promise<Row | undefined> =>
  (await db.query<Row>(statement.sql, statement.params))[0]

/** Spec 022: audiobooks too — one copied file (`books/{id}/file`); spec 026 adds multi-chapter audiobooks (`tracks/`). */
export const MOBILE_BOOK_FORMATS = ['epub', 'pdf', 'txt', 'md', 'mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'opus'] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SHA256 = /^[0-9a-f]{64}$/

export class MobileBookRuleError extends Error {
  constructor(readonly rule: string, message: string) {
    super(message)
    this.name = 'MobileBookRuleError'
  }
}

export const bookFilePath = (id: string) => `books/${id}/file`
export const bookCoverPath = (id: string) => `covers/${id}.png`
/** Spec 026: a chapter file of a multi-chapter audiobook (`fileName` = core `chapterFileName`). */
export const bookTrackPath = (id: string, fileName: string) => `books/${id}/tracks/${fileName}`

/** `chapter0FileName` is set only for a multi-chapter audiobook (spec 026): then `file_path` names chapter 0's file. */
export function assertMobileBookRules(book: Book, chapter0FileName?: string): void {
  const fail = (rule: string, message: string): never => {
    throw new MobileBookRuleError(rule, message)
  }
  if (!UUID.test(book.id)) fail('id', `Book id must be a UUID, got "${book.id}"`)
  if (!SHA256.test(book.sha256)) fail('sha256', 'sha256 must be 64 lowercase hex characters (SHA-256 of the file bytes)')
  const expectedPath = chapter0FileName === undefined ? bookFilePath(book.id) : bookTrackPath(book.id, chapter0FileName)
  if (chapter0FileName !== undefined && !isChapterFileName(chapter0FileName)) fail('file_path', 'Not a chapter file name')
  if (book.filePath !== expectedPath) fail('file_path', `file_path must be "${expectedPath}", relative to app storage`)
  if (book.coverPath !== undefined && book.coverPath !== bookCoverPath(book.id)) fail('cover_path', `cover_path must be "${bookCoverPath(book.id)}" or absent`)
  if (!(MOBILE_BOOK_FORMATS as readonly string[]).includes(book.format)) fail('file_format', `Mobile stores only ${MOBILE_BOOK_FORMATS.join(', ')}, not ${book.format}`)
  if (book.signature !== undefined) fail('signatureStatus', 'Mobile never checks signatures, so signatureStatus stays absent')
}

/**
 * A list row; an audiobook's summary comes from its listening progress (spec 022, research R13: core
 * `audioSessionSummaryFromState`), so a listened audiobook reaches "recent" and Continue Reading. Phone only.
 */
function listItemOf(row: BookRow, authorNames: string): BookListItem {
  const item = libraryCodec.bookListItemFromRow(row, authorNames)
  if (!isAudioFormat(row.file_format)) return item
  return { ...item, session: libraryCodec.audioSessionSummaryFromState(parseReadingState(row.reading_state_json)) }
}

export class MobileLibraryStore implements LibraryStore {
  constructor(private readonly db: SqlDriver) {}

  private run(statement: SqlStatement) {
    return this.db.run(statement.sql, statement.params)
  }

  async findById(id: string): Promise<Book | undefined> {
    const row = await queryOne<BookRow>(this.db, q.selectBookById(id))
    return row ? libraryCodec.bookFromRow(row) : undefined
  }

  async findBySha256(hash: string): Promise<Book | undefined> {
    const row = await queryOne<BookRow>(this.db, q.selectBookBySha256(hash))
    return row ? libraryCodec.bookFromRow(row) : undefined
  }

  /** Not used by the first release; Desktop's store does not implement it either. */
  async findByAuthor(): Promise<Book[]> {
    throw new Error('MobileLibraryStore.findByAuthor is not implemented (not used by the first release)')
  }

  async save(book: Book): Promise<void> {
    assertMobileBookRules(book)
    await this.run(q.insertBook(libraryCodec.bookToRowValues(book)))
  }

  /** Caller must ensure each author exists in `authors` (same contract as Desktop). */
  async linkAuthors(bookId: string, authors: BookAuthor[]): Promise<void> {
    if (authors.length === 0) return
    await this.db.transaction(authors.map((link) => q.insertBookAuthor(bookId, link.authorId, link.sortOrder)))
  }

  /** Genres are names in books.genres_json (Desktop migration 020); there is no table to link. */
  async linkGenres(): Promise<void> {
    throw new Error('MobileLibraryStore.linkGenres is unsupported: genres live in books.genres_json')
  }

  /**
   * Removes the book's rows in one transaction. The dependents are deleted explicitly, so the result does not depend
   * on the connection's `foreign_keys` setting. Files are the bridge's job, after this (data-model.md, Removal).
   */
  async deleteCascade(bookId: string): Promise<void> {
    await this.db.transaction([
      // Spec 020-5: the book's text index (its FTS rows follow by trigger) and index state.
      bookIndexStatements.deleteBookChunks(bookId),
      bookIndexStatements.deleteBookIndexState(bookId),
      q.deleteNotesOfBook(bookId),
      // Spec 020-9: the TXT revision row (its copies go with the book folder, `files.removeBook`).
      q.deleteTxtDocumentOfBook(bookId),
      q.deleteCollectionLinksOfBook(bookId),
      q.deleteBookAuthors(bookId),
      // Spec 026: a multi-chapter audiobook's chapter rows (none for every other book).
      q.deleteAudioChaptersOfBook(bookId),
      q.deleteBook(bookId),
    ])
  }

  /**
   * Spec 026: a multi-chapter audiobook — book row + authors + every chapter row in ONE transaction (Desktop's
   * `persistImportedAudiobook`). The chapters must be core `validateChapterRecords`-valid and `file_path` must name
   * chapter 0's file.
   */
  async persistImportedAudiobook(book: Book, chapters: readonly AudioChapterRecord[], authorNames: readonly string[] = []): Promise<void> {
    const check = validateChapterRecords(book.id, chapters)
    if (!check.ok) throw new MobileBookRuleError('chapters', check.reason)
    assertMobileBookRules(book, chapters[0]?.fileName)
    const statements: SqlStatement[] = [q.insertBook(libraryCodec.bookToRowValues(book))]
    statements.push(...(await this.authorLinkStatements(book.id, authorNames)))
    for (const c of chapters) statements.push(q.insertAudioChapter(libraryCodec.audioChapterToValues(c)))
    await this.db.transaction(statements)
  }

  /** Spec 026: chapters in playback order; `[]` for every book that is not a multi-chapter audiobook. */
  async listAudioChapters(bookId: string): Promise<AudioChapterRecord[]> {
    const rows = await this.db.query<libraryCodec.AudioChapterRow>(q.selectAudioChapters(bookId).sql, q.selectAudioChapters(bookId).params)
    return rows.map(libraryCodec.audioChapterFromRow)
  }

  /** Spec 026: one chapter of ONE book (never another book's). */
  async getAudioChapter(bookId: string, chapterId: string): Promise<AudioChapterRecord | undefined> {
    const row = await queryOne<libraryCodec.AudioChapterRow>(this.db, q.selectAudioChapter(bookId, chapterId))
    return row ? libraryCodec.audioChapterFromRow(row) : undefined
  }

  /** Spec 026: chapter count per multi-chapter audiobook (books without chapters are absent). */
  async audioChapterCounts(): Promise<Map<string, number>> {
    const st = q.selectAudioChapterCounts()
    const rows = await this.db.query<{ book_id: string; n: number }>(st.sql, st.params)
    return new Map(rows.map((r) => [r.book_id, Number(r.n)]))
  }

  /** Spec 026: true for a multi-chapter audiobook. */
  async hasAudioChapters(bookId: string): Promise<boolean> {
    return (await queryOne(this.db, q.selectHasAudioChapters(bookId))) !== undefined
  }

  // --- What Desktop's SqliteLibraryStore offers beyond the port (library:* handlers), with the same meaning. ----

  /** Book row + authors + genres in ONE transaction (Desktop's persistImportedBook). */
  async persistImported(book: Book, authorNames: readonly string[] = [], genreNames: readonly string[] = []): Promise<void> {
    assertMobileBookRules(book)
    const statements: SqlStatement[] = [q.insertBook(libraryCodec.bookToRowValues(book, genreNames))]
    statements.push(...(await this.authorLinkStatements(book.id, authorNames)))
    await this.db.transaction(statements)
  }

  /** Every listable book, newest first; a row of a format the app does not know is left out, never fatal. */
  async listItems(): Promise<BookListItem[]> {
    const statement = q.selectAllBooksNewestFirst()
    const rows = await this.db.query<BookRow>(statement.sql, statement.params)
    const authors = await this.allAuthorNames()
    return rows.filter((row) => isDocumentFormat(row.file_format)).map((row) => listItemOf(row, authors.get(row.id) ?? ''))
  }

  async getItem(id: string): Promise<BookListItem | undefined> {
    const row = await queryOne<BookRow>(this.db, q.selectBookById(id))
    if (!row || !isDocumentFormat(row.file_format)) return undefined
    return listItemOf(row, await this.authorNamesForBook(id))
  }

  async authorNamesForBook(bookId: string): Promise<string> {
    const statement = q.selectAuthorNamesOfBook(bookId)
    const rows = await this.db.query<{ name: string }>(statement.sql, statement.params)
    return rows.map((r) => r.name).join(', ')
  }

  /** Desktop's markAsReading: status `reading`; an empty location becomes the `Started` label, a real one is kept. */
  async markAsReading(bookId: string, now = new Date().toISOString()): Promise<void> {
    const row = await queryOne<{ reading_state_json: string }>(this.db, q.selectBookReadingState(bookId))
    if (!row) return
    const current = parseReadingState(row.reading_state_json).lastReadLocation ?? ''
    const patch: ReadingStateJson = { updatedAt: now }
    if (!isPersistedLocationJson(current)) patch.lastReadLocation = current.trim() || STARTED_LOCATION_LABEL
    await this.db.transaction([q.updateReadingStatus(bookId, 'reading', now), q.patchReadingState(bookId, patch)])
  }

  /** "Read again" (spec 013): status `reading`, the `Started` label and 0 %, other reading-state keys kept — ONE transaction. */
  async restartBook(bookId: string, now = new Date().toISOString()): Promise<void> {
    const row = await queryOne<{ file_format: string; reading_state_json: string }>(this.db, overlayStatements.selectFormatAndReadingState(bookId))
    if (row && isAudioFormat(row.file_format)) {
      // Spec 022 (research R13): an audiobook also starts again from 0 s (speed kept), in the SAME transaction; core
      // `restartReading` itself is unchanged.
      const rate = parseAudioProgress(parseReadingState(row.reading_state_json))?.playbackRate ?? 1
      const patch = audioProgressPatch({ positionSeconds: 0, playbackRate: rate, chapterId: null }, now)
      await this.db.transaction([...q.restartReading(bookId, now), overlayStatements.updateAudioProgress(bookId, JSON.stringify(patch), now)])
      return
    }
    await this.db.transaction(q.restartReading(bookId, now))
  }

  async setReadingStatus(bookId: string, status: 'reading' | 'completed' | 'not-started', now = new Date().toISOString()): Promise<void> {
    await this.run(q.updateReadingStatus(bookId, status, now))
  }

  async setFavorite(bookId: string, value: boolean): Promise<void> {
    await this.run(q.updateFavorite(bookId, value, new Date().toISOString()))
  }

  /** Mobile's cover is always `covers/{id}.png` (data-model.md). */
  async setCoverPath(bookId: string): Promise<void> {
    await this.run(q.updateCoverPath(bookId, bookCoverPath(bookId), new Date().toISOString()))
  }

  /** Title, description, page count, authors and genres in ONE transaction (Desktop does them one after another). */
  async updateLibraryMetadata(
    bookId: string,
    fields: { title: string; description: string | null; pageCount: number | null; authorNames: string[]; genreNames: string[] },
  ): Promise<boolean> {
    const current = await queryOne<{ title: string }>(this.db, q.selectBookTitle(bookId))
    if (!current) return false
    // Only these keys are touched; `null` deletes the key, so unrelated metadata survives (json_patch).
    const patch: BookMetadataJson = {
      description: fields.description?.trim() || null,
      pageCount: fields.pageCount != null && fields.pageCount > 0 ? Math.floor(fields.pageCount) : null,
    }
    const title = fields.title.trim() || current.title
    await this.db.transaction([
      q.updateBookMetadataAndGenres(bookId, title, JSON.stringify(patch), JSON.stringify(normalizeGenreNames(fields.genreNames)), new Date().toISOString()),
      q.deleteBookAuthors(bookId),
      ...(await this.authorLinkStatements(bookId, fields.authorNames)),
    ])
    return true
  }

  async listCollections(): Promise<CollectionListItem[]> {
    const collections = q.selectCollections()
    const rows = await this.db.query<libraryCodec.CollectionRow>(collections.sql, collections.params)
    const linkStatement = q.selectAllCollectionLinks()
    const links = await this.db.query<{ collection_id: string; book_id: string }>(linkStatement.sql, linkStatement.params)
    return rows.map((row) =>
      libraryCodec.collectionFromRow(
        row,
        links.filter((l) => l.collection_id === row.id).map((l) => l.book_id),
      ),
    )
  }

  async createCollection(input: { name: string; description?: string }, id: string = globalThis.crypto.randomUUID()): Promise<CollectionListItem> {
    const now = new Date().toISOString()
    const item: CollectionListItem = { id, name: input.name.trim(), description: input.description?.trim() || undefined, bookIds: [], createdAt: now, updatedAt: now }
    await this.run(q.insertCollection(item.id, item.name, item.description ?? null, now, now))
    return item
  }

  async updateCollection(id: string, input: { name: string; description?: string }): Promise<CollectionListItem | undefined> {
    const result = await this.run(q.updateCollection(id, input.name.trim(), input.description?.trim() || null, new Date().toISOString()))
    if (result.changes === 0) return undefined
    return (await this.listCollections()).find((c) => c.id === id)
  }

  /** Links first, explicitly: the host's transaction connection has no foreign keys (expo-sqlite), so nothing cascades. */
  async deleteCollection(id: string): Promise<boolean> {
    const results = await this.db.transaction([q.deleteCollectionLinks(id), q.deleteCollection(id)])
    return results[1]!.changes > 0
  }

  async collectionExists(id: string): Promise<boolean> {
    return (await queryOne(this.db, q.selectCollectionExists(id))) !== undefined
  }

  /** Undo of a removal (spec 015): the link back at its former `sortOrder`. */
  async addBookToCollectionAt(collectionId: string, bookId: string, sortOrder: number): Promise<void> {
    const now = new Date().toISOString()
    await this.db.transaction([q.insertCollectionBook(collectionId, bookId, sortOrder, now), q.touchCollection(collectionId, now)])
  }

  /**
   * Bulk add (spec 015 FR-010): every new id gets the next order in the order given, the collection is touched once,
   * all in ONE transaction. Unknown, repeated and already present ids are skipped.
   */
  async addBooksToCollection(collectionId: string, bookIds: readonly string[]): Promise<{ added: string[]; skipped: string[] }> {
    const existingStatement = q.selectCollectionBookIds(collectionId)
    const existing = new Set(
      (await this.db.query<{ book_id: string }>(existingStatement.sql, existingStatement.params)).map((r) => r.book_id),
    )
    const next = await queryOne<{ value: number }>(this.db, q.selectNextCollectionSortOrder(collectionId))
    let order = next?.value ?? 0
    const now = new Date().toISOString()
    const added: string[] = []
    const skipped: string[] = []
    const seen = new Set<string>()
    const statements: SqlStatement[] = []
    for (const bookId of bookIds) {
      if (seen.has(bookId) || existing.has(bookId) || !(await this.findById(bookId))) {
        skipped.push(bookId)
        continue
      }
      seen.add(bookId)
      added.push(bookId)
      statements.push(q.insertCollectionBook(collectionId, bookId, order++, now))
    }
    if (statements.length > 0) {
      statements.push(q.touchCollection(collectionId, now))
      await this.db.transaction(statements)
    }
    return { added, skipped }
  }

  async addBookToCollection(collectionId: string, bookId: string): Promise<void> {
    const now = new Date().toISOString()
    const next = await queryOne<{ value: number }>(this.db, q.selectNextCollectionSortOrder(collectionId))
    await this.db.transaction([q.insertCollectionBook(collectionId, bookId, next?.value ?? 0, now), q.touchCollection(collectionId, now)])
  }

  /** The link's position before a removal (spec 015 Undo); undefined when the book is not in the collection. */
  async collectionBookSortOrder(collectionId: string, bookId: string): Promise<number | undefined> {
    return (await queryOne<{ value: number }>(this.db, q.selectCollectionBookSortOrder(collectionId, bookId)))?.value
  }

  async removeBookFromCollection(collectionId: string, bookId: string): Promise<boolean> {
    const result = await this.run(q.deleteCollectionBook(collectionId, bookId))
    if (result.changes > 0) await this.run(q.touchCollection(collectionId, new Date().toISOString()))
    return result.changes > 0
  }

  async allBookIds(): Promise<string[]> {
    const statement = q.selectAllBookIds()
    return (await this.db.query<{ id: string }>(statement.sql, statement.params)).map((r) => r.id)
  }

  /** Statements linking `names` in order, creating the authors that do not exist yet (matched case-insensitively). */
  private async authorLinkStatements(bookId: string, names: readonly string[]): Promise<SqlStatement[]> {
    const statements: SqlStatement[] = []
    const seen = new Map<string, string>()
    for (const [index, raw] of names.entries()) {
      const name = raw.trim()
      if (!name) continue
      const key = name.toLowerCase()
      let authorId = seen.get(key)
      if (!authorId) {
        authorId = (await queryOne<{ id: string }>(this.db, q.selectAuthorByName(name)))?.id
        if (!authorId) {
          authorId = globalThis.crypto.randomUUID()
          statements.push(q.insertAuthor(authorId, name, null, new Date().toISOString()))
        }
        seen.set(key, authorId)
      }
      statements.push(q.insertBookAuthor(bookId, authorId, index))
    }
    return statements
  }

  private async allAuthorNames(): Promise<Map<string, string>> {
    const statement = q.selectAllAuthorNames()
    const rows = await this.db.query<{ book_id: string; name: string }>(statement.sql, statement.params)
    const out = new Map<string, string[]>()
    for (const r of rows) out.set(r.book_id, [...(out.get(r.book_id) ?? []), r.name])
    return new Map([...out].map(([id, names]) => [id, names.join(', ')]))
  }
}
