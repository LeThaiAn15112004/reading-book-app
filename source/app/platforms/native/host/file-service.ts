/**
 * `files.*` (spec 008, T052, T091; `contracts/host-services.md`, `data-model.md` Import job and Removal).
 *
 * Every path is built here from a fixed folder and a validated id, never taken from the WebView:
 *
 *   staging/{stagingId}/file   an import being copied and hashed
 *   books/{bookId}/file        an imported book (read only from then on: no route writes to it)
 *   covers/{bookId}.png        its cover
 *
 * The picked file itself is a copy in the cache (the picker's `copyToCacheDirectory`), addressed by an opaque
 * `pickId` that only this service can resolve. The rules live here, over the `HostFs` port: `expo-host-fs.ts` on the
 * device, an in-memory implementation in the vitest suite.
 */
import { base64ToBytes, bytesToBase64, isUuid } from './encoding'
import { DEV_BOOK_MAX_BYTES, DEV_CHUNK_MAX_BYTES, HostServiceError, type ImportProgressPayload } from './protocol'
import { argsObject } from './rpc'
import { Sha256 } from './sha256'

export interface PickedDocument {
  uri: string
  name: string
  size: number
}

export interface ByteReader {
  read(length: number): Uint8Array
  close(): void
}

export interface ByteWriter {
  write(bytes: Uint8Array): void
  close(): void
}

/** App-private storage. `rel` paths are `/`-separated, relative to the app's document folder. */
export interface HostFs {
  /** Native picker; the result is a copy in the cache, or null when the user cancelled. */
  pickDocument(): Promise<PickedDocument | null>
  /** Spec 016 (FR-011a): the system picker with multi-selection, in the picker's order; null when cancelled. */
  pickDocuments?(): Promise<PickedDocument[] | null>
  /** Spec 016 (FR-013b): whether a picked URI can still be read (after a relaunch the system may withdraw access). */
  uriReadable?(uri: string): boolean
  availableBytes(): number
  exists(rel: string): boolean
  /** Size of a file, or undefined when it does not exist. */
  fileSize(rel: string): number | undefined
  /** Entry names of a folder; empty when it does not exist. */
  list(rel: string): string[]
  mkdirp(rel: string): void
  /** File or folder tree; nothing when it does not exist. */
  remove(rel: string): void
  move(fromRel: string, toRel: string): Promise<void>
  openRead(rel: string): ByteReader
  openReadUri(uri: string): ByteReader
  openWrite(rel: string): ByteWriter
  writeFile(rel: string, bytes: Uint8Array): void
  readRange(rel: string, offset: number, length: number): Uint8Array
  /**
   * Spec 016 (FR-003, research R5): native copy of a picked URI into app storage, by path — no byte crosses the JS
   * bridge. Rejects with `NativeCopyRefusedError` when the provider refuses it (then the chunked copy is used).
   */
  copyUri?(uri: string, rel: string): Promise<void>
  /** Spec 016 (FR-003): native SHA-256 of an app file, lowercase hex — one read by path, in parts, outside JS. */
  digest?(rel: string): Promise<string>
  /** Removes a picked cache copy; never throws. */
  discardUri(uri: string): void
}

/** Spec 016: the provider refused a native copy of this URI (e.g. `InvalidPermission`); the chunked copy is used. */
export class NativeCopyRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NativeCopyRefusedError'
  }
}

/** Spec 016: how often the staging file's size is read while a native copy runs (progress). */
export const NATIVE_COPY_POLL_MS = 250

