/**
 * `zip.*` host requests (spec 026, `specs/026-mobile-audiobook-zip-import/contracts/host-zip-service.md`): the phone half of
 * the audiobook ZIP import. The WebView reads the archive's directory with core rules through bounded `readRange` calls on
 * the app's OWN copy of the picked ZIP; every byte-heavy step (copy, inflate, hash, probe) runs natively. No request takes a
 * path: the copy is `zip-import/{sessionId}/archive.zip`, named here from a validated id. Plain TypeScript over the `HostFs`
 * port and two native ports, so the vitest suite runs it on fakes. The host imports no core (OD-1): the bounds below are
 * literal copies, each pointing at its core source.
 */
import { bytesToBase64, isUuid } from './encoding'
import { NativeCopyRefusedError, isNoSpace, safeDisplayName, type HostFs, type PickedDocument } from './file-service'
import { HostServiceError } from './protocol'
import { argsObject } from './rpc'

/** Core `ZIP_IMPORT_LIMITS` (`source/core/src/audio/audio-zip-import.ts`). */
export const ZIP_LIMITS = {
  maxAudioEntryBytes: 2 * 1024 ** 3,
  maxCoverBytes: 10 * 1024 ** 2,
} as const
/** One `readRange` call (the directory, a local header). */
export const ZIP_READ_MAX_BYTES = 1024 * 1024
/** Header bytes probed for non-MP4 audio (Desktop `AUDIO_PREFIX_BYTES`). */
export const ZIP_PROBE_PREFIX_BYTES = 4 * 1024 ** 2
/** Kept free on top of the archive copy. */
export const ZIP_SPACE_MARGIN_BYTES = 16 * 1024 * 1024
/** Largest archive the app copies (core `maxTotalBytes`, compressed data can only be smaller, plus directory slack). */
export const ZIP_MAX_ARCHIVE_BYTES = 8 * 1024 ** 3 + 64 * 1024 ** 2

/** Core `MAX_CHAPTERS` (`audio-timeline.ts`). */
export const ZIP_MAX_CHAPTERS = 2000
/** Core `chapterFileName` (`audio-book-layout.ts`): `NNNN-xxxxxxxx.ext`, a basename. */
const CHAPTER_FILE = /^[0-9]{4,6}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$/

export const zipSessionDir = (sessionId: string) => `zip-import/${sessionId}`
export const zipArchiveFile = (sessionId: string) => `zip-import/${sessionId}/archive.zip`
const scratchFile = (sessionId: string, name: string) => `zip-import/${sessionId}/scratch/${name}`
export const bookFolder = (bookId: string) => `books/${bookId}`
export const partialMarker = (bookId: string) => `books/${bookId}/.partial`
export const trackFilePath = (bookId: string, fileName: string) => `books/${bookId}/tracks/${fileName}`

/** `zipProgress` host event: chapters unpacked so far (`done` of `total`), with the session it belongs to. */
export interface ZipProgressPayload {
  sessionId: string
  done: number
  total: number
}

/** One unpacked, checked chapter file. */
export interface ZipTrackResult {
  fileName: string
  size: number
  sha256: string
  /** From the phone's own player; null when it could not tell. */
  durationSeconds: number | null
}

/** One entry as core `readZipDirectory` gives it (the fields the native extractor needs). */
export interface ZipEntryArg {
  localOffset: number
  method: 0 | 8
  compressedSize: number
  size: number
  crc32: number
}

/** `modules/zip-extract` (Android). */
export interface ZipExtractPort {
  extractEntry(options: { archive: string; dest: string; entry: ZipEntryArg; limit?: number; cancelId: string }): Promise<{ size: number; sha256: string }>
  cancel(cancelId: string): Promise<boolean>
}

/** `AudioPlayer.probeFile` (Android): plays a file under `zip-import/`; rejects `NOT_PLAYABLE` / `NOT_FOUND`. */
export interface ZipProbePort {
  probeFile(rel: string): Promise<{ durationSeconds: number }>
}

