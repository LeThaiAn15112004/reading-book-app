/**
 * Spec 026 (US3): the phone's import stage of an audiobook ZIP — Desktop's `createZipAudiobookImporter` over host calls.
 *
 *   - ONE chosen track: unpacked into `staging/{id}/file` and handed to the ordinary single-file import (FR-019): its own
 *     duplicate check, details, embedded cover and one row; the ZIP's cover is not applied (as on Desktop).
 *   - TWO or more: the host unpacks, checks, hashes and plays each chapter into `books/{bookId}/tracks/` behind a `.partial`
 *     marker (`zip.extractEntries`); the book fingerprint is core `audiobookParentSha256` of the ordered chapter hashes; the
 *     chosen cover is drawn to PNG; the book row and every chapter row are written in ONE transaction
 *     (`persistImportedAudiobook`); then the marker goes (`zip.finishBook`). Any failure or cancel before the write rolls
 *     the folder and cover back (`zip.abortBook`); a crash leaves a `.partial` folder the start-up sweep removes.
 *
 * Cancel is honoured until the database write ("saving" is not cancellable, as Desktop).
 */
import {
  Book,
  archiveBasename,
  archiveExtension,
  audioFormatFromExtension,
  audiobookParentSha256,
  chapterFileName,
  sniffImageMime,
  type AudioChapterRecord,
  type ZipEntryRecord,
} from '@core'
import { getT } from '@app/i18n'
import type { ImportableExtension } from '../host/file-service'
import type { ZipProgressPayload, ZipTrackResult } from '../host/zip-service'
import { bookCoverPath, bookTrackPath } from '../stores/library-store'
import type { BridgeContext } from './context'
import { HostCallError } from './host-client'
import { imageToCoverPng } from './import-audio'
import type { PhoneImportGroup } from './import'
import { entryArgOf, zipFailure, type ZipImportGroupOptions } from './zip-import'

type Importer = NonNullable<ZipImportGroupOptions['importer']>
type ImportRequest = Parameters<Importer>[0]
type ImportOutcome = Awaited<ReturnType<Importer>>

/** Core `ZIP_IMPORT_LIMITS.maxCoverBytes`. */
const MAX_COVER_BYTES = 10 * 1024 * 1024

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

const isUniqueViolation = (error: unknown) => /UNIQUE constraint failed/i.test(error instanceof Error ? error.message : String(error))

/** The display title of a chapter: its file name without the extension (the phone reads no tags here). */
function chapterTitle(path: string, index: number): string {
  const name = archiveBasename(path)
  const dot = name.lastIndexOf('.')
  return (dot > 0 ? name.slice(0, dot) : name).trim() || `Chapter ${index + 1}`
}

/** The book title: the ZIP's name without `.zip` (Desktop rule). */
export function titleOfArchive(archiveName: string): string {
  return archiveName.replace(/\.zip$/i, '').trim() || 'Audiobook'
}