export interface FileServiceOptions {
  fs: HostFs
  /** Expo Go only: adds `files.readChunk` and `files.readCover`. Every other build answers `UNKNOWN_METHOD`. */
  devChunks: boolean
  emitProgress?: (payload: ImportProgressPayload) => void
  /** Lets cancel requests through between chunks. */
  yieldToEvents?: () => Promise<void>
  /** Spec 017 (US3, FR-018): waits while a book opens in the WebView (≤ 10 s); undefined = nothing to wait for. */
  whenNotOpening?: () => Promise<void> | undefined
  newPickId?: () => string
  /** Spec 026: receives the host-internal pick lookup (`zip.stageArchive` takes a picked ZIP by its id); not an RPC method. */
  exposePicks?: (take: (pickId: string) => PickedDocument | undefined) => void
  /** Spec 016 (FR-013b): keeps the pick map across launches (`import-picks.json`, host only). */
  pickStore?: { load(): Map<string, PickedDocument>; save(map: Map<string, PickedDocument>): void }
}

/** FR-011a: files per multi-file pick. */
export const MAX_PICKED_FILES = 50

export type MultiPickResult =
  | { status: 'cancelled' }
  | { status: 'picked'; items: { pickId: string; name: string; size: number; extension: ImportableExtension | null }[]; notAdded: number }

export const FILE_LIMITS = {
  chunkBytes: 1024 * 1024,
  /** Kept free on top of the book itself, so a full disk fails at the start, not halfway. */
  spaceMarginBytes: 16 * 1024 * 1024,
  coverMaxBytes: 4 * 1024 * 1024,
  progressEveryBytes: 4 * 1024 * 1024,
} as const

/**
 * The formats the picker may return (FR-017g; spec 022 audio). The picker result is checked against them by name, and
 * the WebView narrows them further per request (release builds offer no audio format still `pending` on the phone). The
 * audio list mirrors `source/core/src/audio/audio-formats.ts` literally (the host imports no core, OD-1); AIFF / `.aif`
 * is never offered. Spec 026: `zip` (an audiobook ZIP) is offered only when the WebView asks for it (feature switch on);
 * its pick goes to `zip.stageArchive`, never to `files.stage`.
 */
