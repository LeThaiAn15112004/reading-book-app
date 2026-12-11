/**
 * Spec 026 (US2, contract `bridge-zip-import.md`): the phone's `zipImport` group — Desktop's `zipImport:*` handlers with
 * the same results and error codes, so the shared `AudiobookZipImportDialog` / `zipImportStore` run unchanged.
 *
 * Inspection runs here, in the WebView, with the core rules Desktop's Main uses (central directory `readZipDirectory`,
 * `classifyEntry`, natural order, cover ranking, `validateZipSelection`); the bytes come from the app's OWN copy of the
 * picked ZIP (`zip.stageArchive`) through bounded `zip.readRange` calls, and every inflate / probe is native
 * (`zip.probeEntry`, `zip.readEntryHead`). The UI only ever holds a session id and entry ids — never a path.
 *
 * The import itself (`confirm`) arrives with US3; until then it answers `import_not_available` after validating.
 */
import {
  ZIP_IMPORT_LIMITS,
  ZipFormatError,
  archiveBasename,
  archiveExtension,
  classifyEntry,
  compareArchivePaths,
  orderWarnings,
  rankCoverCandidates,
  readZipDirectory,
  sniffImageMime,
  validateZipSelection,
  type MessageKey,
  type RandomAccessSource,
  type ZipDirectory,
  type ZipEntryRecord,
  type ZipImportPreview,
  type ZipPreviewEntry,
  type ZipRejectCode,
  type ZipWarning,
} from '@core'
import { getT, getUiLanguage } from '@app/i18n'
import type { PickResult } from '../host/file-service'
import type { DesktopApi } from './index'
import type { BridgeContext } from './context'
import { HostCallError } from './host-client'

type ZipImportGroup = DesktopApi['zipImport']
type PickResultDto = Awaited<ReturnType<ZipImportGroup['pick']>>
type Failure = Extract<PickResultDto, { ok: false }>
type ErrorCode = Failure['errorCode']

/** Desktop `SESSION_TTL_MS` / `MAX_SESSIONS` (`zip-import-service.ts`). */
const SESSION_TTL_MS = 30 * 60 * 1000
const MAX_SESSIONS = 4
/** Host `ZIP_READ_MAX_BYTES`: one `zip.readRange`. */
const READ_CHUNK = 1024 * 1024
const COVER_OK: ReadonlySet<string> = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])

const REJECT_MESSAGES: Record<ZipRejectCode, MessageKey> = {
  invalid_zip: 'main.messages.zip.invalid',
  empty_zip: 'main.messages.zip.empty',
  too_many_entries: 'main.messages.zip.tooManyEntries',
  too_large: 'main.messages.zip.tooLarge',
  unsafe_path: 'main.messages.zip.unsafePaths',
  path_too_deep: 'main.messages.zip.tooDeep',
  duplicate_path: 'main.messages.zip.duplicates',
}

export function zipFailure(errorCode: ErrorCode, errorMessage: string, bookId?: string): Failure {
  return bookId === undefined ? { ok: false, errorCode, errorMessage } : { ok: false, errorCode, errorMessage, bookId }
}

const cancelled = (): Failure => zipFailure('cancelled', 'Cancelled.')

class InspectCancelled extends Error {}

/** A preview session: the app's archive copy (host `zip-import/{sessionId}/`), its directory and Main-equivalent preview. */
export interface ZipSession {
  id: string
  archiveSize: number
  directory: ZipDirectory
  preview: ZipImportPreview
  createdAt: number
}

/** The entry fields the host's extractor needs. */
export function entryArgOf(e: ZipEntryRecord) {
  return { localOffset: e.localOffset, method: e.method, compressedSize: e.compressedSize, size: e.size, crc32: e.crc32 }
}

const entryId = (e: ZipEntryRecord): string => `e${e.index}`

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