export function createZipAudiobookImporter(
  ctx: Pick<BridgeContext, 'client' | 'library' | 'newId' | 'writes'>,
  importGroup: Pick<PhoneImportGroup, 'importStaged'>,
): Importer {
  const t = () => getT()
  const cancelled = (): ImportOutcome => zipFailure('cancelled', t()('main.messages.import.cancelled'))
  const call = <T>(method: string, args: Record<string, unknown>) => ctx.client.call<T>('zip', method, args, { timeoutMs: 0 })
  const abortBook = (bookId: string) => call('abortBook', { bookId }).catch(() => undefined)

  async function importOneTrack(request: ImportRequest): Promise<ImportOutcome> {
    const { entry } = request.chapters[0]!
    const extension = archiveExtension(entry.path) as ImportableExtension
    let staged: { stagingId: string; size: number }
    request.onProgress({ stage: 'extracting', done: 0, total: 1, name: archiveBasename(entry.path) })
    try {
      staged = await call('extractToStaging', { sessionId: request.session.id, entry: entryArgOf(entry) })
    } catch (error) {
      return hostFailure(error, entry)
    }
    if (request.signal.aborted) {
      void ctx.client.call('files', 'discardStaged', { stagingId: staged.stagingId }).catch(() => undefined)
      return cancelled()
    }
    request.onProgress({ stage: 'saving', done: 1, total: 1 })
    const result = await importGroup.importStaged({ stagingId: staged.stagingId, name: archiveBasename(entry.path), size: staged.size, extension })
    if (result.ok && result.bookId) return { ok: true, bookId: result.bookId }
    if (result.errorCode === 'duplicate') return zipFailure('duplicate', t()('main.messages.zip.duplicate'), result.bookId ?? undefined)
    if (result.errorCode === 'cancelled') return cancelled()
    return zipFailure('import_failed', result.errorMessage ?? t()('main.messages.zip.fileImportFailed'))
  }

  function hostFailure(error: unknown, failedEntry: ZipEntryRecord | undefined): ImportOutcome {
    const code = error instanceof HostCallError ? error.code : ''
    const name = failedEntry ? archiveBasename(failedEntry.path) : ''
    if (code === 'CANCELLED') return cancelled()
    if (code === 'NO_SPACE') return zipFailure('insufficient_space', t()('main.messages.zip.noSpace'))
    if (code === 'NOT_PLAYABLE') return zipFailure('invalid_track', `“${name}”: ${t()('main.messages.zip.notPlayable')}`)
    if (code === 'INTEGRITY') return zipFailure('invalid_track', `“${name}”: ${t()('main.messages.zip.entryDamaged')}`)
    if (code === 'NOT_FOUND') return zipFailure('archive_changed', t()('main.messages.zip.changed'))
    return zipFailure('import_failed', t()('main.messages.zip.importFailed'))
  }

  /** The chosen cover as the book's PNG; false when there is none or it cannot be drawn (the import goes on without). */
  async function writeCover(request: ImportRequest, bookId: string): Promise<boolean> {
    const cover = request.cover?.entry
    if (!cover || cover.size === 0 || cover.size > MAX_COVER_BYTES) return false
    try {
      const { base64 } = await call<{ base64: string }>('readEntryHead', { sessionId: request.session.id, entry: entryArgOf(cover), limit: cover.size })
      const bytes = base64ToBytes(base64)
      const mime = sniffImageMime(bytes)
      if (!mime) return false
      const png = await imageToCoverPng(bytes, mime)
      if (!png) return false
      await ctx.client.call('files', 'writeCover', { bookId, base64: bytesToBase64(png) })
      return true
    } catch {
      return false
    }
  }

  async function importChapters(request: ImportRequest): Promise<ImportOutcome> {
    const { session, signal } = request
    const bookId = ctx.newId().toLowerCase()
    const planned = request.chapters.map(({ entry }, position) => {
      const id = ctx.newId().toLowerCase()
      const format = audioFormatFromExtension(archiveExtension(entry.path)) ?? 'mp3'
      return { id, position, entry, format, fileName: chapterFileName(position, id, format) }
    })
    let started = 0
    const offProgress = ctx.client.onEvent('zipProgress', (raw) => {
      const p = raw as ZipProgressPayload
      if (p?.sessionId !== session.id) return
      started = Math.min(p.done, planned.length - 1)
      request.onProgress({ stage: 'extracting', done: p.done, total: p.total, name: archiveBasename(planned[started]!.entry.path) })
    })
    const onAbort = () => void call('cancel', { sessionId: session.id }).catch(() => undefined)
    signal.addEventListener('abort', onAbort)

    let tracks: ZipTrackResult[]
    try {
      ;({ tracks } = await call<{ tracks: ZipTrackResult[] }>('extractEntries', {
        sessionId: session.id,
        bookId,
        entries: planned.map((p) => ({ entry: entryArgOf(p.entry), fileName: p.fileName })),
      }))
    } catch (error) {
      if (signal.aborted) return cancelled()
      const at = error instanceof HostCallError && /track (\d+)/.exec(error.message)
      return hostFailure(error, planned[at ? Number(at[1]) : started]?.entry)
    } finally {
      offProgress()
      signal.removeEventListener('abort', onAbort)
    }
    if (signal.aborted) {
      await abortBook(bookId)
      return cancelled()
    }

    const sha256 = audiobookParentSha256(tracks.map((track) => track.sha256))
    const existing = await ctx.library.findBySha256(sha256)
    if (existing) {
      await abortBook(bookId)
      return zipFailure('duplicate', t()('main.messages.zip.duplicate'), existing.id)
    }
    const hasCover = await writeCover(request, bookId)
    if (signal.aborted) {
      await abortBook(bookId)
      return cancelled()
    }

    request.onProgress({ stage: 'saving', done: planned.length, total: planned.length })
    const chapters: AudioChapterRecord[] = planned.map((p, i) => ({
      id: p.id,
      bookId,
      position: p.position,
      title: chapterTitle(p.entry.path, i),
      fileName: p.fileName,
      sourcePath: p.entry.path,
      fileFormat: p.format,
      sizeBytes: tracks[i]!.size,
      sha256: tracks[i]!.sha256,
      durationSeconds: tracks[i]!.durationSeconds,
    }))
    const now = new Date().toISOString()
    const book = new Book({
      id: bookId,
      title: titleOfArchive(session.preview.archiveName),
      filePath: bookTrackPath(bookId, chapters[0]!.fileName),
      format: chapters[0]!.fileFormat as Book['format'],
      sha256,
      fileSizeBytes: chapters.reduce((n, c) => n + c.sizeBytes, 0),
      coverPath: hasCover ? bookCoverPath(bookId) : undefined,
      addedAt: now,
      updatedAt: now,
    })
    try {
      await ctx.writes.run(() => ctx.library.persistImportedAudiobook(book, chapters))
    } catch (error) {
      await abortBook(bookId)
      if (isUniqueViolation(error)) {
        const other = await ctx.library.findBySha256(sha256)
        if (other) return zipFailure('duplicate', t()('main.messages.zip.duplicate'), other.id)
      }
      return zipFailure('import_failed', t()('main.messages.zip.saveFailed'))
    }
    // The rows exist: the folder is a library book now. A marker left by a failed call is harmless (the sweep keeps
    // every folder that has a row).
    await call('finishBook', { bookId }).catch(() => undefined)
    return { ok: true, bookId }
  }

  return async (request) => {
    if (request.signal.aborted) return cancelled()
    return request.chapters.length === 1 ? importOneTrack(request) : importChapters(request)
  }
}
