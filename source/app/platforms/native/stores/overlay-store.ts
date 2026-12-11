/**
 * Mobile's `OverlayStore` (spec 008, T045): reading session state, bookmarks and highlights in the same columns and
 * the same `note_json` as Desktop's `SqliteOverlayStore` (FR-021). Its row layout is copied from Desktop's store,
 * because that code lives in Electron Main and cannot be imported (R7); the contract fixtures prove both write the
 * same thing (`web/tests/contract-conformance.test.ts` here, `spike:contract:fixtures` on Desktop). Parsing and
 * validation are the SDK's, the same functions Desktop's Main uses.
 *
 * This is the one write path for these rows on Mobile, so it also does Main's re-validation of a save (Desktop
 * does it in `overlay:saveHighlight`, before its store): the locator must parse as a `Location`, a PDF / Markdown
 * payload must be valid and agree with the locator, and only the kinds the phone makes are created — text markup
 * (spec 008 / 020-2), PDF shapes (spec 020-3, with Main's shape rule) and Typewriter notes (spec 020-4, with Main's
 * typewriter rule; their text is stored untrimmed, as Desktop's store does). Attachments are never created here.
 *
 * PDF freehand Ink (spec 020-3): `type: 'ink'` rows of the same table, through Desktop's statements and codec
 * (`listInk` / `saveInk` / `deleteInk`); the bridge does Main's `overlay:saveInk` validation before the store.
 *
 * Reading: rows of every kind Desktop lists are returned as Desktop returns them; rows of kinds this store does not
 * know (anything newer) are never listed and never touched, so they survive unchanged (forward compatibility).
 *
 * TXT (data-model.md, resolved at M3): a TXT markup row has the same shape as on Desktop and this store reads and
 * writes it like any other. As on Desktop, TXT rows are written only inside `txt.commit` (`commitTxtRevision`): since
 * spec 020-9 with a text revision row (`txt_documents`) in the same transaction when the text changed. The bridge
 * refuses a TXT save through `overlay.saveHighlight` before the store (as Main refuses `txtAnnotationRef` in
 * `overlay:saveHighlight`).
 */
import {
  Location,
  ReadingSessionState,
  audioProgressPatch,
  audioCodec,
  audioStatements,
  libraryStatements,
  type AudioBookmark,
  findTranslationLanguage,
  isAudioFormat,
  parseAudioProgress,
  type AudioProgress,
  type AudioProgressInput,
  isConsistentMdHighlight,
  isConsistentPdfHighlight,
  isShapeStyleKind,
  isTypewriterColor,
  isValidTypewriterBox,
  isValidTypewriterText,
  overlayCodec,
  overlayStatements as q,
  packSessionLocation,
  parseMdAnnotation,
  parsePdfAnnotation,
  parseReadingState,
  parseTxtAnnotation,
  txtCodec,
  txtStatements,
  type BookmarkRecord,
  type HighlightRecord,
  type HighlightStyleKind,
  type NoteLocator,
  type OverlayStore,
  type PdfInkRecord,
  type PdfInkStroke,
  type ReadingStateJson,
  type SaveBookmarkInput,
  type SaveHighlightInput,
} from '@core'
import type { SqlDriver, SqlStatement } from '../db/sql-driver'

// The SQL (core `overlayStatements`) and the `note_json` / reading-state codecs (core `overlayCodec`) are shared with
// Desktop's store (spec 009 T033); this store keeps Mobile's validation and its async control flow.
type NoteRow = overlayCodec.NoteRow
export type SessionRecord = overlayCodec.SessionRecord

const queryOne = async <Row>(db: SqlDriver, statement: SqlStatement): Promise<Row | undefined> =>
  (await db.query<Row>(statement.sql, statement.params))[0]
const queryAll = <Row>(db: SqlDriver, statement: SqlStatement): Promise<Row[]> => db.query<Row>(statement.sql, statement.params)
const runOne = (db: SqlDriver, statement: SqlStatement) => db.run(statement.sql, statement.params)

/**
 * Text-markup kinds the phone makes (contracts/phone-ui.md, scope; spec 020-2 adds Replace / Insert): every text format,
 * also the TXT marks of `txt.commit`.
 */
export const MOBILE_TEXT_MARK_KINDS: readonly HighlightStyleKind[] = ['highlight', 'underline', 'strikethrough', 'squiggly', 'replace', 'insert']

