/**
 * `library.*` (spec 008, T058; `contracts/mobile-bridge.md`). Same validation and results as Desktop's
 * `library.ipc.ts`; the differences are Mobile's storage:
 *   - `openBookContent` fetches the bytes from the local server, or through `files.readChunk` in Expo Go (an audiobook:
 *     only a preflight that its copy exists, spec 022);
 *   - `coverUrl` is built per launch (server) or is a `data:` URL (Expo Go), never stored;
 *   - `removeBook` removes the rows, then the app's copy and cover (FR-017h): every Mobile book is an app copy, and
 *     the original the user picked was never referenced. A file left behind is caught by the startup sweep.
 * Every write runs through the single write queue.
 */
import { getT } from '@app/i18n'
import { checkMdFileSize, describeMdTooLarge, isAudioFormat } from '@core'
import { bytesToBase64 } from '../host/encoding'
import type { BookListItem } from '../stores/library-store'
import { idOf, type BridgeContext } from './context'
import { toSummaryDto, type BookSummaryDto } from './dto'
import { HostCallError } from './host-client'
import { notAvailable, notAvailableResult } from './unavailable'
import { createCoverSourceMethods } from './cover-source'

type Library = Window['api']['library']
type OpenBookContentResult = Awaited<ReturnType<Library['openBookContent']>>

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const COVER_MAX_BYTES = 4 * 1024 * 1024

/** Same limits as Desktop's `library.ipc.ts` (spec 015 contracts/collections-ipc.md). */
const MAX_BULK_BOOK_IDS = 2000
const MAX_SORT_ORDER = 2147483647

function isSortOrder(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SORT_ORDER
}

/** 1–2 000 non-empty strings, trimmed; anything else → undefined (refused). */
function bookIdListOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BULK_BOOK_IDS) return undefined
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) return undefined
    ids.push(item.trim())
  }
  return ids
}

