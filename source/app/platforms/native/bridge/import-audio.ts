/**
 * Spec 022 (T031, research R2 / R8): the audio branch of the phone import, run after the shared copy + fingerprint.
 *
 *   duplicate? → move into books/{id}/ → probe (it plays here; duration) → details (ranged parser) → accept on the
 *   PARSER's { extension, container, codec } (core `decideAudioFormat`) → cover → Saving (one row)
 *
 * The native probe only proves that the copy plays and gives the duration; it never decides the format. Copy, probe and
 * details reading are cancellable (the job's flag is checked between steps); "Saving" is not (spec 016). ANY refusal or
 * cancel removes the copy and its cover (`files.removeBook`). The probe and the details run OUTSIDE the write queue, so a
 * playing audiobook's progress saves never wait for an import; the duplicate check is repeated inside it, with the row.
 */
import {
  Book,
  audioFormatFromExtension,
  audioFormatLabel,
  decideAudioFormat,
  parseDocumentFormat,
  phoneAudioPlaybackStatus,
  phoneImportableAudioFormats,
  type PhonePlatform,
} from '@core'
import { getT } from '@app/i18n'
import { bytesToBase64 } from '../host/encoding'
import { bookCoverPath, bookFilePath } from '../stores/library-store'
import type { BridgeContext } from './context'
import { HostCallError } from './host-client'

type ImportGroup = Window['api']['import']
type ImportResult = Awaited<ReturnType<ImportGroup['fromFile']>>
type ImportProgressDto = Parameters<Parameters<ImportGroup['onProgress']>[0]>[0]

const COVER_MAX_BYTES = 4 * 1024 * 1024
/** A larger embedded picture is drawn smaller: a Library cover never needs more, and it keeps the PNG under 4 MB. */
const COVER_MAX_SIDE = 1200
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * Development builds also offer formats still `pending` on the phone (so the device verification can run); release
 * builds never do (research R8). Overridable in tests.
 */
let allowPendingFormats: boolean = Boolean(import.meta.env?.DEV)

export function setAllowPendingAudioFormats(value: boolean): void {
  allowPendingFormats = value
}

/**
 * Spec 027 (research R6 / R8): which phone this is and whether audiobooks are switched on here — set once at the host
 * handshake (`bridge/index.ts`). Android: always on; iPhone: `features.iosAudiobooksEnabled` or a development build.
 * The defaults are Android's; the shared UI is not shown before the handshake.
 */
let phonePlatform: PhonePlatform = 'android'
let audiobooksOnPhone = true

export function setPhoneAudioPlatform(next: { platform: PhonePlatform; audiobooks: boolean }): void {
  phonePlatform = next.platform
  audiobooksOnPhone = next.audiobooks
}

/** Whether this phone offers audiobooks at all (spec 027 FR-002). */
export function audiobooksOnThisPhone(): boolean {
  return audiobooksOnPhone
}

/** The audio formats the phone picker offers now: none where audiobooks are off; never AIFF or an `unsupported` one. */
export function phoneAudioImportFormats(): string[] {
  if (!audiobooksOnPhone) return []
  return phoneImportableAudioFormats({ allowPending: allowPendingFormats, platform: phonePlatform })
}

export function isAudioExtension(extension: string): boolean {
  return audioFormatFromExtension(extension) !== undefined && extension !== 'aif' && extension !== 'aiff'
}

const isPng = (data: Uint8Array) => data.length > PNG_MAGIC.length && PNG_MAGIC.every((b, i) => data[i] === b)

export type CoverToPng = (data: Uint8Array, mime: string) => Promise<Uint8Array | null>