/**
 * Every annotation kind `overlay.saveHighlight` creates on Mobile: the text marks, the PDF shapes (spec 020-3) and the
 * Typewriter note (spec 020-4).
 */
export const MOBILE_WRITABLE_STYLE_KINDS: readonly HighlightStyleKind[] = [...MOBILE_TEXT_MARK_KINDS, 'rectangle', 'ellipse', 'line', 'arrow', 'typewriter']

export class OverlayValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OverlayValidationError'
  }
}

const newId = () => globalThis.crypto.randomUUID()
const nowIso = () => new Date().toISOString()

const SHA256_HEX = /^[0-9a-f]{64}$/

/** Spec 020-9: the revision row's values, with the table's own checks (revision ≥ 1, char_count ≥ 0) and hex hashes. */
function validateTxtDocument(document: txtCodec.TxtDocumentValues): void {
  const fail = (message: string): never => {
    throw new OverlayValidationError(message)
  }
  if (!Number.isSafeInteger(document.revision) || document.revision < 1) fail('a TXT revision is a whole number ≥ 1')
  if (!Number.isSafeInteger(document.charCount) || document.charCount < 0) fail('a TXT revision needs its character count')
  if (!SHA256_HEX.test(document.contentSha256)) fail('a TXT revision needs the SHA-256 of its copy')
  if (document.sourceSha256 !== undefined && !SHA256_HEX.test(document.sourceSha256)) fail('the source SHA-256 is not a SHA-256')
}

/** Main's checks of `overlay:saveHighlight`, on the store input; SDK functions only. */
export function validateHighlightInput(input: SaveHighlightInput): void {
  const fail = (message: string): never => {
    throw new OverlayValidationError(message)
  }
  if (!input.bookId?.trim()) fail('saveHighlight requires a bookId')
  try {
    Location.parse(JSON.stringify(input.locator))
  } catch {
    fail('the locator is not a valid Location')
  }
  if (!MOBILE_WRITABLE_STYLE_KINDS.includes(input.styleKind)) fail(`Mobile does not create "${input.styleKind}" annotations`)
  if (typeof input.colorHex !== 'string' || !input.colorHex.trim()) fail('a colour is required')
  if (input.pdfAnnotation !== undefined) {
    const pdf = parsePdfAnnotation(input.pdfAnnotation, input.note)
    if (!pdf || !isConsistentPdfHighlight(input.locator, pdf)) fail('the PDF markup is invalid or does not match its page')
    if (pdf?.attachment) fail('attachments are not created on Mobile')
  }
  // Main's shape rule: a shape kind carries its geometry (a line / arrow with endpoints); nothing else may carry one.
  const shape = input.pdfAnnotation?.shape
  if (isShapeStyleKind(input.styleKind)) {
    if (!shape) fail('a shape needs its geometry')
    if ((input.styleKind === 'line' || input.styleKind === 'arrow') !== (shape?.line !== undefined)) fail('only a line or an arrow has endpoints')
  } else if (shape) fail('only a shape carries a shape geometry')
  // Main's typewriter rule: ONE box with a valid rich-text doc over the row's plain text; nothing else carries a doc.
  if (input.styleKind === 'typewriter') {
    const box = input.pdfAnnotation?.rects[0]
    if (!input.pdfAnnotation?.typewriter) fail('a typewriter note needs its document')
    if (!isValidTypewriterText(input.note ?? '')) fail('a typewriter note needs a non-blank text of at most 10 000 characters')
    if (!box || !isValidTypewriterBox(box)) fail('a typewriter box must be inside its page and wide enough')
    if (!isTypewriterColor(input.colorHex.trim())) fail('a typewriter colour is #RRGGBB')
  } else if (input.pdfAnnotation?.typewriter) fail('only a typewriter note carries a typewriter document')
  if (input.mdAnnotation !== undefined) {
    const md = parseMdAnnotation(input.mdAnnotation)
    if (!md || !isConsistentMdHighlight(input.locator, md)) fail('the Markdown anchor is invalid or does not match its location')
    if (input.pdfAnnotation !== undefined) fail('one annotation cannot be both PDF and Markdown markup')
  }
  if (input.txtAnnotation !== undefined && !parseTxtAnnotation(input.txtAnnotation)) fail('the TXT range is invalid')
}

export class MobileOverlayStore implements OverlayStore {
  constructor(private readonly db: SqlDriver) {}

