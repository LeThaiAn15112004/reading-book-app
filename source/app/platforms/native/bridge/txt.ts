/**
 * The phone's TXT group (spec 008 T061; spec 020-9, `specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md`,
 * which supersedes spec 019's marks-only `mobile-txt-commit.md`).
 *
 * `txt.open` answers the book's current text: the app's edited copy (`books/{id}/edits/r{n}.txt`, host `txtCopies.*`)
 * when the book has a `txt_documents` row and the copy's SHA-256 is the row's, else the decoded original (decoded
 * exactly as Desktop's Main does — `txt-codec.ts` lives in Electron Main and cannot be imported: R7 — with the notice
 * `working_copy_lost` when a row exists). `editable` follows the phone's limit `PHONE_TXT_EDIT_MAX_CHARS`. The book file
 * is an app copy on the phone, so there is never a `source_changed`. The bridge keeps a session per book, as Main does.
 *
 * `txt.commit` mirrors Main's `txt-document-service.ts` inside `ctx.writes.run`: shape → book → session CAS →
 * every mark checked against the NEW text (same core checks as Main) → the copy written first → ONE host transaction
 * (`commitTxtRevision`: revision row + marks) → older copies pruned and the book's index reset. A failure after the
 * copy was written removes it: the row, the marks and the previous copy stay as they were.
 */
import {
  PHONE_TXT_EDIT_MAX_CHARS,
  TXT_EDIT_MAX_CHARS,
  TXT_MAX_FILE_BYTES,
  detectTxtBom,
  isConsistentTxtHighlight,
  isValidTxtRange,
  normalizeTxtText,
  parseTxtAnnotationRef,
  quoteMatchesText,
  type SaveHighlightInput,
} from '@core'
import { getT } from '@app/i18n'
import { MOBILE_TEXT_MARK_KINDS, OverlayValidationError } from '../stores/overlay-store'
import { resetBookIndex } from './book-index'
import { idOf, type BridgeContext } from './context'
import { parseLocatorRef, parseSelectionTextRef, toHighlightDto } from './dto'
import { HostCallError } from './host-client'

type Txt = Window['api']['txt']
type TxtOpenResult = Awaited<ReturnType<Txt['open']>>
type TxtOpenNotice = NonNullable<TxtOpenResult['notices']>[number]
type TxtCommitInput = Parameters<Txt['commit']>[0]
type TxtCommitResult = Awaited<ReturnType<Txt['commit']>>
type UpsertDto = TxtCommitInput['upserts'][number]

/** Desktop Main's limits for one commit (`txt-document-service.ts`). */
const MAX_UPSERTS = 20_000
const MAX_DELETES = 20_000
const MAX_ID_LENGTH = 128
const ID_RE = /^[A-Za-z0-9_-]+$/
const MAX_NOTE_LENGTH = 10_000
const MAX_TAGS = 100

const commitFailure = (errorCode: NonNullable<TxtCommitResult['errorCode']>, errorMessage: string): TxtCommitResult => ({
  ok: false,
  errorCode,
  errorMessage,
})

const validId = (id: unknown): id is string => typeof id === 'string' && !!id && id.length <= MAX_ID_LENGTH && ID_RE.test(id)

/** One mark of a commit against the text it belongs to, in the store's shape; null when anything about it is off. */
function validateUpsert(bookId: string, raw: unknown, text: string): SaveHighlightInput | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Partial<UpsertDto>
  if (!validId(row.id)) return null
  if (typeof row.styleKind !== 'string' || !MOBILE_TEXT_MARK_KINDS.includes(row.styleKind)) return null
  if (typeof row.colorHex !== 'string' || !row.colorHex.trim() || row.colorHex.length > 32) return null
  if (row.note !== undefined && (typeof row.note !== 'string' || row.note.length > MAX_NOTE_LENGTH)) return null
  if (row.tags !== undefined) {
    if (!Array.isArray(row.tags) || row.tags.length > MAX_TAGS) return null
    if (row.tags.some((tag) => typeof tag !== 'string' || tag.length > 200)) return null
  }
  if (row.createdAt !== undefined && typeof row.createdAt !== 'string') return null
  const annotation = parseTxtAnnotationRef(row.txtAnnotationRef)
  if (!annotation) return null
  const locator = parseLocatorRef(row.locatorRef)
  if (!locator || !isConsistentTxtHighlight(locator, annotation)) return null
  if (!isValidTxtRange(annotation.startOffset, annotation.endOffset, text)) return null
  const selectionText = parseSelectionTextRef(row.selectionTextRef)
  if (row.selectionTextRef !== undefined && !selectionText) return null
  if (!quoteMatchesText(text, { id: row.id, ...annotation }, selectionText?.highlight)) return null
  return {
    id: row.id,
    bookId,
    locator,
    styleKind: row.styleKind,
    colorHex: row.colorHex.trim(),
    note: row.note?.trim() || undefined,
    tags: row.tags,
    selectionText,
    txtAnnotation: annotation,
    createdAt: row.createdAt?.trim() || undefined,
  }
}