export interface ZipServiceOptions {
  fs: HostFs
  /** `null` when the binary has no extractor (Expo Go, iOS, a stale build): every request but `available` refuses. */
  extract: ZipExtractPort | null
  probe: ZipProbePort | null
  /** The picked document behind a `files.pick` id; taking it removes it from the pick list. */
  takePick(pickId: string): PickedDocument | undefined
  newId?: () => string
  /** Sends the host event `zipProgress`. */
  emitProgress?: (payload: ZipProgressPayload) => void
}

const FORMATS = new Set(['mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'opus'])
const MP4_FAMILY = new Set(['m4a', 'm4b'])

/**
 * A v4-format UUID for session / cancel / staging ids. Hermes (the host's engine) has no `crypto.randomUUID`; these ids
 * only need to be unique inside the app (they never leave it), so `getRandomValues` is used when present, else Math.random.
 */
export function randomUuid(): string {
  const bytes = new Uint8Array(16)
  const crypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto
  if (crypto?.getRandomValues) crypto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function invalid(message: string): never {
  throw new HostServiceError('INVALID_ARGUMENT', message)
}

function sessionArg(value: unknown): string {
  if (!isUuid(value)) invalid('sessionId must be a UUID')
  return (value as string).toLowerCase()
}

function intArg(value: unknown, name: string, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) invalid(`${name} must be an integer from 0 to ${max}`)
  return value as number
}

export function entryArg(value: unknown): ZipEntryArg {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('entry must be an object')
  const o = value as Record<string, unknown>
  if (o.method !== 0 && o.method !== 8) invalid('entry.method must be 0 (stored) or 8 (deflate)')
  return {
    localOffset: intArg(o.localOffset, 'entry.localOffset', ZIP_MAX_ARCHIVE_BYTES),
    method: o.method as 0 | 8,
    compressedSize: intArg(o.compressedSize, 'entry.compressedSize', ZIP_MAX_ARCHIVE_BYTES),
    size: intArg(o.size, 'entry.size', ZIP_LIMITS.maxAudioEntryBytes),
    crc32: intArg(o.crc32, 'entry.crc32', 0xffffffff),
  }
}

/** A port failure (`{ code }`) as a stable host error. */
function portError(error: unknown, fallback: 'READ_FAILED' | 'INTERNAL' = 'READ_FAILED'): HostServiceError {
  const code = (error as { code?: unknown } | null)?.code
  const message = error instanceof Error ? error.message : String(error)
  if (code === 'INTEGRITY') return new HostServiceError('INTEGRITY', message)
  if (code === 'NO_SPACE' || isNoSpace(error)) return new HostServiceError('NO_SPACE', message)
  if (code === 'CANCELLED') return new HostServiceError('CANCELLED', 'Cancelled')
  if (code === 'NOT_PLAYABLE') return new HostServiceError('NOT_PLAYABLE', message)
  return new HostServiceError(fallback === 'INTERNAL' ? 'READ_FAILED' : fallback, message)
}

export function createZipService(options: ZipServiceOptions) {
  const { fs } = options
  const newId = options.newId ?? randomUuid
  /** Sessions whose archive copy exists; a running native job per session (its cancel id). */
  const sessions = new Map<string, { size: number; running: string | null; cancelled: boolean }>()

  function requireExtractor(): ZipExtractPort {
    if (!options.extract) throw new HostServiceError('NOT_AVAILABLE_ON_PLATFORM', 'This build cannot unpack ZIP archives')
    return options.extract
  }

  function requireSession(raw: unknown) {
    const sessionId = sessionArg(raw)
    const session = sessions.get(sessionId)
    if (!session || fs.fileSize(zipArchiveFile(sessionId)) !== session.size) throw new HostServiceError('NOT_FOUND', 'No such ZIP session')
    return { sessionId, session }
  }

  /** One native extraction, cancellable through `zip.cancel`. */
  async function extract(sessionId: string, session: { running: string | null; cancelled: boolean }, dest: string, entry: ZipEntryArg, limit?: number) {
    const port = requireExtractor()
    const cancelId = newId()
    session.running = cancelId
    try {
      return await port.extractEntry({ archive: zipArchiveFile(sessionId), dest, entry, ...(limit !== undefined ? { limit } : {}), cancelId })
    } catch (error) {
      fs.remove(dest)
      throw portError(error)
    } finally {
      if (session.running === cancelId) session.running = null
    }
  }

  return {
    available(): { available: boolean } {
      return { available: options.extract !== null && options.probe !== null }
    },

    /** Copies the picked ZIP into `zip-import/{sessionId}/archive.zip` (FR-017a): free space first, the native copy, else chunks. */
    async stageArchive(raw: unknown): Promise<{ sessionId: string; name: string; size: number }> {
      requireExtractor()
      const pickId = argsObject(raw).pickId
      const picked = typeof pickId === 'string' ? options.takePick(pickId) : undefined
      if (!picked) throw new HostServiceError('NOT_FOUND', 'Unknown pickId')
      const sessionId = newId().toLowerCase()
      const target = zipArchiveFile(sessionId)
      try {
        if (picked.size > ZIP_MAX_ARCHIVE_BYTES) throw new HostServiceError('TOO_LARGE', 'The archive is too large')
        if (fs.availableBytes() < picked.size + ZIP_SPACE_MARGIN_BYTES) throw new HostServiceError('NO_SPACE', 'There is not enough free space for this archive')
        fs.mkdirp(zipSessionDir(sessionId))
        let copied = false
        if (fs.copyUri) {
          try {
            await fs.copyUri(picked.uri, target)
            copied = true
          } catch (error) {
            if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while copying the archive')
            if (!(error instanceof NativeCopyRefusedError)) console.warn('[zip] native copy failed; copying in chunks')
            fs.remove(target)
          }
        }
        if (!copied) {
          let reader
          try {
            reader = fs.openReadUri(picked.uri)
          } catch {
            throw new HostServiceError('READ_FAILED', 'The picked archive could not be opened')
          }
          const writer = fs.openWrite(target)
          try {
            for (;;) {
              const chunk = reader.read(ZIP_READ_MAX_BYTES)
              if (chunk.length === 0) break
              writer.write(chunk)
            }
          } catch (error) {
            if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while copying the archive')
            throw new HostServiceError('READ_FAILED', 'The picked archive could not be read')
          } finally {
            reader.close()
            writer.close()
          }
        }
        const size = fs.fileSize(target)
        if (size === undefined) throw new HostServiceError('WRITE_FAILED', 'The archive could not be copied into the app')
        sessions.set(sessionId, { size, running: null, cancelled: false })
        return { sessionId, name: safeDisplayName(picked.name), size }
      } catch (error) {
        fs.remove(zipSessionDir(sessionId))
        throw error
      } finally {
        fs.discardUri(picked.uri)
      }
    },

    /** Bounded bytes of the archive copy (the EOCD, the directory, local headers). */
    readRange(raw: unknown): { base64: string } {
      const args = argsObject(raw)
      const { sessionId, session } = requireSession(args.sessionId)
      const offset = intArg(args.offset, 'offset', session.size)
      const length = intArg(args.length, 'length', ZIP_READ_MAX_BYTES)
      if (offset + length > session.size) invalid('the range runs past the end of the archive')
      try {
        return { base64: bytesToBase64(fs.readRange(zipArchiveFile(sessionId), offset, length)) }
      } catch {
        throw new HostServiceError('READ_FAILED', 'The archive could not be read')
      }
    },

    /**
     * Whether an audio entry plays on this phone: its first 4 MiB (an M4A / M4B whole: `moov` may be at the end) are
     * inflated to a scratch file, played by the throw-away probe player, then deleted. Never throws for a bad entry.
     */
    async probeEntry(raw: unknown): Promise<{ ok: true; durationSeconds?: number } | { ok: false; reason: 'damaged' | 'not_playable' }> {
      const args = argsObject(raw)
      const { sessionId, session } = requireSession(args.sessionId)
      const entry = entryArg(args.entry)
      const format = typeof args.format === 'string' && FORMATS.has(args.format) ? args.format : invalid('format must be an audio format')
      if (!options.probe) throw new HostServiceError('NOT_AVAILABLE_ON_PLATFORM', 'This build cannot probe audio')
      const whole = MP4_FAMILY.has(format) || entry.size <= ZIP_PROBE_PREFIX_BYTES
      const dest = scratchFile(sessionId, `${newId()}.${format}`)
      fs.mkdirp(`${zipSessionDir(sessionId)}/scratch`)
      try {
        await extract(sessionId, session, dest, entry, whole ? undefined : ZIP_PROBE_PREFIX_BYTES)
      } catch (error) {
        if (error instanceof HostServiceError && error.code === 'INTEGRITY') return { ok: false, reason: 'damaged' }
        throw error
      }
      try {
        const { durationSeconds } = await options.probe.probeFile(dest)
        // A prefix's duration is the prefix's, not the track's: only a whole file reports one.
        return whole && durationSeconds > 0 ? { ok: true, durationSeconds } : { ok: true }
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code
        if (code === 'NOT_PLAYABLE') return { ok: false, reason: 'not_playable' }
        throw portError(error)
      } finally {
        fs.remove(dest)
      }
    },

    /** The first `limit` (≤ 10 MiB) inflated bytes of an entry, as base64 (cover sniffing and cover bytes). */
    async readEntryHead(raw: unknown): Promise<{ base64: string }> {
      const args = argsObject(raw)
      const { sessionId, session } = requireSession(args.sessionId)
      const entry = entryArg(args.entry)
      const limit = intArg(args.limit, 'limit', ZIP_LIMITS.maxCoverBytes)
      const dest = scratchFile(sessionId, `${newId()}.bin`)
      fs.mkdirp(`${zipSessionDir(sessionId)}/scratch`)
      await extract(sessionId, session, dest, entry, Math.min(limit, entry.size))
      try {
        const size = fs.fileSize(dest) ?? 0
        return { base64: bytesToBase64(size ? fs.readRange(dest, 0, size) : new Uint8Array(0)) }
      } finally {
        fs.remove(dest)
      }
    },

    /**
     * Spec 026 (US3): unpacks the chosen chapters for a new multi-chapter audiobook. `books/{bookId}/.partial` is written
     * FIRST (FR-015); each chapter is inflated + checked + hashed natively into the session's scratch folder, played by the
     * probe player (a track that does not play is `NOT_PLAYABLE`, the message naming its index), then moved to
     * `books/{bookId}/tracks/{fileName}`. Free space is checked before anything is written (FR-017). Any failure or cancel
     * removes the book folder; the WebView then writes the rows and calls `finishBook`.
     */
    async extractEntries(raw: unknown): Promise<{ tracks: ZipTrackResult[] }> {
      const args = argsObject(raw)
      const { sessionId, session } = requireSession(args.sessionId)
      if (!isUuid(args.bookId)) invalid('bookId must be a UUID')
      const bookId = (args.bookId as string).toLowerCase()
      if (!Array.isArray(args.entries) || args.entries.length < 2 || args.entries.length > ZIP_MAX_CHAPTERS) {
        invalid(`entries must list 2 to ${ZIP_MAX_CHAPTERS} chapters`)
      }
      const wanted = (args.entries as unknown[]).map((item, i) => {
        const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        if (typeof o.fileName !== 'string' || !CHAPTER_FILE.test(o.fileName)) invalid(`entries[${i}].fileName must be a chapter file name`)
        return { entry: entryArg(o.entry), fileName: o.fileName as string }
      })
      if (new Set(wanted.map((w) => w.fileName)).size !== wanted.length) invalid('chapter file names must be unique')
      if (!options.probe) throw new HostServiceError('NOT_AVAILABLE_ON_PLATFORM', 'This build cannot probe audio')
      if (fs.exists(bookFolder(bookId))) throw new HostServiceError('ALREADY_EXISTS', 'This book folder already exists')
      const needed = wanted.reduce((n, w) => n + w.entry.size, 0)
      if (fs.availableBytes() < needed + ZIP_SPACE_MARGIN_BYTES) throw new HostServiceError('NO_SPACE', 'There is not enough free space for these chapters')
      session.cancelled = false
      const out = `${zipSessionDir(sessionId)}/out`
      try {
        fs.mkdirp(`${bookFolder(bookId)}/tracks`)
        fs.writeFile(partialMarker(bookId), new Uint8Array(0))
        fs.mkdirp(out)
        const tracks: ZipTrackResult[] = []
        options.emitProgress?.({ sessionId, done: 0, total: wanted.length })
        for (const [index, { entry, fileName }] of wanted.entries()) {
          if (session.cancelled) throw new HostServiceError('CANCELLED', 'Cancelled')
          const scratch = `${out}/${fileName}`
          const { size, sha256 } = await extract(sessionId, session, scratch, entry)
          let durationSeconds: number | null = null
          try {
            const probed = await options.probe.probeFile(scratch)
            durationSeconds = probed.durationSeconds > 0 ? probed.durationSeconds : null
          } catch (error) {
            const code = (error as { code?: unknown } | null)?.code
            if (code === 'NOT_PLAYABLE') throw new HostServiceError('NOT_PLAYABLE', `track ${index}`)
            throw portError(error)
          }
          if (session.cancelled) throw new HostServiceError('CANCELLED', 'Cancelled')
          await fs.move(scratch, trackFilePath(bookId, fileName))
          tracks.push({ fileName, size, sha256, durationSeconds })
          options.emitProgress?.({ sessionId, done: index + 1, total: wanted.length })
        }
        return { tracks }
      } catch (error) {
        fs.remove(bookFolder(bookId))
        if (error instanceof HostServiceError) throw error
        throw portError(error)
      } finally {
        fs.remove(out)
      }
    },

    /** Spec 026 (FR-019): ONE chosen track, unpacked into `staging/{stagingId}/file` for the ordinary single-file import. */
    async extractToStaging(raw: unknown): Promise<{ stagingId: string; size: number }> {
      const args = argsObject(raw)
      const { sessionId, session } = requireSession(args.sessionId)
      const entry = entryArg(args.entry)
      if (fs.availableBytes() < entry.size + ZIP_SPACE_MARGIN_BYTES) throw new HostServiceError('NO_SPACE', 'There is not enough free space for this track')
      const stagingId = newId().toLowerCase()
      fs.mkdirp(`staging/${stagingId}`)
      try {
        const { size } = await extract(sessionId, session, `staging/${stagingId}/file`, entry)
        return { stagingId, size }
      } catch (error) {
        fs.remove(`staging/${stagingId}`)
        throw error
      }
    },

    /** Spec 026 (FR-015): the rows are committed — the book folder is no longer an unfinished import. */
    finishBook(raw: unknown): { ok: true } {
      const bookId = argsObject(raw).bookId
      if (!isUuid(bookId)) invalid('bookId must be a UUID')
      fs.remove(partialMarker((bookId as string).toLowerCase()))
      return { ok: true }
    },

    /** Spec 026 (FR-017): roll back an import whose rows were not written — the book folder and its cover go. */
    abortBook(raw: unknown): { ok: true } {
      const bookId = argsObject(raw).bookId
      if (!isUuid(bookId)) invalid('bookId must be a UUID')
      const id = (bookId as string).toLowerCase()
      if (!fs.exists(partialMarker(id))) throw new HostServiceError('NOT_ALLOWED', 'Only an unfinished import can be rolled back')
      fs.remove(bookFolder(id))
      fs.remove(`covers/${id}.png`)
      return { ok: true }
    },

    /** Stops the session's work: the running native extraction (between 64 KiB buffers) and the chapters still to come. */
    async cancel(raw: unknown): Promise<{ cancelled: boolean }> {
      const sessionId = sessionArg(argsObject(raw).sessionId)
      const session = sessions.get(sessionId)
      if (!session) return { cancelled: false }
      session.cancelled = true
      if (session.running && options.extract) await options.extract.cancel(session.running)
      return { cancelled: true }
    },

    /** Removes the session's folder (archive copy and scratch files). */
    async discard(raw: unknown): Promise<{ discarded: boolean }> {
      const sessionId = sessionArg(argsObject(raw).sessionId)
      const session = sessions.get(sessionId)
      if (session?.running && options.extract) await options.extract.cancel(session.running).catch(() => false)
      sessions.delete(sessionId)
      fs.remove(zipSessionDir(sessionId))
      return { discarded: session !== undefined }
    },
  }
}