  private async readState(bookId: string): Promise<{ state: ReadingStateJson; bookUpdatedAt: string } | undefined> {
    const row = await queryOne<{ reading_state_json: string; updated_at: string }>(this.db, q.selectReadingStateRow(bookId))
    return row ? { state: parseReadingState(row.reading_state_json), bookUpdatedAt: row.updated_at } : undefined
  }

  async getSessionState(bookId: string): Promise<ReadingSessionState | undefined> {
    const id = bookId.trim()
    if (!id) return undefined
    const found = await this.readState(id)
    if (!found) return undefined
    return overlayCodec.sessionStateFromReadingState(id, found.state, found.bookUpdatedAt)
  }

  /** Full overwrite of the reading state; a write older than the stored state is dropped (Desktop's guard). */
  async saveSessionState(s: ReadingSessionState): Promise<void> {
    const updatedAt = s.updatedAt || nowIso()
    const state = overlayCodec.readingStateOfSession(s, updatedAt, packSessionLocation(s.lastReadLocation, s.lastReadLabel))
    await runOne(this.db, q.overwriteSessionState(s.bookId, JSON.stringify(state), nowIso(), updatedAt))
  }

  /**
   * What `overlay:getSessionState` answers on Desktop (`getSessionRecord`): the stored state even without a
   * location (typography saved before the first page turn), the location as Location JSON.
   */
  async getSessionRecord(bookId: string): Promise<SessionRecord | undefined> {
    const id = bookId.trim()
    if (!id) return undefined
    const found = await this.readState(id)
    if (!found) return undefined
    return overlayCodec.sessionRecordFromState(id, found.state, found.bookUpdatedAt)
  }

  /**
   * What `overlay:saveSessionState` does on Desktop (`saveSessionPreferences`): a `json_patch` merge, so a
   * settings-only save keeps the stored location, and location and percent always move together.
   */
  async saveSessionPreferences(record: SessionRecord): Promise<boolean> {
    let packedLocation: string | undefined
    if (record.lastReadLocation?.trim()) {
      try {
        packedLocation = packSessionLocation(Location.parse(record.lastReadLocation.trim()), record.lastReadLabel)
      } catch {
        // A settings-only save must preserve the existing location.
      }
    }
    const patch = overlayCodec.preferencesPatch(record, packedLocation, nowIso())
    const result = await runOne(this.db, q.patchSessionPreferences(record.bookId, JSON.stringify(patch), nowIso()))
    return result.changes > 0
  }

  /**
   * Spec 020-7 (T036): Desktop's `getTranslationSource` — the source language the user last chose by hand for this book
   * (spec 011), from `reading_state_json.translationSourceLang`; a value that is not (or no longer) a catalogue code reads
   * as `null`. Audiobooks are refused.
   */
  async getTranslationSource(bookId: string): Promise<{ ok: true; lang: string | null } | { ok: false; code: 'invalid_request' | 'not_found' }> {
    const id = bookId.trim()
    if (!id) return { ok: false, code: 'invalid_request' }
    const row = await queryOne<{ file_format: string; code: unknown }>(this.db, q.selectTranslationSource(id))
    if (!row) return { ok: false, code: 'not_found' }
    if (isAudioFormat(row.file_format)) return { ok: false, code: 'invalid_request' }
    const lang = typeof row.code === 'string' && findTranslationLanguage(row.code) ? row.code : null
    return { ok: true, lang }
  }

  /**
   * Spec 020-7 (T036): Desktop's `setTranslationSource` — remember (a catalogue code) or forget (`null`) with one
   * `json_patch`; no other reading-state key changes. Anything else is refused and nothing is written.
   */
  async setTranslationSource(bookId: string, lang: string | null): Promise<{ ok: true } | { ok: false; code: 'invalid_request' | 'not_found' }> {
    const id = bookId.trim()
    if (!id) return { ok: false, code: 'invalid_request' }
    if (lang !== null && !findTranslationLanguage(lang)) return { ok: false, code: 'invalid_request' }
    const row = await queryOne<{ file_format: string }>(this.db, q.selectTranslationSource(id))
    if (!row) return { ok: false, code: 'not_found' }
    if (isAudioFormat(row.file_format)) return { ok: false, code: 'invalid_request' }
    await runOne(this.db, q.patchTranslationSource(id, JSON.stringify({ translationSourceLang: lang })))
    return { ok: true }
  }