export interface DecodedTxt {
  text: string
  encoding: string
  legacy: boolean
}

export function guessUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const sample = Math.min(bytes.length, 4096) & ~1
  if (sample < 4) return null
  let evenZeros = 0
  let oddZeros = 0
  for (let i = 0; i < sample; i += 2) {
    if (bytes[i] === 0) evenZeros++
    if (bytes[i + 1] === 0) oddZeros++
  }
  const pairs = sample / 2
  if (oddZeros > pairs * 0.4 && evenZeros < pairs * 0.05) return 'utf-16le'
  if (evenZeros > pairs * 0.4 && oddZeros < pairs * 0.05) return 'utf-16be'
  return null
}

/** Same decision as Desktop's `decodeTxtBytes`: BOM, then UTF-16 by shape, then strict UTF-8, else Windows-1252. */
export function decodeTxtBytes(bytes: Uint8Array): DecodedTxt {
  const bom = detectTxtBom(bytes)
  if (bom) return { text: normalizeTxtText(new TextDecoder(bom.encoding).decode(bytes.subarray(bom.length))), encoding: bom.encoding, legacy: false }
  const utf16 = guessUtf16(bytes)
  if (utf16) return { text: normalizeTxtText(new TextDecoder(utf16).decode(bytes)), encoding: utf16, legacy: false }
  try {
    return { text: normalizeTxtText(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), encoding: 'utf-8', legacy: false }
  } catch {
    return { text: normalizeTxtText(new TextDecoder('windows-1252').decode(bytes)), encoding: 'windows-1252', legacy: true }
  }
}

/**
 * The book's edited copy as `txt.open` would use it: the `txt_documents` row (if any) and the copy's text when the copy
 * exists and its SHA-256 is the row's (`text: null` otherwise — missing, changed, unreadable). Shared with the phone
 * indexer (`book-index.ts`), so search and word count read the same text the reader shows.
 */
export async function readTxtEditedCopy(
  ctx: Pick<BridgeContext, 'client' | 'overlay'>,
  bookId: string,
): Promise<{ row: Awaited<ReturnType<BridgeContext['overlay']['getTxtDocument']>>; text: string | null }> {
  const row = await ctx.overlay.getTxtDocument(bookId)
  if (!row) return { row, text: null }
  try {
    const copy = await ctx.client.call<{ text: string; sha256: string } | null>('txtCopies', 'read', { bookId, revision: row.revision })
    return { row, text: copy && copy.sha256 === row.contentSha256 ? copy.text : null }
  } catch (error) {
    console.warn('[bridge] reading the edited TXT copy failed', error)
    return { row, text: null }
  }
}