/** Spec 026 (FR-012): ZIP imports the start-up sweep cleaned up, until the Library has shown its notice. */
let interruptedImports = 0
export function noteInterruptedZipImports(count: number): void {
  interruptedImports += Math.max(0, Math.floor(count))
}

export interface ZipImportGroupOptions {
  now?: () => number
  /**
   * US3: the import stage, handed the re-validated request. Absent → `import_not_available` (Desktop's
   * `unavailableAudiobookImporter`).
   */
  importer?: (request: {
    session: ZipSession
    chapters: { entryId: string; entry: ZipEntryRecord }[]
    cover: { entryId: string; entry: ZipEntryRecord } | null
    signal: AbortSignal
    onProgress: (progress: { stage: 'extracting' | 'saving'; done: number; total: number; name?: string }) => void
  }) => Promise<Awaited<ReturnType<ZipImportGroup['confirm']>>>
}

export interface ZipImportBridge extends ZipImportGroup {
  /** The ZIP chosen in the ordinary "Add file" picker (its pick id); `inspectPicked` takes it once. */
  holdPickedZip(pickId: string | null): void
  /** Test / host hook: the open sessions. */
  readonly sessions: ReadonlyMap<string, ZipSession>
}

export function createZipImportGroup(ctx: Pick<BridgeContext, 'client'>, options: ZipImportGroupOptions = {}): ZipImportBridge {
  const now = options.now ?? Date.now
  const sessions = new Map<string, ZipSession>()
  const inspectingListeners = new Set<(info: { archiveName: string }) => void>()
  const progressListeners = new Set<(progress: { stage: 'extracting' | 'saving'; done: number; total: number; name?: string }) => void>()
  let heldPickId: string | null = null
  /** The inspection running now (one at a time), for `cancelInspect`. */
  let inspecting: { cancelled: boolean; sessionId: string | null } | null = null
  let importing: AbortController | null = null

  const call = <T>(method: string, args: Record<string, unknown>) => ctx.client.call<T>('zip', method, args, { timeoutMs: 0 })

  function discardSession(id: string): void {
    sessions.delete(id)
    void call('discard', { sessionId: id }).catch(() => undefined)
  }

  function expire(): void {
    for (const [id, s] of sessions) if (now() - s.createdAt > SESSION_TTL_MS) discardSession(id)
  }

  function getSession(id: unknown): ZipSession | null {
    expire()
    return typeof id === 'string' ? (sessions.get(id) ?? null) : null
  }

  /** The archive copy as a core `RandomAccessSource` (bounded host reads). */
  function archiveSource(sessionId: string, size: number, job?: { cancelled: boolean }): RandomAccessSource {
    return {
      size,
      async read(offset, length) {
        const out = new Uint8Array(length)
        let done = 0
        while (done < length) {
          if (job?.cancelled) throw new InspectCancelled()
          const n = Math.min(READ_CHUNK, length - done)
          const { base64 } = await call<{ base64: string }>('readRange', { sessionId, offset: offset + done, length: n })
          out.set(base64ToBytes(base64), done)
          done += n
        }
        return out
      },
    }
  }

  function mapError(error: unknown): Failure {
    const t = getT()
    if (error instanceof InspectCancelled) return cancelled()
    if (error instanceof ZipFormatError) {
      if (error.code === 'cancelled') return cancelled()
      if (error.code in REJECT_MESSAGES) {
        return zipFailure(error.code as ZipRejectCode, t(REJECT_MESSAGES[error.code as ZipRejectCode], { max: ZIP_IMPORT_LIMITS.maxEntries }))
      }
      return zipFailure('invalid_zip', t(REJECT_MESSAGES.invalid_zip))
    }
    const code = error instanceof HostCallError ? error.code : ''
    if (code === 'CANCELLED') return cancelled()
    if (code === 'NOT_AVAILABLE_ON_PLATFORM') return zipFailure('import_not_available', t('main.messages.zip.multiUnavailable'))
    if (code === 'NO_SPACE') return zipFailure('insufficient_space', t('main.messages.zip.noSpace'))
    if (code === 'NOT_FOUND') return zipFailure('unreadable', t('main.messages.zip.notFound'))
    if (code === 'TOO_LARGE') return zipFailure('too_large', t(REJECT_MESSAGES.too_large, { max: ZIP_IMPORT_LIMITS.maxEntries }))
    return zipFailure('unreadable', t('main.messages.zip.unreadable'))
  }

  /** Desktop `buildPreview`, over host reads / probes. */
  async function buildPreview(sessionId: string, archiveName: string, directory: ZipDirectory, job: { cancelled: boolean }): Promise<ZipImportPreview> {
    const t = getT()
    const lang = getUiLanguage()
    const entries: ZipPreviewEntry[] = []
    const audio: { entry: ZipEntryRecord; preview: ZipPreviewEntry; format: string }[] = []
    const images: ZipPreviewEntry[] = []

    for (const record of directory.entries) {
      const cls = classifyEntry(record.path, record.isDirectory, lang)
      const preview: ZipPreviewEntry = {
        id: entryId(record),
        path: record.path,
        name: archiveBasename(record.path),
        kind: cls.kind,
        size: record.isDirectory ? 0 : record.size,
        status: cls.status,
        eligible: false,
        reason: cls.reason,
      }
      if (record.isSymlink) {
        Object.assign(preview, { kind: 'other', status: 'ignored', reason: t('main.messages.zip.links') })
      } else if (cls.kind === 'audio' && cls.status === 'ok' && cls.audioFormat) {
        audio.push({ entry: record, preview, format: cls.audioFormat })
      } else if (cls.kind === 'image') {
        images.push(preview)
        if (record.size > ZIP_IMPORT_LIMITS.maxCoverBytes) Object.assign(preview, { reason: t('main.messages.zip.imageTooLarge') })
      }
      entries.push(preview)
    }

    const covers: ZipPreviewEntry[] = []
    for (const preview of images) {
      if (preview.reason) continue
      const record = directory.entries[Number(preview.id.slice(1))] as ZipEntryRecord
      if (!COVER_OK.has(archiveExtension(preview.path)) || record.size === 0) continue
      if (record.encrypted || (record.method !== 0 && record.method !== 8)) {
        preview.reason = t('main.messages.zip.imageUnreadable')
        continue
      }
      if (job.cancelled) throw new InspectCancelled()
      try {
        const { base64 } = await call<{ base64: string }>('readEntryHead', { sessionId, entry: entryArgOf(record), limit: 16 })
        if (sniffImageMime(base64ToBytes(base64))) covers.push(preview)
        else preview.reason = t('main.messages.zip.invalidImage')
      } catch (error) {
        if (error instanceof HostCallError && error.code === 'CANCELLED') throw new InspectCancelled()
        preview.reason = t('main.messages.zip.imageUnreadable')
      }
    }

    for (const { entry, preview, format } of audio) {
      if (job.cancelled) throw new InspectCancelled()
      await probeTrack(sessionId, entry, preview, format)
    }

    const trackOrder = entries
      .filter((e) => e.eligible)
      .sort((a, b) => compareArchivePaths(a.path, b.path))
      .map((e) => e.id)
    const pathOf = new Map(entries.map((e) => [e.id, e.path]))
    const ranked = rankCoverCandidates(covers)
    const warnings: ZipWarning[] = orderWarnings(trackOrder.map((id) => pathOf.get(id) as string))
    if (ranked.length === 0) warnings.push({ code: 'no_cover', message: t('main.messages.zip.noCover') })
    return {
      sessionId,
      archiveName,
      entries,
      trackOrder,
      coverCandidates: ranked.map((c) => c.id),
      defaultCoverId: ranked[0]?.id ?? null,
      warnings,
    }
  }

  /** Desktop `probeTrack`: the same reasons; the playability check is the phone's own player. */
  async function probeTrack(sessionId: string, record: ZipEntryRecord, preview: ZipPreviewEntry, format: string): Promise<void> {
    const t = getT()
    const unsupported = (reason: string): void => {
      preview.status = 'unsupported'
      preview.eligible = false
      preview.reason = reason
    }
    if (record.encrypted) return unsupported(t('main.messages.zip.password'))
    if (record.size === 0) return unsupported(t('main.messages.zip.fileEmpty'))
    if (record.method !== 0 && record.method !== 8) return unsupported(t('main.messages.zip.compression'))
    let result: { ok: true; durationSeconds?: number } | { ok: false; reason: 'damaged' | 'not_playable' }
    try {
      result = await call('probeEntry', { sessionId, entry: entryArgOf(record), format })
    } catch (error) {
      if (error instanceof HostCallError && error.code === 'CANCELLED') throw new InspectCancelled()
      return unsupported(t('main.messages.zip.notPlayable'))
    }
    if (!result.ok) return unsupported(t(result.reason === 'damaged' ? 'main.messages.zip.entryDamaged' : 'main.messages.zip.notPlayable'))
    preview.eligible = true
    preview.status = 'ok'
    preview.reason = undefined
    if (typeof result.durationSeconds === 'number' && Number.isFinite(result.durationSeconds) && result.durationSeconds > 0) {
      preview.durationSeconds = result.durationSeconds
    }
  }

  /** Copy the picked ZIP into the app, tell the UI, then inspect it (cancellable). */
  async function inspectPick(pickId: string): Promise<PickResultDto> {
    expire()
    const job = { cancelled: false, sessionId: null as string | null }
    inspecting = job
    try {
      const staged = await call<{ sessionId: string; name: string; size: number }>('stageArchive', { pickId })
      job.sessionId = staged.sessionId
      for (const l of inspectingListeners) l({ archiveName: staged.name })
      if (job.cancelled) throw new InspectCancelled()
      const directory = await readZipDirectory(archiveSource(staged.sessionId, staged.size, job))
      const preview = await buildPreview(staged.sessionId, staged.name, directory, job)
      while (sessions.size >= MAX_SESSIONS) {
        const oldest = sessions.keys().next().value
        if (oldest === undefined) break
        discardSession(oldest)
      }
      sessions.set(staged.sessionId, { id: staged.sessionId, archiveSize: staged.size, directory, preview, createdAt: now() })
      return { ok: true, preview }
    } catch (error) {
      if (job.sessionId) void call('discard', { sessionId: job.sessionId }).catch(() => undefined)
      return mapError(error)
    } finally {
      if (inspecting === job) inspecting = null
    }
  }

  return {
    get sessions() {
      return sessions
    },

    holdPickedZip(pickId) {
      if (heldPickId && heldPickId !== pickId) void ctx.client.call('files', 'releasePicks', { pickIds: [heldPickId] }).catch(() => undefined)
      heldPickId = pickId
    },

    async pick() {
      let picked: PickResult
      try {
        picked = await ctx.client.call<PickResult>('files', 'pick', { extensions: ['zip'] }, { timeoutMs: 0 })
      } catch {
        return zipFailure('unreadable', getT()('main.messages.import.pickerFailed'))
      }
      if (picked.status === 'cancelled') return cancelled()
      if (picked.status !== 'picked') return zipFailure('invalid_zip', getT()(REJECT_MESSAGES.invalid_zip))
      return inspectPick(picked.pickId)
    },

    async inspectPicked() {
      const pickId = heldPickId
      heldPickId = null
      if (!pickId) return zipFailure('unreadable', getT()('main.messages.zip.noneSelected'))
      return inspectPick(pickId)
    },

    async coverPreview(input) {
      const { sessionId, entryId: id } = (input ?? {}) as { sessionId?: unknown; entryId?: unknown }
      const session = getSession(sessionId)
      if (!session) return zipFailure('session_expired', getT()('main.messages.zip.previewExpired'))
      if (typeof id !== 'string' || !session.preview.coverCandidates.includes(id)) {
        return zipFailure('invalid_selection', getT()('main.messages.zip.notCover'))
      }
      const record = session.directory.entries[Number(id.slice(1))] as ZipEntryRecord
      if (record.size > ZIP_IMPORT_LIMITS.maxCoverPreviewBytes) return { ok: true, dataUrl: null }
      try {
        const { base64 } = await call<{ base64: string }>('readEntryHead', { sessionId: session.id, entry: entryArgOf(record), limit: record.size })
        const bytes = base64ToBytes(base64)
        const mime = sniffImageMime(bytes)
        return { ok: true, dataUrl: mime ? `data:${mime};base64,${bytesToBase64(bytes)}` : null }
      } catch {
        return { ok: true, dataUrl: null }
      }
    },

    async confirm(input) {
      const { sessionId, selection } = (input ?? {}) as { sessionId?: unknown; selection?: unknown }
      const session = getSession(sessionId)
      if (!session) return zipFailure('session_expired', getT()('main.messages.zip.previewExpired'))
      const check = validateZipSelection(session.preview, selection, getUiLanguage())
      if (!check.ok) return zipFailure('invalid_selection', check.reason)
      if (!options.importer) return zipFailure('import_not_available', getT()('main.messages.zip.multiUnavailable'))
      const chosen = selection as { trackIds: string[]; coverId: string | null }
      // FR-018: the app's copy is re-read; every chosen entry must still be exactly what the preview showed (Desktop rule).
      let fresh: ZipDirectory
      try {
        fresh = await readZipDirectory(archiveSource(session.id, session.archiveSize))
      } catch {
        return zipFailure('archive_changed', getT()('main.messages.zip.changed'))
      }
      const same = (a: ZipEntryRecord, b: ZipEntryRecord | undefined) =>
        b !== undefined &&
        a.path === b.path &&
        a.method === b.method &&
        a.size === b.size &&
        a.compressedSize === b.compressedSize &&
        a.crc32 === b.crc32 &&
        a.localOffset === b.localOffset
      for (const id of [...chosen.trackIds, ...(chosen.coverId ? [chosen.coverId] : [])]) {
        const index = Number(id.slice(1))
        if (!same(session.directory.entries[index] as ZipEntryRecord, fresh.entries[index])) {
          return zipFailure('archive_changed', getT()('main.messages.zip.changed'))
        }
      }
      const ref = (id: string) => ({ entryId: id, entry: fresh.entries[Number(id.slice(1))] as ZipEntryRecord })
      const controller = new AbortController()
      importing = controller
      try {
        const result = await options.importer({
          session,
          // The proposed playback order, filtered by the selection (the UI's array order is not trusted).
          chapters: session.preview.trackOrder.filter((id) => chosen.trackIds.includes(id)).map(ref),
          cover: chosen.coverId ? ref(chosen.coverId) : null,
          signal: controller.signal,
          onProgress: (progress) => {
            for (const l of progressListeners) l(progress)
          },
        })
        if (result.ok) discardSession(session.id)
        return result
      } finally {
        if (importing === controller) importing = null
      }
    },

    async discard(sessionId) {
      const known = typeof sessionId === 'string' && sessions.has(sessionId)
      if (known) discardSession(sessionId as string)
      return { ok: known }
    },

    async cancelInspect() {
      const job = inspecting
      if (!job) return { ok: false }
      job.cancelled = true
      if (job.sessionId) await call('cancel', { sessionId: job.sessionId }).catch(() => undefined)
      return { ok: true }
    },

    async cancelImport() {
      const controller = importing
      if (!controller) return { ok: false }
      controller.abort()
      return { ok: true }
    },

    onProgress(handler) {
      progressListeners.add(handler)
      return () => progressListeners.delete(handler)
    },

    async interruptedImports() {
      const count = interruptedImports
      interruptedImports = 0
      return count
    },

    onInspecting(handler) {
      inspectingListeners.add(handler)
      return () => inspectingListeners.delete(handler)
    },
  }
}