  /** Spec 022: Desktop's `getAudioProgress` — the listening progress of an AUDIO book, else undefined. */
  async getAudioProgress(bookId: string): Promise<AudioProgress | undefined> {
    const id = bookId.trim()
    if (!id) return undefined
    const row = await queryOne<{ file_format: string; reading_state_json: string }>(this.db, q.selectFormatAndReadingState(id))
    if (!row || !isAudioFormat(row.file_format)) return undefined
    return parseAudioProgress(parseReadingState(row.reading_state_json))
  }

  /**
   * Spec 022: Desktop's `saveAudioProgress` — a `json_patch` of `audioProgress` + `percent` (core `audioProgressPatch`),
   * restricted to audio books in SQL itself. Spec 026, Desktop's rule: a multi-chapter audiobook needs a `trackId` of THIS
   * book, a single-file one must not carry one.
   */
  async saveAudioProgress(bookId: string, input: AudioProgressInput): Promise<boolean> {
    const id = bookId.trim()
    if (!id) return false
    const multi = (await queryOne(this.db, libraryStatements.selectHasAudioChapters(id))) !== undefined
    if (multi) {
      if (!input.trackId) return false
      if ((await queryOne(this.db, q.selectChapterOfBook(input.trackId, id))) === undefined) return false
    } else if (input.trackId !== undefined) {
      return false
    }
    const now = nowIso()
    const result = await runOne(this.db, q.updateAudioProgress(id, JSON.stringify(audioProgressPatch(input, now)), now))
    return result.changes > 0
  }

  /**
   * Spec 026 (US4): audiobook Notes (`reading_state_json.audioBookmarks`) — Desktop's `SqliteAudioStore` rules from core
   * `audioCodec`: single-file Notes carry no `trackId`; a multi-chapter book's Notes each name a chapter of THIS book.
   * A read failure throws (the player then shows Notes as unavailable, never an empty list a save could write back).
   */
  async getAudioBookmarks(bookId: string): Promise<AudioBookmark[]> {
    const id = bookId.trim()
    if (!id) return []
    const row = await queryOne<{ file_format: string; reading_state_json: string }>(this.db, audioStatements.selectFormatAndReadingState(id))
    if (!row || !isAudioFormat(row.file_format)) return []
    return audioCodec.readAudioBookmarks(row.reading_state_json, await this.ownedTrackIds(id))
  }

  /**
   * Replace the Notes list (re-validated here; refused whole when invalid). The caller runs it in the bridge's write
   * queue, so no other write lands between the read of the stored list and the `json_patch`.
   */
  async saveAudioBookmarks(bookId: string, bookmarks: unknown): Promise<boolean> {
    const id = bookId.trim()
    if (!id) return false
    const row = await queryOne<{ file_format: string; reading_state_json: string }>(this.db, audioStatements.selectFormatAndReadingState(id))
    if (!row || !isAudioFormat(row.file_format)) return false
    const list = audioCodec.planAudioBookmarksSave(row.reading_state_json, bookmarks, await this.ownedTrackIds(id))
    if (!list) return false
    const result = await runOne(this.db, audioStatements.patchAudioBookmarks(id, JSON.stringify({ audioBookmarks: list }), nowIso()))
    return result.changes > 0
  }

  /** The chapter ids of a multi-chapter audiobook, or null for a single-file one. */
  private async ownedTrackIds(bookId: string): Promise<Set<string> | null> {
    const rows = await queryAll<{ id: string }>(this.db, audioStatements.selectChapterIdsOfBook(bookId))
    return rows.length > 0 ? new Set(rows.map((r) => r.id)) : null
  }

  async listBookmarks(bookId: string): Promise<BookmarkRecord[]> {
    const id = bookId.trim()
    if (!id) return []
    const rows = await queryAll<NoteRow>(this.db, q.selectBookmarks(id))
    return rows.map(overlayCodec.bookmarkFromRow).filter((b): b is BookmarkRecord => b !== undefined)
  }