export const IMPORTABLE_EXTENSIONS = ['epub', 'pdf', 'txt', 'md', 'mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'opus', 'zip'] as const
export type ImportableExtension = (typeof IMPORTABLE_EXTENSIONS)[number]

export type PickResult =
  | { status: 'picked'; pickId: string; name: string; size: number; extension: ImportableExtension }
  | { status: 'cancelled' }
  | { status: 'unsupported'; name: string }

export const stagingDir = (stagingId: string) => `staging/${stagingId}`
export const stagingFile = (stagingId: string) => `staging/${stagingId}/file`
export const bookDir = (bookId: string) => `books/${bookId}`
export const bookFile = (bookId: string) => `books/${bookId}/file`
export const coverFile = (bookId: string) => `covers/${bookId}.png`
/** Spec 026: the chapter files of a multi-chapter audiobook. */
export const bookTracksDir = (bookId: string) => `books/${bookId}/tracks`
/** Core `chapterFileName` (`audio-book-layout.ts`): a basename `NNNN-xxxxxxxx.ext`, never a path. */
export const TRACK_FILE_NAME = /^[0-9]{4,6}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$/

/** True when the book has its file, or (spec 026) at least one chapter file. */
function bookHasContent(fs: HostFs, bookId: string): boolean {
  return fs.fileSize(bookFile(bookId)) !== undefined || fs.list(bookTracksDir(bookId)).some((name) => TRACK_FILE_NAME.test(name))
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function requireUuid(value: unknown, name: string): string {
  if (!isUuid(value)) throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a UUID`)
  return value.toLowerCase()
}

export function isNoSpace(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error)
  return /ENOSPC|no space|disk full|not enough space/i.test(text)
}

/** The underlying error text, kept in the host error so a failed read can be diagnosed from the log. */
function detail(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/\s+/g, ' ').slice(0, 300)
}

function extensionOf(name: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim())
  return match ? match[1]!.toLowerCase() : ''
}

/** The display name only: no folder part, no control characters, bounded. */
export function safeDisplayName(name: string): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, ' ').trim()
  return base.slice(0, 200) || 'Untitled'
}

export function createFileService(options: FileServiceOptions) {
  const { fs } = options
  const yieldToEvents = options.yieldToEvents ?? (() => Promise.resolve())
  let pickCounter = 0
  const newPickId = options.newPickId ?? (() => `pick-${++pickCounter}-${Math.random().toString(36).slice(2, 12)}`)
  const picks = options.pickStore?.load() ?? new Map<string, PickedDocument>()
  const savePicks = () => options.pickStore?.save(picks)
  options.exposePicks?.((pickId) => {
    const doc = picks.get(pickId)
    if (!doc) return undefined
    picks.delete(pickId)
    savePicks()
    return doc
  })
  /** Running stage / hash jobs; `cancelled` is read between chunks. */
  const jobs = new Map<string, { cancelled: boolean }>()

  function startJob(stagingId: string) {
    if (jobs.has(stagingId)) throw new HostServiceError('ALREADY_EXISTS', 'This import is already running')
    const job = { cancelled: false }
    jobs.set(stagingId, job)
    return job
  }

  /** Spec 016 (FR-011a): several files at once — the first 50 in the picker's order; unsupported ones get no pick id. */
  async function pickMany(wanted: string[]): Promise<MultiPickResult> {
    let picked: PickedDocument[] | null
    try {
      picked = fs.pickDocuments ? await fs.pickDocuments() : await fs.pickDocument().then((p) => (p ? [p] : null))
    } catch {
      throw new HostServiceError('READ_FAILED', 'The file picker could not open the file')
    }
    if (!picked || picked.length === 0) return { status: 'cancelled' }
    const kept = picked.slice(0, MAX_PICKED_FILES)
    for (const extra of picked.slice(MAX_PICKED_FILES)) fs.discardUri(extra.uri)
    const items = kept.map((doc) => {
      const name = safeDisplayName(doc.name)
      const extension = extensionOf(name)
      if (!wanted.includes(extension)) {
        fs.discardUri(doc.uri)
        return { pickId: '', name, size: doc.size, extension: null }
      }
      const pickId = newPickId()
      picks.set(pickId, { ...doc, name })
      return { pickId, name, size: doc.size, extension: extension as ImportableExtension }
    })
    savePicks()
    return { status: 'picked', items, notAdded: picked.length - kept.length }
  }

  async function pick(raw: unknown): Promise<PickResult | MultiPickResult> {
    const args = argsObject(raw)
    const wanted = args.extensions
    if (!Array.isArray(wanted) || wanted.length === 0 || !wanted.every((e) => (IMPORTABLE_EXTENSIONS as readonly unknown[]).includes(e))) {
      throw new HostServiceError('INVALID_ARGUMENT', `extensions must be a non-empty subset of ${IMPORTABLE_EXTENSIONS.join(', ')}`)
    }
    if (args.multiple === true) return pickMany(wanted as string[])
    let picked: PickedDocument | null
    try {
      picked = await fs.pickDocument()
    } catch {
      throw new HostServiceError('READ_FAILED', 'The file picker could not open the file')
    }
    if (!picked) return { status: 'cancelled' }
    const name = safeDisplayName(picked.name)
    const extension = extensionOf(name)
    if (!(wanted as string[]).includes(extension)) {
      fs.discardUri(picked.uri)
      return { status: 'unsupported', name }
    }
    const pickId = newPickId()
    picks.set(pickId, { ...picked, name })
    savePicks()
    return { status: 'picked', pickId, name, size: picked.size, extension: extension as ImportableExtension }
  }

  /** Spec 017 (US4): forgets picks no job will use (cancelled / dismissed / cleared). Unknown ids are ignored. */
  function releasePicks(raw: unknown): { released: number } {
    const ids = argsObject(raw).pickIds
    if (!Array.isArray(ids)) throw new HostServiceError('INVALID_ARGUMENT', 'pickIds must be a list')
    let released = 0
    for (const id of ids.slice(0, 500)) {
      const doc = typeof id === 'string' ? picks.get(id) : undefined
      if (!doc) continue
      picks.delete(id as string)
      fs.discardUri(doc.uri)
      released++
    }
    if (released) savePicks()
    return { released }
  }

  /** Spec 016 (FR-013b): is this pick still known and readable? (Used after a relaunch.) Never throws. */
  function checkPick(raw: unknown): { readable: boolean; name?: string; size?: number; extension?: string } {
    const pickId = argsObject(raw).pickId
    const doc = typeof pickId === 'string' ? picks.get(pickId) : undefined
    if (!doc) return { readable: false }
    let readable = true
    try {
      readable = fs.uriReadable ? fs.uriReadable(doc.uri) : true
    } catch {
      readable = false
    }
    return { readable, name: doc.name, size: doc.size, extension: extensionOf(doc.name) }
  }

  /** Spec 016: native copy with size polling for the percentage; a cancel is honoured once `copy()` resolves. */
  async function copyNative(uri: string, target: string, stagingId: string, totalBytes: number): Promise<number> {
    options.emitProgress?.({ stagingId, step: 'copying', doneBytes: 0, totalBytes })
    const poll = setInterval(() => {
      const now = fs.fileSize(target)
      if (now !== undefined) options.emitProgress?.({ stagingId, step: 'copying', doneBytes: now, totalBytes })
    }, NATIVE_COPY_POLL_MS)
    try {
      await fs.copyUri!(uri, target)
    } finally {
      clearInterval(poll)
    }
    const size = fs.fileSize(target)
    if (size === undefined) throw new HostServiceError('WRITE_FAILED', 'The book could not be copied into the app')
    return size
  }

  async function stage(raw: unknown): Promise<{ size: number; fallback: boolean }> {
    const args = argsObject(raw)
    const stagingId = requireUuid(args.stagingId, 'stagingId')
    const picked = typeof args.pickId === 'string' ? picks.get(args.pickId) : undefined
    if (!picked) throw new HostServiceError('NOT_FOUND', 'Unknown pickId')
    // Spec 026: a ZIP is never a book file; it is staged by `zip.stageArchive`.
    if (extensionOf(picked.name) === 'zip') throw new HostServiceError('INVALID_ARGUMENT', 'A ZIP archive is imported through zip.stageArchive')
    picks.delete(args.pickId as string)
    savePicks()
    const job = startJob(stagingId)
    const target = stagingFile(stagingId)
    let reader: ByteReader | undefined
    let writer: ByteWriter | undefined
    try {
      if (fs.availableBytes() < picked.size + FILE_LIMITS.spaceMarginBytes) {
        throw new HostServiceError('NO_SPACE', 'There is not enough free space on this device for this book')
      }
      fs.mkdirp(stagingDir(stagingId))
      // Spec 016 (FR-003): the system copies the file by path; the chunked loop below is only the fallback.
      let fallback = false
      if (fs.copyUri) {
        try {
          const size = await copyNative(picked.uri, target, stagingId, picked.size)
          if (job.cancelled) throw new HostServiceError('CANCELLED', 'Import cancelled')
          options.emitProgress?.({ stagingId, step: 'copying', doneBytes: size, totalBytes: size })
          return { size, fallback }
        } catch (error) {
          if (error instanceof HostServiceError) throw error
          if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while copying the book')
          // Any other refusal (a `content://` provider that `File.copy()` cannot read — seen on some Android file
          // managers, e.g. Xiaomi's): copy this file with the chunked loop below, as before spec 016.
          if (!(error instanceof NativeCopyRefusedError)) console.warn('[files] native copy failed; copying in chunks', detail(error))
          fs.remove(target)
          fallback = true
        }
      }
      try {
        reader = fs.openReadUri(picked.uri)
      } catch (error) {
        throw new HostServiceError('READ_FAILED', `The picked file could not be opened: ${detail(error)}`)
      }
      writer = fs.openWrite(target)
      let done = 0
      let reported = 0
      options.emitProgress?.({ stagingId, step: 'copying', doneBytes: 0, totalBytes: picked.size })
      for (;;) {
        if (job.cancelled) throw new HostServiceError('CANCELLED', 'Import cancelled')
        let chunk: Uint8Array
        try {
          chunk = reader.read(FILE_LIMITS.chunkBytes)
        } catch (error) {
          throw new HostServiceError('READ_FAILED', `The picked file could not be read: ${detail(error)}`)
        }
        if (chunk.length === 0) break
        try {
          writer.write(chunk)
        } catch (error) {
          if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while copying the book')
          throw new HostServiceError('WRITE_FAILED', 'The book could not be copied into the app')
        }
        done += chunk.length
        if (done - reported >= FILE_LIMITS.progressEveryBytes) {
          reported = done
          options.emitProgress?.({ stagingId, step: 'copying', doneBytes: done, totalBytes: picked.size })
        }
        await yieldToEvents()
        await options.whenNotOpening?.()
      }
      writer.close()
      writer = undefined
      options.emitProgress?.({ stagingId, step: 'copying', doneBytes: done, totalBytes: done })
      return { size: done, fallback }
    } catch (error) {
      writer?.close()
      fs.remove(stagingDir(stagingId))
      if (error instanceof HostServiceError) throw error
      if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while copying the book')
      throw new HostServiceError('WRITE_FAILED', 'The book could not be copied into the app')
    } finally {
      reader?.close()
      fs.discardUri(picked.uri)
      jobs.delete(stagingId)
    }
  }

  async function hashStaged(raw: unknown): Promise<{ sha256: string; size: number }> {
    const stagingId = requireUuid(argsObject(raw).stagingId, 'stagingId')
    const file = stagingFile(stagingId)
    const size = fs.fileSize(file)
    if (size === undefined) throw new HostServiceError('NOT_FOUND', 'Nothing is staged under this id')
    const job = startJob(stagingId)
    // Spec 016 (FR-003): native digest by path — one read of the copy, in parts, outside JS; no intermediate progress.
    // A digest that fails falls back to the chunked hash below.
    if (fs.digest) {
      try {
        options.emitProgress?.({ stagingId, step: 'hashing', doneBytes: 0, totalBytes: null })
        const sha256 = (await fs.digest(file)).toLowerCase()
        if (job.cancelled) throw new HostServiceError('CANCELLED', 'Import cancelled')
        if (/^[0-9a-f]{64}$/.test(sha256)) {
          jobs.delete(stagingId)
          return { sha256, size }
        }
        console.warn('[files] native digest returned an unexpected value; hashing in chunks')
      } catch (error) {
        if (error instanceof HostServiceError) {
          jobs.delete(stagingId)
          throw error
        }
        console.warn('[files] native digest failed; hashing in chunks', detail(error))
      }
    }
    let reader: ByteReader
    try {
      reader = fs.openRead(file)
    } catch (error) {
      jobs.delete(stagingId)
      throw error
    }
    try {
      const hash = new Sha256()
      let done = 0
      let reported = 0
      for (;;) {
        if (job.cancelled) throw new HostServiceError('CANCELLED', 'Import cancelled')
        const chunk = reader.read(FILE_LIMITS.chunkBytes)
        if (chunk.length === 0) break
        hash.update(chunk)
        done += chunk.length
        if (done - reported >= FILE_LIMITS.progressEveryBytes) {
          reported = done
          options.emitProgress?.({ stagingId, step: 'hashing', doneBytes: done, totalBytes: size })
        }
        await yieldToEvents()
        await options.whenNotOpening?.()
      }
      return { sha256: hash.digestHex(), size: done }
    } catch (error) {
      if (error instanceof HostServiceError) throw error
      throw new HostServiceError('READ_FAILED', 'The staged book could not be read')
    } finally {
      reader.close()
      jobs.delete(stagingId)
    }
  }

  async function commitStaged(raw: unknown): Promise<{ path: string }> {
    const args = argsObject(raw)
    const stagingId = requireUuid(args.stagingId, 'stagingId')
    const bookId = requireUuid(args.bookId, 'bookId')
    if (fs.fileSize(stagingFile(stagingId)) === undefined) throw new HostServiceError('NOT_FOUND', 'Nothing is staged under this id')
    if (fs.exists(bookDir(bookId))) throw new HostServiceError('ALREADY_EXISTS', 'A book folder with this id already exists')
    try {
      fs.mkdirp(bookDir(bookId))
      await fs.move(stagingFile(stagingId), bookFile(bookId))
    } catch (error) {
      fs.remove(bookDir(bookId))
      if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'The device ran out of space while saving the book')
      throw new HostServiceError('WRITE_FAILED', 'The book could not be moved into the library')
    }
    fs.remove(stagingDir(stagingId))
    return { path: bookFile(bookId) }
  }

  function discardStaged(raw: unknown): { discarded: true } {
    const stagingId = requireUuid(argsObject(raw).stagingId, 'stagingId')
    const job = jobs.get(stagingId)
    if (job) job.cancelled = true
    fs.remove(stagingDir(stagingId))
    return { discarded: true }
  }

  /** Stops a running `stage` / `hashStaged`; the job then fails with `CANCELLED` and removes its staging folder. */
  function cancel(raw: unknown): { cancelled: boolean } {
    const stagingId = requireUuid(argsObject(raw).stagingId, 'stagingId')
    const job = jobs.get(stagingId)
    if (job) job.cancelled = true
    return { cancelled: job !== undefined }
  }

  /** Spec 026: whether one chapter file of a multi-chapter audiobook is there (the player's preflight). */
  function trackExists(raw: unknown): { exists: boolean; size?: number } {
    const args = argsObject(raw)
    const bookId = requireUuid(args.bookId, 'bookId')
    if (typeof args.fileName !== 'string' || !TRACK_FILE_NAME.test(args.fileName)) {
      throw new HostServiceError('INVALID_ARGUMENT', 'fileName must be a chapter file name')
    }
    const size = fs.fileSize(`${bookTracksDir(bookId)}/${args.fileName}`)
    return size === undefined ? { exists: false } : { exists: true, size }
  }

  /** Only `books/{uuid}/` and `covers/{uuid}.png`: the id is a validated UUID, so nothing else can be named. */
  function removeBook(raw: unknown): { removed: true } {
    const bookId = requireUuid(argsObject(raw).bookId, 'bookId')
    fs.remove(bookDir(bookId))
    fs.remove(coverFile(bookId))
    return { removed: true }
  }

  function writeCover(raw: unknown): { path: string } {
    const args = argsObject(raw)
    const bookId = requireUuid(args.bookId, 'bookId')
    if (typeof args.base64 !== 'string' || args.base64.length > Math.ceil(FILE_LIMITS.coverMaxBytes / 3) * 4) {
      throw new HostServiceError('TOO_LARGE', 'A cover must be at most 4 MB')
    }
    const bytes = base64ToBytes(args.base64)
    if (!bytes || bytes.length <= PNG_MAGIC.length || PNG_MAGIC.some((b, i) => bytes[i] !== b)) {
      throw new HostServiceError('INVALID_ARGUMENT', 'A cover must be a PNG image')
    }
    if (!bookHasContent(fs, bookId)) throw new HostServiceError('NOT_FOUND', 'No book with this id')
    try {
      fs.mkdirp('covers')
      fs.writeFile(coverFile(bookId), bytes)
    } catch (error) {
      if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'There is not enough free space for the cover')
      throw new HostServiceError('WRITE_FAILED', 'The cover could not be saved')
    }
    return { path: coverFile(bookId) }
  }

  /** Startup: empties `staging/` (except running jobs), and removes book folders and covers that have no row. */
  function sweep(raw: unknown): { removed: number; interruptedImports: number } {
    const known = argsObject(raw).knownBookIds
    if (!Array.isArray(known) || !known.every((id) => typeof id === 'string')) {
      throw new HostServiceError('INVALID_ARGUMENT', 'knownBookIds must be a list of ids')
    }
    const keep = new Set((known as string[]).map((id) => id.toLowerCase()))
    let removed = 0
    for (const name of fs.list('staging')) {
      if (jobs.has(name.toLowerCase())) continue
      fs.remove(`staging/${name}`)
      removed++
    }
    let interruptedImports = 0
    for (const name of fs.list('books')) {
      if (isUuid(name) && keep.has(name.toLowerCase())) continue
      // Spec 026: an audiobook ZIP import stopped before its database write (the `.partial` marker).
      if (fs.exists(`books/${name}/.partial`)) interruptedImports++
      fs.remove(`books/${name}`)
      removed++
    }
    // Spec 026: ZIP import sessions live only as long as the page that opened them.
    if (fs.exists('zip-import')) {
      fs.remove('zip-import')
      removed++
    }
    for (const name of fs.list('covers')) {
      const id = name.endsWith('.png') ? name.slice(0, -4) : ''
      if (isUuid(id) && keep.has(id.toLowerCase())) continue
      fs.remove(`covers/${name}`)
      removed++
    }
    return { removed, interruptedImports }
  }

  /** Expo Go only: a book's bytes as base64, at most 1 MiB per call and 20 MB per book. Read only. */
  function readChunk(raw: unknown): { base64: string; eof: boolean; size: number } {
    const args = argsObject(raw)
    const bookId = requireUuid(args.bookId, 'bookId')
    const { offset, length } = args
    if (!Number.isSafeInteger(offset) || (offset as number) < 0) throw new HostServiceError('INVALID_ARGUMENT', 'offset must be a whole number')
    if (!Number.isSafeInteger(length) || (length as number) < 1 || (length as number) > DEV_CHUNK_MAX_BYTES) {
      throw new HostServiceError('INVALID_ARGUMENT', `length must be 1 to ${DEV_CHUNK_MAX_BYTES} bytes`)
    }
    const size = fs.fileSize(bookFile(bookId))
    if (size === undefined) throw new HostServiceError('NOT_FOUND', 'No book with this id')
    if (size > DEV_BOOK_MAX_BYTES) throw new HostServiceError('BOOK_TOO_LARGE_FOR_DEV', 'Books above 20 MB open only in the installed app, not in Expo Go')
    if ((offset as number) > size) throw new HostServiceError('INVALID_ARGUMENT', 'offset is past the end of the book')
    const take = Math.min(length as number, size - (offset as number))
    let bytes: Uint8Array
    try {
      bytes = take > 0 ? fs.readRange(bookFile(bookId), offset as number, take) : new Uint8Array(0)
    } catch {
      throw new HostServiceError('READ_FAILED', 'The book could not be read')
    }
    return { base64: bytesToBase64(bytes), eof: (offset as number) + bytes.length >= size, size }
  }

  /** Expo Go only: the cover as base64, for a `data:` URL (there are no cover routes without the local server). */
  function readCover(raw: unknown): { base64: string } | null {
    const bookId = requireUuid(argsObject(raw).bookId, 'bookId')
    const size = fs.fileSize(coverFile(bookId))
    if (size === undefined || size > FILE_LIMITS.coverMaxBytes) return null
    try {
      return { base64: bytesToBase64(fs.readRange(coverFile(bookId), 0, size)) }
    } catch {
      return null
    }
  }

  const methods: Record<string, (args: unknown) => unknown> = {
    pick,
    checkPick,
    releasePicks,
    stage,
    hashStaged,
    commitStaged,
    discardStaged,
    cancel,
    removeBook,
    trackExists,
    writeCover,
    sweep,
  }
  if (options.devChunks) Object.assign(methods, { readChunk, readCover })
  return methods
}