export function createTxtGroup(ctx: BridgeContext): Txt {
  const fail = (bookId: string, errorCode: NonNullable<TxtOpenResult['errorCode']>, errorMessage: string): TxtOpenResult => ({ ok: false, bookId, errorCode, errorMessage })
  const sessions = ctx.txtSessions

  async function readOriginal(bookId: string): Promise<DecodedTxt | TxtOpenResult> {
    const t = getT()
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await ctx.content.read(bookId))
    } catch (error) {
      const code = error instanceof HostCallError ? error.code : ''
      if (code === 'NOT_FOUND') return fail(bookId, 'missing_file', t('main.messages.common.bookFileMissing'))
      if (code === 'BOOK_TOO_LARGE_FOR_DEV') return fail(bookId, 'too_large', t('main.messages.import.tooLargeForDev'))
      return fail(bookId, 'read_failed', t('main.messages.common.readFailed'))
    }
    if (bytes.length > TXT_MAX_FILE_BYTES) return fail(bookId, 'too_large', t('main.messages.txt.tooLarge'))
    return decodeTxtBytes(bytes)
  }

  async function commitNow(inputRaw: unknown): Promise<TxtCommitResult> {
    const t = getT()
    // 1. Shape, as the computer.
    if (!inputRaw || typeof inputRaw !== 'object') return commitFailure('invalid', t('main.messages.common.invalidRequest'))
    const input = inputRaw as Partial<TxtCommitInput>
    const bookId = idOf(input.bookId)
    if (!bookId) return commitFailure('not_found', t('main.messages.common.bookNotFound'))
    if (!Number.isSafeInteger(input.baseRevision) || (input.baseRevision as number) < 0) {
      return commitFailure('invalid', t('main.messages.common.invalidRequest'))
    }
    const baseRevision = input.baseRevision as number
    if (input.text !== undefined && typeof input.text !== 'string') return commitFailure('invalid', t('main.messages.common.invalidRequest'))
    if (!Array.isArray(input.upserts) || input.upserts.length > MAX_UPSERTS) return commitFailure('invalid', t('main.messages.common.invalidRequest'))
    if (!Array.isArray(input.deletedIds) || input.deletedIds.length > MAX_DELETES || !input.deletedIds.every(validId)) {
      return commitFailure('invalid', t('main.messages.common.invalidRequest'))
    }
    if (input.text !== undefined && input.text.length > TXT_EDIT_MAX_CHARS) return commitFailure('too_large', t('main.messages.txt.tooLargeToSave'))

    // 2. A TXT book of the library.
    const book = await ctx.library.findById(bookId)
    if (!book || book.format !== 'txt') return commitFailure('not_found', t('main.messages.common.bookNotFound'))

    // 3. The session `open` set, at the revision the renderer edited.
    const session = sessions.get(bookId)
    if (!session) return commitFailure('conflict', t('main.messages.txt.notOpen'))
    if (session.revision !== baseRevision) return commitFailure('conflict', t('main.messages.txt.changed'))

    // 4. Every mark against the text it will belong to.
    const textChanged = input.text !== undefined && input.text !== session.text
    const nextText = textChanged ? (input.text as string) : session.text
    const upserts: SaveHighlightInput[] = []
    for (const raw of input.upserts) {
      const row = validateUpsert(bookId, raw, nextText)
      if (!row) return commitFailure('invalid', t('main.messages.txt.annotationMismatch'))
      upserts.push(row)
    }

    // 5. The new revision's copy first: until the transaction below it is just a stray file.
    const nextRevision = textChanged ? session.revision + 1 : session.revision
    let contentSha256: string | undefined
    if (textChanged) {
      try {
        const written = await ctx.client.call<{ sha256: string; bytes: number }>('txtCopies', 'write', { bookId, revision: nextRevision, text: nextText })
        contentSha256 = written.sha256
      } catch (error) {
        const code = error instanceof HostCallError ? error.code : ''
        if (code === 'TOO_LARGE') return commitFailure('too_large', t('main.messages.txt.tooLargeToSave'))
        console.warn('[bridge] writing the edited TXT copy failed', error)
        return commitFailure('write_failed', code === 'NO_SPACE' ? t('reader.phone.edit.noSpace') : t('main.messages.txt.diskSaveFailed'))
      }
    }

    // 6. ONE host transaction: the revision row (when the text changed) and the marks.
    try {
      await ctx.overlay.commitTxtRevision({
        bookId,
        document: textChanged
          ? { revision: nextRevision, contentSha256: contentSha256!, charCount: nextText.length, sourceSha256: session.sourceSha256 }
          : undefined,
        upserts,
        deletedIds: input.deletedIds,
      })
    } catch (error) {
      if (textChanged) {
        await ctx.client.call('txtCopies', 'prune', { bookId, keep: session.revision > 0 ? session.revision : null }).catch(() => {})
      }
      if (error instanceof OverlayValidationError) return commitFailure('invalid', t('main.messages.txt.foreignAnnotation'))
      console.warn('[bridge] the TXT commit transaction failed', error)
      return commitFailure('db_failed', t('main.messages.txt.saveFailed'))
    }

    // 7. The new revision is current: older copies are garbage and the index was built from the old text.
    sessions.set(bookId, { ...session, revision: nextRevision, text: nextText })
    if (textChanged) {
      await ctx.client.call('txtCopies', 'prune', { bookId, keep: nextRevision }).catch((error: unknown) => {
        console.warn('[bridge] pruning old TXT copies failed', error)
      })
      resetBookIndex(ctx.bookIndexer, bookId)
    }
    // 8.
    return { ok: true, revision: nextRevision }
  }

  return {
    async open(bookIdRaw) {
      const t = getT()
      const bookId = idOf(bookIdRaw)
      if (!bookId) return fail('', 'not_found', t('main.messages.common.bookNotFound'))
      const book = await ctx.library.findById(bookId)
      if (!book || book.format !== 'txt') return fail(bookId, 'not_found', t('main.messages.common.bookNotFound'))
      if (book.fileSizeBytes != null && book.fileSizeBytes > TXT_MAX_FILE_BYTES) return fail(bookId, 'too_large', t('main.messages.txt.tooLarge'))

      const notices: TxtOpenNotice[] = []
      const copy = await readTxtEditedCopy(ctx, bookId)
      let text: string
      let encoding = 'utf-8'
      const sourceSha256 = copy.row?.sourceSha256 ?? book.sha256
      if (copy.text !== null) {
        text = copy.text
      } else {
        if (copy.row) notices.push('working_copy_lost')
        const original = await readOriginal(bookId)
        if ('ok' in original) return original
        text = original.text
        encoding = original.encoding
        if (original.legacy) notices.push('legacy_encoding')
      }
      const revision = copy.row?.revision ?? 0
      const highlights = (await ctx.overlay.listHighlights(bookId)).filter((h) => h.txtAnnotation).map(toHighlightDto)
      sessions.set(bookId, { revision, text, sourceSha256 })
      return {
        ok: true,
        bookId,
        text,
        revision,
        editable: text.length <= PHONE_TXT_EDIT_MAX_CHARS,
        edited: copy.text !== null,
        notices,
        encoding,
        highlights,
      }
    },
    commit: (inputRaw) => ctx.writes.run(() => commitNow(inputRaw)),
  }
}