  async saveBookmark(input: SaveBookmarkInput): Promise<BookmarkRecord> {
    const bookId = input.bookId.trim()
    if (!bookId) throw new OverlayValidationError('saveBookmark requires a bookId')
    try {
      Location.parse(JSON.stringify(input.locator))
    } catch {
      throw new OverlayValidationError('the bookmark locator is not a valid Location')
    }
    const now = nowIso()
    const existingId = input.id?.trim()
    const id = existingId || newId()
    const createdAt = input.createdAt?.trim() || (existingId ? await this.createdAtOf(existingId, bookId) : undefined) || now
    const label = input.label?.trim() || undefined
    const excerpt = input.excerpt?.trim() || undefined
    const noteJson = overlayCodec.buildBookmarkNoteJson({ locator: input.locator, label, excerpt, createdAt, modifiedAt: now })
    const result = await runOne(this.db, q.upsertBookmark(id, bookId, noteJson, createdAt, now))
    if (result.changes === 0) throw new Error(`saveBookmark: note ${id} exists but is not a bookmark`)
    return { id, bookId, locator: input.locator, label, excerpt, createdAt }
  }

  async deleteBookmark(bookId: string, id: string): Promise<boolean> {
    const book = bookId.trim()
    const noteId = id.trim()
    if (!book || !noteId) return false
    const result = await runOne(this.db, q.deleteBookmark(noteId, book))
    return result.changes > 0
  }

  async listHighlights(bookId: string): Promise<HighlightRecord[]> {
    const id = bookId.trim()
    if (!id) return []
    const rows = await queryAll<NoteRow>(this.db, q.selectHighlights(id))
    return rows.map(overlayCodec.highlightFromRow).filter((h): h is HighlightRecord => h !== undefined)
  }

  async saveHighlight(input: SaveHighlightInput): Promise<HighlightRecord> {
    validateHighlightInput(input)
    const bookId = input.bookId.trim()
    const now = nowIso()
    const existingId = input.id?.trim()
    const id = existingId || newId()
    const createdAt = input.createdAt?.trim() || (existingId ? await this.createdAtOf(existingId, bookId) : undefined) || now
    const colorHex = input.colorHex.trim()
    const note = input.styleKind === 'typewriter' ? input.note : input.note?.trim() || undefined
    const noteJson = overlayCodec.buildHighlightNoteJson({
      locator: input.locator,
      styleKind: input.styleKind,
      colorHex,
      note,
      tags: input.tags,
      selectionText: input.selectionText,
      pdfAnnotation: input.pdfAnnotation,
      txtAnnotation: input.txtAnnotation,
      mdAnnotation: input.mdAnnotation,
      createdAt,
      modifiedAt: now,
    })
    const result = await runOne(this.db, q.upsertHighlight(id, bookId, noteJson, createdAt, now))
    if (result.changes === 0) throw new Error(`saveHighlight: note ${id} exists but is not an annotation`)
    return {
      id,
      bookId,
      locator: input.locator,
      styleKind: input.styleKind,
      colorHex,
      note,
      tags: input.tags ?? [],
      selectionText: input.selectionText,
      pdfAnnotation: input.pdfAnnotation,
      txtAnnotation: input.txtAnnotation,
      mdAnnotation: input.mdAnnotation,
      createdAt,
      updatedAt: now,
    }
  }

  async deleteHighlight(bookId: string, id: string): Promise<boolean> {
    const book = bookId.trim()
    const noteId = id.trim()
    if (!book || !noteId) return false
    const result = await runOne(this.db, q.deleteHighlight(noteId, book))
    return result.changes > 0
  }

  // ── PDF freehand Ink (spec 020-3; Desktop's `SqliteOverlayStore` methods, async) ─────────────────────────────────

  async listInk(bookId: string): Promise<PdfInkRecord[]> {
    const id = bookId.trim()
    if (!id) return []
    const rows = await queryAll<NoteRow>(this.db, q.selectInk(id))
    return rows.map(overlayCodec.inkFromRow).filter((r): r is PdfInkRecord => r !== undefined)
  }

  /** Insert or update one stroke. Null when `id` belongs to a row that is not an Ink stroke (never converted). */
  async saveInk(input: {
    id?: string
    bookId: string
    locator: NoteLocator
    colorHex: string
    opacity: number
    ink: PdfInkStroke
    createdAt?: string
  }): Promise<PdfInkRecord | null> {
    const bookId = input.bookId.trim()
    if (!bookId) return null
    const now = nowIso()
    const existingId = input.id?.trim()
    const id = existingId || newId()
    const createdAt = input.createdAt?.trim() || (existingId ? await this.createdAtOf(existingId, bookId) : undefined) || now
    // The upsert's guard keeps another kind of row (highlight, bookmark) from being converted into a stroke.
    const noteJson = overlayCodec.buildInkNoteJson({ locator: input.locator, colorHex: input.colorHex, opacity: input.opacity, ink: input.ink, createdAt, modifiedAt: now })
    const result = await runOne(this.db, q.upsertInk(id, bookId, noteJson, createdAt, now))
    if (result.changes === 0) return null
    return { id, bookId, locator: input.locator, colorHex: input.colorHex, opacity: input.opacity, ink: input.ink, createdAt, updatedAt: now }
  }