export function createLibraryGroup(ctx: BridgeContext): Library {
  const { library, writes } = ctx

  async function summary(item: BookListItem, chapterCount = 0): Promise<BookSummaryDto> {
    const cover = item.book.coverPath ? await ctx.content.coverUrl(item.book.id, item.book.updatedAt) : undefined
    const dto = toSummaryDto(item, cover)
    // Spec 026: a multi-chapter audiobook says how many chapters it has (Desktop `toSummaryDto`); the UI then offers
    // "Remove audiobook" (`removeAudiobook`) for it.
    return chapterCount > 0 ? { ...dto, chapterCount } : dto
  }

  /** Spec 026: rows, then the book's whole folder and cover; the native player first lets go of it. */
  async function removeRowsAndFiles(bookId: string): Promise<void> {
    ctx.bookIndexer.remove(bookId)
    ctx.txtSessions.delete(bookId)
    await ctx.client.call('audio', 'closeIfBook', { bookId }).catch(() => undefined)
    await library.deleteCascade(bookId)
    try {
      await ctx.client.call('files', 'removeBook', { bookId })
    } catch (error) {
      console.warn('[bridge] removing the book files failed; the startup sweep will remove them', error)
    }
  }

  const fail = (bookId: string, errorCode: NonNullable<OpenBookContentResult['errorCode']>, errorMessage: string): OpenBookContentResult => ({
    ok: false,
    bookId,
    errorCode,
    errorMessage,
  })

  return {
    ...createCoverSourceMethods(ctx),
    async listBooks() {
      const counts = await library.audioChapterCounts()
      return Promise.all((await library.listItems()).map((item) => summary(item, counts.get(item.book.id) ?? 0)))
    },

    async getBook(id) {
      const bookId = idOf(id)
      const item = bookId ? await library.getItem(bookId) : undefined
      return item ? summary(item, (await library.listAudioChapters(item.book.id)).length) : null
    },

    async openBookContent(id) {
      const bookId = idOf(id)
      if (!bookId) return fail('', 'not_found', getT()('main.messages.common.bookNotFound'))
      const book = await library.findById(bookId)
      if (!book) return fail(bookId, 'not_found', getT()('main.messages.common.bookNotFound'))
      // TXT is read through txt.open; nothing is sent here, as on Desktop.
      if (book.format === 'txt') return { ok: true, bookId, format: 'txt', data: new ArrayBuffer(0), byteLength: 0 }
      if (book.format === 'md' && book.fileSizeBytes != null && !checkMdFileSize(book.fileSizeBytes).ok) return fail(bookId, 'too_large', describeMdTooLarge())
      // Spec 022: an audiobook is never read here (the native player streams its copy): a preflight only — the copy must
      // exist — and an empty buffer, as Desktop answers for `mp3` and the other audio formats.
      if (isAudioFormat(book.format)) {
        try {
          // Spec 026: a multi-chapter audiobook has no `books/{id}/file`; its first chapter file must be there instead.
          const chapters = await library.listAudioChapters(bookId)
          if (chapters.length > 0) {
            const first = await ctx.client.call<{ exists: boolean }>('files', 'trackExists', { bookId, fileName: chapters[0]!.fileName })
            if (!first.exists) return fail(bookId, 'missing_file', getT()('main.messages.common.bookFileMissing'))
            return { ok: true, bookId, format: book.format as OpenBookContentResult['format'], data: new ArrayBuffer(0), byteLength: 0 }
          }
          await ctx.content.readRange(bookId, 0, 1)
        } catch (error) {
          const code = error instanceof HostCallError ? error.code : ''
          if (code === 'NOT_FOUND') return fail(bookId, 'missing_file', getT()('main.messages.common.bookFileMissing'))
          return { ...fail(bookId, 'read_failed', getT()('main.messages.common.readFailed')), retryable: code === 'READ_FAILED' }
        }
        return { ok: true, bookId, format: book.format as OpenBookContentResult['format'], data: new ArrayBuffer(0), byteLength: 0 }
      }
      let data: ArrayBuffer
      try {
        data = await ctx.content.read(bookId)
      } catch (error) {
        const code = error instanceof HostCallError ? error.code : ''
        if (code === 'NOT_FOUND') return fail(bookId, 'missing_file', getT()('main.messages.common.bookFileMissing'))
        if (code === 'BOOK_TOO_LARGE_FOR_DEV') return fail(bookId, 'too_large', getT()('main.messages.import.tooLargeForDev'))
        // Spec 017 (R3): the local server can be briefly unreachable right after the app returns to the foreground —
        // a thrown fetch / 5xx / interrupted chunk read is passing, the Reader retries it once.
        return { ...fail(bookId, 'read_failed', getT()('main.messages.common.readFailed')), retryable: code === 'READ_FAILED' }
      }
      if (book.format === 'md' && !checkMdFileSize(data.byteLength).ok) return fail(bookId, 'too_large', describeMdTooLarge())
      return { ok: true, bookId, format: book.format as OpenBookContentResult['format'], data, byteLength: data.byteLength }
    },

    markAsReading: (id) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(await library.findById(bookId))) return { ok: false }
        await library.markAsReading(bookId)
        return { ok: true }
      }),

    restartBook: (id) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(await library.findById(bookId))) return { ok: false }
        await library.restartBook(bookId)
        return { ok: true }
      }),

    markAsCompleted: (id) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(await library.findById(bookId))) return { ok: false }
        await library.setReadingStatus(bookId, 'completed')
        return { ok: true }
      }),

    setFavorite: (id, value) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || typeof value !== 'boolean' || !(await library.findById(bookId))) return { ok: false }
        await library.setFavorite(bookId, value)
        return { ok: true }
      }),

    /** A cover rendered by the UI; refused when the book already has one (Desktop's rule). File first, then row. */
    setGeneratedCover: (id, png) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(png instanceof ArrayBuffer)) return { ok: false }
        const bytes = new Uint8Array(png)
        if (bytes.length <= 8 || bytes.length > COVER_MAX_BYTES || PNG_MAGIC.some((b, i) => bytes[i] !== b)) return { ok: false }
        const book = await library.findById(bookId)
        if (!book || book.coverPath) return { ok: false }
        try {
          await ctx.client.call('files', 'writeCover', { bookId, base64: bytesToBase64(bytes) })
          await library.setCoverPath(bookId)
          // Spec 016 (FR-006): the URL lets the Library patch this one entry.
          const saved = await library.findById(bookId)
          const coverUrl = saved ? await ctx.content.coverUrl(bookId, saved.updatedAt) : undefined
          return coverUrl ? { ok: true, coverUrl } : { ok: false }
        } catch {
          return { ok: false }
        }
      }),

    updateMetadata: (input) =>
      writes.run(async () => {
        const value = (input && typeof input === 'object' ? input : {}) as Partial<Parameters<Library['updateMetadata']>[0]>
        const bookId = idOf(value.id)
        if (!bookId || typeof value.title !== 'string' || !value.title.trim()) return { ok: false }
        const ok = await library.updateLibraryMetadata(bookId, {
          title: value.title,
          description: typeof value.description === 'string' ? value.description : null,
          pageCount: typeof value.pageCount === 'number' ? value.pageCount : null,
          authorNames: typeof value.author === 'string' ? [value.author] : [],
          genreNames: Array.isArray(value.genres) ? value.genres.filter((g): g is string => typeof g === 'string') : [],
        })
        return { ok }
      }),

    removeBook: (id) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(await library.findById(bookId))) return { ok: false }
        // Spec 026: a multi-chapter audiobook goes through `removeAudiobook` (Desktop rule: the UI offers it instead).
        if (await library.hasAudioChapters(bookId)) return { ok: false }
        // Spec 020-5: a running index job for the book is cancelled first; nothing is written for it afterwards.
        ctx.bookIndexer.remove(bookId)
        // Spec 020-9: its TXT session goes too (a later commit is a conflict, never a write for a removed book).
        ctx.txtSessions.delete(bookId)
        // Rows first, in one transaction: a row pointing at no file can then never exist (data-model.md, Removal).
        await library.deleteCascade(bookId)
        try {
          await ctx.client.call('files', 'removeBook', { bookId })
        } catch (error) {
          // The book is gone from the library; its folder is removed by the next startup sweep.
          console.warn('[bridge] removing the book files failed; the startup sweep will remove them', error)
        }
        return { ok: true }
      }),

    async listCollections() {
      return library.listCollections()
    },

    createCollection: (input) =>
      writes.run(async () => {
        const value = (input && typeof input === 'object' ? input : {}) as { name?: unknown; description?: unknown }
        if (typeof value.name !== 'string' || !value.name.trim()) throw new Error('Collection name is required')
        return library.createCollection({ name: value.name, description: typeof value.description === 'string' ? value.description : undefined }, ctx.newId())
      }),

    updateCollection: (collectionId, input) =>
      writes.run(async () => {
        const id = idOf(collectionId)
        const value = (input && typeof input === 'object' ? input : {}) as { name?: unknown; description?: unknown }
        if (!id || typeof value.name !== 'string' || !value.name.trim()) return null
        return (await library.updateCollection(id, { name: value.name, description: typeof value.description === 'string' ? value.description : undefined })) ?? null
      }),

    deleteCollection: (collectionId) =>
      writes.run(async () => {
        const id = idOf(collectionId)
        return { ok: id ? await library.deleteCollection(id) : false }
      }),

    addBookToCollection: (collectionId, bookIdRaw, sortOrder) =>
      writes.run(async () => {
        const id = idOf(collectionId)
        const bookId = idOf(bookIdRaw)
        if (sortOrder !== undefined && !isSortOrder(sortOrder)) return { ok: false }
        if (!id || !bookId || !(await library.collectionExists(id)) || !(await library.findById(bookId))) return { ok: false }
        if (sortOrder === undefined) await library.addBookToCollection(id, bookId)
        else await library.addBookToCollectionAt(id, bookId, sortOrder)
        return { ok: true }
      }),

    addBooksToCollection: (collectionId, bookIdsRaw) =>
      writes.run(async () => {
        const refused = { ok: false, added: [], skipped: [] }
        const id = idOf(collectionId)
        const bookIds = bookIdListOf(bookIdsRaw)
        if (!id || !bookIds || !(await library.collectionExists(id))) return refused
        try {
          return { ok: true, ...(await library.addBooksToCollection(id, bookIds)) }
        } catch {
          return refused
        }
      }),

    removeBookFromCollection: (collectionId, bookIdRaw) =>
      writes.run(async () => {
        const id = idOf(collectionId)
        const bookId = idOf(bookIdRaw)
        if (!id || !bookId) return { ok: false }
        const sortOrder = await library.collectionBookSortOrder(id, bookId)
        if (sortOrder === undefined || !(await library.removeBookFromCollection(id, bookId))) return { ok: false }
        return { ok: true, sortOrder }
      }),

    showInFolder: notAvailable('library.showInFolder'),
    copyFilePath: notAvailable('library.copyFilePath'),
    deleteBookFile: notAvailable('library.deleteBookFile'),
    // Spec 026 (US4): a multi-chapter audiobook — its rows (chapters, Notes and progress with the book row), every chapter
    // file, its folder and cover. Refused for any other book (Desktop rule).
    removeAudiobook: (id) =>
      writes.run(async () => {
        const bookId = idOf(id)
        if (!bookId || !(await library.hasAudioChapters(bookId))) return { ok: false }
        await removeRowsAndFiles(bookId)
        return { ok: true }
      }),
    relinkBook: notAvailableResult('library.relinkBook'),
    checkSignature: notAvailableResult('library.checkSignature'),
  }
}