/** An embedded picture as PNG: a PNG is kept as is; any other image is drawn into a canvas (WebView only). */
const canvasCoverToPng: CoverToPng = async (data, mime) => {
  if (isPng(data)) return data
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(new Blob([data as BlobPart], { type: mime }))
    const scale = Math.min(1, COVER_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch {
    return null
  }
}

let coverToPng: CoverToPng = canvasCoverToPng

/**
 * Spec 026: the same conversion for a ZIP's chosen cover image; null when it cannot be drawn or the PNG would exceed
 * the host's 4 MB cover limit.
 */
export async function imageToCoverPng(data: Uint8Array, mime: string): Promise<Uint8Array | null> {
  const png = await coverToPng(data, mime).catch(() => null)
  return png && isPng(png) && png.length <= COVER_MAX_BYTES ? png : null
}

/** Tests run in node (no canvas): they inject the conversion. */
export function setAudioCoverConverter(fn: CoverToPng | null): void {
  coverToPng = fn ?? canvasCoverToPng
}

export interface AudioImportJob {
  stagingId: string
  filename: string
  cancelled: boolean
  committed: boolean
  jobId?: string
}

export interface AudioImportArgs {
  picked: { name: string; extension: string }
  job: AudioImportJob
  sha256: string
  size: number
  emit: (progress: ImportProgressDto) => void
  discard: (stagingId: string) => Promise<void>
  failure: (errorCode: NonNullable<ImportResult['errorCode']>, errorMessage: string, bookId?: string | null) => ImportResult
  titleFromFilename: (name: string) => string
}

export async function importAudioFile(ctx: BridgeContext, args: AudioImportArgs): Promise<ImportResult> {
  const { picked, job, sha256, size, emit, discard, failure } = args
  const t = getT()
  const step = (s: NonNullable<ImportProgressDto['step']>) =>
    emit({ stage: 'importing', filename: picked.name, jobId: job.jobId, step: s, doneBytes: 0, totalBytes: null })
  const format = audioFormatFromExtension(picked.extension)
  const label = audioFormatLabel(format) ?? picked.extension.toUpperCase()

  // Spec 027 (FR-002): never reached where audiobooks are off (the picker does not offer audio there); kept as a guard.
  if (!audiobooksOnPhone) {
    await discard(job.stagingId)
    return failure('unsupported_format', t('main.messages.import.audiobooksNotOnThisPhone'))
  }

  // A duplicate leaves nothing (checked again with the row, inside the write queue).
  const existing = await ctx.library.findBySha256(sha256)
  if (existing) {
    await discard(job.stagingId)
    return failure('duplicate', t('main.messages.import.duplicate'), existing.id)
  }
  const bookId = ctx.newId()
  try {
    await ctx.client.call('files', 'commitStaged', { stagingId: job.stagingId, bookId })
  } catch (error) {
    await discard(job.stagingId)
    if (error instanceof HostCallError && error.code === 'NO_SPACE') return failure('save_failed', t('main.messages.import.noSpace'))
    return failure('save_failed', t('main.messages.import.saveFailed'))
  }
  const removeCopy = async () => {
    try {
      await ctx.client.call('files', 'removeBook', { bookId })
    } catch {
      // The startup sweep removes it: it has no row.
    }
  }
  const refuse = async (errorCode: NonNullable<ImportResult['errorCode']>, message: string) => {
    await removeCopy()
    return failure(errorCode, message)
  }
  const cancelled = async () => refuse('cancelled', t('main.messages.import.cancelled'))

  // 1. It plays on this phone (and its duration). Never decides the format.
  if (job.cancelled) return cancelled()
  step('verifying')
  let durationSeconds: number | undefined
  try {
    const probed = await ctx.client.call<{ ok: true; durationSeconds: number }>('audio', 'probe', { bookId }, { timeoutMs: 0 })
    durationSeconds = Number.isFinite(probed.durationSeconds) && probed.durationSeconds > 0 ? probed.durationSeconds : undefined
  } catch (error) {
    if (job.cancelled) return cancelled()
    const code = error instanceof HostCallError ? error.code : ''
    if (code === 'NOT_PLAYABLE' || code === 'NOT_AVAILABLE_ON_PLATFORM') {
      return refuse('unsupported_format', t('main.messages.import.audioNotPlayable', { name: picked.name }))
    }
    return refuse('save_failed', t('main.messages.import.saveFailed'))
  }

  // 2. Details by ranges (the parser), and the format decided on the parser's container + codec.
  if (job.cancelled) return cancelled()
  step('reading')
  let details: Awaited<ReturnType<typeof import('./audio-details').readAudioDetails>>
  try {
    const { readAudioDetails } = await import('./audio-details')
    const controller = new AbortController()
    const watch = setInterval(() => {
      if (job.cancelled) controller.abort()
    }, 100)
    try {
      details = await readAudioDetails(ctx, bookId, { signal: controller.signal })
    } finally {
      clearInterval(watch)
    }
  } catch {
    if (job.cancelled) return cancelled()
    return refuse('unsupported_format', t('main.messages.import.audioNotAccepted', { name: picked.name, format: label }))
  }
  const decision = decideAudioFormat({ extension: `.${picked.extension}`, container: details.container, codec: details.codec })
  if (!decision.ok) {
    if (decision.reason === 'aiff_not_supported') return refuse('unsupported_format', t('main.messages.import.audioAiff'))
    return refuse('unsupported_format', t('main.messages.import.audioNotAccepted', { name: picked.name, format: label }))
  }
  // Spec 027 (R6): the status is this platform's; `unsupported` (e.g. Ogg on iPhone) is refused even in development builds.
  const phoneStatus = phoneAudioPlaybackStatus(decision.format, phonePlatform)
  if (phoneStatus === 'unsupported') {
    return refuse('unsupported_format', t('main.messages.import.audioNotAccepted', { name: picked.name, format: label }))
  }
  if (phoneStatus !== 'verified' && !allowPendingFormats) {
    return refuse('unsupported_format', t('main.messages.import.audioNotVerified', { format: label }))
  }

  // 3. Cover: the embedded picture as PNG ≤ 4 MB, else none (the Library draws one).
  if (job.cancelled) return cancelled()
  let hasCover = false
  if (details.picture) {
    const png = await coverToPng(details.picture.data, details.picture.format).catch(() => null)
    if (png && isPng(png) && png.length <= COVER_MAX_BYTES) {
      try {
        await ctx.client.call('files', 'writeCover', { bookId, base64: bytesToBase64(png) })
        hasCover = true
      } catch {
        hasCover = false
      }
    }
  }
  if (job.cancelled) return cancelled()

  // 4. Saving: no longer cancellable.
  job.committed = true
  step('saving')
  return ctx.writes.run(async () => {
    const other = await ctx.library.findBySha256(sha256)
    if (other) {
      await removeCopy()
      return failure('duplicate', t('main.messages.import.duplicate'), other.id)
    }
    const now = new Date().toISOString()
    const book = new Book({
      id: bookId,
      title: details.title?.trim() || args.titleFromFilename(picked.name),
      filePath: bookFilePath(bookId),
      format: parseDocumentFormat(decision.format),
      sha256,
      fileSizeBytes: size,
      coverPath: hasCover ? bookCoverPath(bookId) : undefined,
      description: details.album ? `Album: ${details.album}` : undefined,
      durationSeconds,
      addedAt: now,
      updatedAt: now,
    })
    try {
      await ctx.library.persistImported(book, details.artists, details.genres)
    } catch (error) {
      await removeCopy()
      if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
        const dup = await ctx.library.findBySha256(sha256)
        if (dup) return failure('duplicate', t('main.messages.import.duplicate'), dup.id)
      }
      return failure('save_failed', t('main.messages.import.saveFailed'))
    }
    return { ok: true, bookId }
  })
}