  async deleteInk(bookId: string, id: string): Promise<boolean> {
    const book = bookId.trim()
    const noteId = id.trim()
    if (!book || !noteId) return false
    const result = await runOne(this.db, q.deleteInk(noteId, book))
    return result.changes > 0
  }

  /**
   * TXT marks of one book, written all or nothing (spec 019 FR-015a; `contracts/mobile-txt-commit.md`): every upsert
   * (insert or rewrite) and every delete in ONE host transaction. The caller (`txt.commit`) has validated the rows
   * against the book's text; here every id must be new or already a TXT mark of THIS book, else nothing is written.
   */
  async commitTxtAnnotations(bookId: string, upserts: readonly SaveHighlightInput[], deletedIds: readonly string[]): Promise<void> {
    await this.commitTxtRevision({ bookId, upserts, deletedIds })
  }

  /**
   * Spec 020-9 (FR-021a, research R2): a TXT commit — the book's new revision row (`txt_documents`, when the text
   * changed) AND the marks it changes, in ONE host transaction: never one without the other. The caller (`txt.commit`)
   * has written the revision's copy file first and validated the marks against the NEW text; the ownership rule of
   * `commitTxtAnnotations` applies to every id. Without `document` it is a marks-only commit at the current revision.
   */
  /** Spec 020-9: the book's committed edited-copy row (`txt_documents`), if it was ever edited. */
  async getTxtDocument(bookId: string): Promise<txtCodec.TxtDocumentRow | undefined> {
    const row = await queryOne<txtCodec.TxtDocumentSqlRow>(this.db, txtStatements.selectTxtDocument(bookId))
    return row ? txtCodec.txtDocumentFromRow(row) : undefined
  }

  async commitTxtRevision(input: {
    bookId: string
    document?: txtCodec.TxtDocumentValues
    upserts: readonly SaveHighlightInput[]
    deletedIds: readonly string[]
  }): Promise<void> {
    const { upserts, deletedIds, document } = input
    const book = input.bookId.trim()
    if (!book) throw new OverlayValidationError('commitTxtRevision requires a bookId')
    if (document) validateTxtDocument(document)
    for (const id of [...upserts.map((u) => u.id?.trim() ?? ''), ...deletedIds.map((d) => d.trim())]) {
      if (!id) throw new OverlayValidationError('every TXT mark needs an id')
      const row = await queryOne<{ book_id: string; is_txt: number | null }>(this.db, {
        sql: "SELECT book_id, json_extract(note_json, '$.txtAnnotation') IS NOT NULL AS is_txt FROM notes WHERE id = ?",
        params: [id],
      })
      if (row && (row.book_id !== book || !row.is_txt)) throw new OverlayValidationError(`note ${id} is not a TXT mark of this book`)
    }
    const now = nowIso()
    const statements: SqlStatement[] = document ? [txtStatements.upsertTxtDocument(book, document, now)] : []
    for (const input of upserts) {
      validateHighlightInput({ ...input, bookId: book })
      if (!input.txtAnnotation) throw new OverlayValidationError('a TXT mark needs its range')
      const id = input.id!.trim()
      const createdAt = input.createdAt?.trim() || (await this.createdAtOf(id, book)) || now
      const noteJson = overlayCodec.buildHighlightNoteJson({
        locator: input.locator,
        styleKind: input.styleKind,
        colorHex: input.colorHex.trim(),
        note: input.note?.trim() || undefined,
        tags: input.tags,
        selectionText: input.selectionText,
        txtAnnotation: input.txtAnnotation,
        createdAt,
        modifiedAt: now,
      })
      statements.push(q.upsertHighlight(id, book, noteJson, createdAt, now))
    }
    for (const id of deletedIds) statements.push(q.deleteHighlight(id.trim(), book))
    if (statements.length === 0) return
    await this.db.transaction(statements)
  }

  /** An update keeps the row's first creation time; only an insert dates it. */
  private async createdAtOf(id: string, bookId: string): Promise<string | undefined> {
    return (await queryOne<{ created_at: string }>(this.db, q.selectNoteCreatedAt(id, bookId)))?.created_at
  }
}
