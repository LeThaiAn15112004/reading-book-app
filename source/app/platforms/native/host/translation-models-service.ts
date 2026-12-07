/**
 * Spec 020-7 (T031 / T040, research R3 / R10 / R11, `contracts/host-translation-models.md`): the host owns the
 * translation model files on the phone and downloads them — never by itself, only the models the reader confirmed, one at
 * a time in a line, in the background inside the app.
 *
 * - The WebView sends the model's manifest entry (read from core); the host validates its SHAPE and builds every path and
 *   URL itself (`https://huggingface.co/{modelId}/resolve/{revision}/{path}`). It imports no core (OD-1): the bounds below
 *   are literal copies, each naming its core source.
 * - Only the head of the line downloads: ranged 4 MiB requests appended to `models/.partial/{org}/{name}/{file}`, each
 *   file hashed as it arrives (`Sha256`); a resumed file is re-hashed from disk first. A file whose size and hash match
 *   moves to `models/{org}/{name}/{file}`; when all have, the model is `ready` and the next one starts. A partial model is
 *   never served (the loopback route serves final files only).
 * - Pauses between chunks when the app goes to the background (`active` resumes) or the connection is lost (resumes when
 *   it is back, or on `active`); the line does not move while paused. A restart resumes the head without a new prompt.
 * - A hash mismatch or an HTTP 4xx (not 416) deletes the model's partial files and sets it back to `missing` with the
 *   reason (Retry); not enough space sets it aside with `no_space`. The next model starts.
 * - Events `translationModels { type: 'changed', status }`: on every state change, at most every 500 ms while bytes
 *   arrive, and once more on `ready`.
 *
 * Plain TypeScript: the device parts (file system, fetch, network, lifecycle) are injected, so the vitest suite runs it.
 */
import type { ByteWriter } from './file-service'
import { HostServiceError } from './protocol'
import { Sha256 } from './sha256'
import {
  MODELS_DIR,
  PARTIAL_DIR,
  partialFilePath,
  readModelsState,
  readyFilePath,
  writeModelsState,
  type ModelsFileFs,
  type ModelsStateFile,
  type StoredModel,
} from './translation-models-file'

/** Same list as core `MODEL_FILE_SET` (app-models/phone-translation.ts). */
export const MODEL_FILE_SET: readonly string[] = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
]
/** Same margin as core `DOWNLOAD_SPACE_MARGIN_BYTES` (app-models/phone-translation.ts). */
export const SPACE_MARGIN_BYTES = 200 * 1024 * 1024
export const CHUNK_BYTES = 4 * 1024 * 1024
export const EVENT_INTERVAL_MS = 500
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024
const MAX_MODEL_BYTES = 3 * 1024 * 1024 * 1024
const MODEL_ID_RE = /^[A-Za-z0-9-]{1,64}\/[A-Za-z0-9._-]{1,96}$/
const REVISION_RE = /^[0-9a-f]{40}$/
const SHA256_RE = /^[0-9a-f]{64}$/
const HUB = 'https://huggingface.co'
/** A transient error (5xx / dropped connection while still connected) is retried this many times before pausing. */
const TRANSIENT_RETRIES = 3

export type ModelState = 'missing' | 'waiting' | 'downloading' | 'paused' | 'ready'

/** Same shape as core `ModelStatus` (app-models/phone-translation.ts). */
export interface ModelStatus {
  modelId: string
  state: ModelState
  totalBytes: number
  doneBytes: number
  pausedBecause?: 'background' | 'offline'
  failed?: { reason: 'hash_mismatch' | 'http_4xx' | 'no_space' }
  linePosition?: number
}

export type TranslationModelsEvent = { type: 'changed'; status: ModelStatus }

export interface ModelsFs extends ModelsFileFs {
  exists(rel: string): boolean
  mkdirp(rel: string): void
  /** Opens a file for appending (created when missing). */
  openAppend(rel: string): ByteWriter
  availableBytes(): number
}

export interface FetchResponse {
  status: number
  /** The final URL after redirects (absent in some fakes). */
  url?: string
  arrayBuffer(): Promise<ArrayBuffer>
}
export type ModelFetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<FetchResponse>

export interface NetworkSource {
  info(): Promise<{ connected: boolean; cellular: boolean }>
  /** Called when the connection comes and goes. */
  onChange(listener: (connected: boolean) => void): () => void
}

export interface LifecycleSource {
  onChange(listener: (state: 'background' | 'active') => void): () => void
}

export interface TranslationModelsServiceOptions {
  fs: ModelsFs
  fetch: ModelFetch
  network: NetworkSource
  lifecycle: LifecycleSource
  emit: (event: TranslationModelsEvent) => void
  now?: () => number
  /** Lets other host messages through between chunks. */
  yieldToEvents?: () => Promise<void>
  /** Delay before retrying a transient failure. */
  sleep?: (ms: number) => Promise<void>
  /** Bytes per ranged request (tests use a small one). */
  chunkBytes?: number
}

type DownloadArgs = { modelId: string; revision: string; files: { path: string; sizeBytes: number; sha256: string }[] }

function invalid(message: string): never {
  throw new HostServiceError('INVALID_ARGUMENT', message)
}

function checkModelId(value: unknown): string {
  if (typeof value !== 'string' || !MODEL_ID_RE.test(value) || value.includes('..')) invalid('modelId must be "org/name"')
  return value
}

/** The manifest entry's shape (contract table), or the reason it is refused. */
export function validateDownload(raw: unknown): DownloadArgs | string {
  if (!raw || typeof raw !== 'object') return 'arguments must be an object'
  const args = raw as Record<string, unknown>
  if (typeof args.modelId !== 'string' || !MODEL_ID_RE.test(args.modelId) || args.modelId.includes('..')) return 'bad modelId'
  if (typeof args.revision !== 'string' || !REVISION_RE.test(args.revision)) return 'bad revision'
  if (!Array.isArray(args.files) || args.files.length < 1 || args.files.length > 8) return 'files must have 1–8 entries'
  const files: DownloadArgs['files'] = []
  const seen = new Set<string>()
  let total = 0
  for (const f of args.files as unknown[]) {
    if (!f || typeof f !== 'object') return 'bad file entry'
    const file = f as Record<string, unknown>
    if (typeof file.path !== 'string' || !MODEL_FILE_SET.includes(file.path)) return 'file path not allowed'
    if (seen.has(file.path)) return 'duplicate file'
    seen.add(file.path)
    if (typeof file.sizeBytes !== 'number' || !Number.isInteger(file.sizeBytes) || file.sizeBytes < 1 || file.sizeBytes > MAX_FILE_BYTES) {
      return 'bad sizeBytes'
    }
    if (typeof file.sha256 !== 'string' || !SHA256_RE.test(file.sha256)) return 'bad sha256'
    total += file.sizeBytes
    files.push({ path: file.path, sizeBytes: file.sizeBytes, sha256: file.sha256 })
  }
  if (total > MAX_MODEL_BYTES) return 'model too large'
  return { modelId: args.modelId, revision: args.revision, files }
}

const totalOf = (model: StoredModel) => model.files.reduce((sum, f) => sum + f.sizeBytes, 0)

class Interrupted extends Error {
  constructor(readonly why: 'paused' | 'cancelled') {
    super(why)
  }
}

export function createTranslationModelsService(options: TranslationModelsServiceOptions) {
  const { fs, network, emit } = options
  const now = options.now ?? (() => Date.now())
  const yieldToEvents = options.yieldToEvents ?? (() => Promise.resolve())
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const chunkBytes = options.chunkBytes ?? CHUNK_BYTES

  let state: ModelsStateFile = readModelsState(fs)
  let backgrounded = false
  let offline = false
  let running: Promise<void> | null = null
  let rerun = false
  let currentAbort: AbortController | null = null
  const lastEmit = new Map<string, number>()

  // ── state ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const persist = () => writeModelsState(fs, state)

  function statusOf(modelId: string): ModelStatus {
    const model = state.models[modelId]
    if (!model) return { modelId, state: 'missing', totalBytes: 0, doneBytes: 0 }
    const status: ModelStatus = { modelId, state: model.state, totalBytes: totalOf(model), doneBytes: model.doneBytes }
    if (model.state === 'paused' && model.pausedBecause) status.pausedBecause = model.pausedBecause
    if (model.failed) status.failed = { reason: model.failed.reason }
    const at = state.line.indexOf(modelId)
    if (at >= 0) status.linePosition = at
    return status
  }

  function announce(modelId: string, force = true): void {
    const t = now()
    if (!force && t - (lastEmit.get(modelId) ?? -Infinity) < EVENT_INTERVAL_MS) return
    lastEmit.set(modelId, t)
    emit({ type: 'changed', status: statusOf(modelId) })
  }

  /** Bytes already on disk for a model: final files + partial files. */
  function bytesOnDisk(modelId: string, model: StoredModel): number {
    let done = 0
    for (const f of model.files) {
      const final = fs.fileSize(readyFilePath(modelId, f.path))
      if (final === f.sizeBytes) done += final
      else done += Math.min(fs.fileSize(partialFilePath(modelId, f.path)) ?? 0, f.sizeBytes)
    }
    return done
  }

  function dropPartials(modelId: string): void {
    fs.remove(`${PARTIAL_DIR}/${modelId}`)
  }

  /** A model that will not become ready (failed / cancelled): its partial AND already-finished files go. */
  function dropUnready(modelId: string): void {
    dropPartials(modelId)
    fs.remove(`${MODELS_DIR}/${modelId}`)
  }

  async function setAside(modelId: string, next: Partial<StoredModel>, deletePartials: boolean): Promise<void> {
    const model = state.models[modelId]
    state.line = state.line.filter((id) => id !== modelId)
    if (deletePartials) dropUnready(modelId)
    if (model) Object.assign(model, next)
    await persist()
    announce(modelId)
    // Every waiting model moved up one place.
    for (const id of state.line) announce(id)
  }

  // ── the download loop (head of the line only) ────────────────────────────────────────────────────────────────────
  function kick(): void {
    if (running) {
      rerun = true
      return
    }
    running = runLine().finally(() => {
      running = null
      if (rerun) {
        rerun = false
        kick()
      }
    })
  }

  async function runLine(): Promise<void> {
    for (;;) {
      if (backgrounded || offline) return
      const head = state.line[0]
      if (!head) return
      const outcome = await downloadModel(head)
      if (outcome === 'paused') return
    }
  }

  function checkInterrupt(modelId: string): void {
    if (state.line[0] !== modelId) throw new Interrupted('cancelled')
    if (backgrounded || offline) throw new Interrupted('paused')
  }

  async function pause(modelId: string, because: 'background' | 'offline'): Promise<void> {
    const model = state.models[modelId]
    if (!model) return
    model.state = 'paused'
    model.pausedBecause = because
    await persist()
    announce(modelId)
  }

  async function downloadModel(modelId: string): Promise<'done' | 'paused' | 'failed' | 'cancelled'> {
    const model = state.models[modelId]
    if (!model) {
      state.line = state.line.filter((id) => id !== modelId)
      return 'cancelled'
    }
    model.state = 'downloading'
    model.pausedBecause = null
    model.failed = null
    model.doneBytes = bytesOnDisk(modelId, model)
    await persist()
    announce(modelId)
    try {
      for (const file of model.files) {
        const finalPath = readyFilePath(modelId, file.path)
        if (fs.fileSize(finalPath) === file.sizeBytes) continue
        // Space for what is left of the model, plus the margin (R10), before each file.
        const remaining = totalOf(model) - bytesOnDisk(modelId, model)
        if (fs.availableBytes() < remaining + SPACE_MARGIN_BYTES) {
          await setAside(modelId, { state: 'paused', pausedBecause: null, failed: { reason: 'no_space' } }, false)
          return 'failed'
        }
        const verdict = await downloadFile(modelId, model, file)
        if (verdict === 'no_space') {
          // The disk filled up while writing: like the check above, set aside with what is already there.
          await setAside(modelId, { state: 'paused', pausedBecause: null, failed: { reason: 'no_space' } }, false)
          return 'failed'
        }
        if (verdict !== 'ok') {
          await setAside(modelId, { state: 'missing', pausedBecause: null, failed: { reason: verdict } }, true)
          return 'failed'
        }
      }
    } catch (error) {
      if (error instanceof Interrupted) {
        if (error.why === 'cancelled') {
          // Cancelled meanwhile: `cancel` already took it out of the line and the state; its partial files go now.
          if (!state.line.includes(modelId)) dropUnready(modelId)
          return 'cancelled'
        }
        await pause(modelId, backgrounded ? 'background' : 'offline')
        return 'paused'
      }
      throw error
    }
    model.state = 'ready'
    model.doneBytes = totalOf(model)
    model.pausedBecause = null
    model.failed = null
    state.line = state.line.filter((id) => id !== modelId)
    dropPartials(modelId)
    await persist()
    announce(modelId)
    for (const id of state.line) announce(id)
    return 'done'
  }

  /** Re-hashes what a partial file already holds (the hash state is not persisted). */
  function rehash(path: string, length: number): Sha256 {
    const hash = new Sha256()
    for (let offset = 0; offset < length; offset += chunkBytes) {
      hash.update(fs.readRange(path, offset, Math.min(chunkBytes, length - offset)))
    }
    return hash
  }

  async function fetchChunk(url: string, from: number, to: number, modelId: string): Promise<FetchResponse> {
    for (let attempt = 0; ; attempt++) {
      checkInterrupt(modelId)
      const abort = new AbortController()
      currentAbort = abort
      try {
        const response = await options.fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal: abort.signal })
        if (response.status >= 500 || response.status === 429) throw new Error(`HTTP ${response.status}`)
        return response
      } catch (error) {
        checkInterrupt(modelId)
        const info = await network.info().catch(() => ({ connected: false, cellular: false }))
        if (!info.connected || attempt >= TRANSIENT_RETRIES) {
          offline = true
          throw new Interrupted('paused')
        }
        void error
        await sleep(1000 * 2 ** attempt)
      } finally {
        if (currentAbort === abort) currentAbort = null
      }
    }
  }

  async function downloadFile(
    modelId: string,
    model: StoredModel,
    file: StoredModel['files'][number],
  ): Promise<'ok' | 'hash_mismatch' | 'http_4xx' | 'no_space'> {
    const partial = partialFilePath(modelId, file.path)
    const url = `${HUB}/${modelId}/resolve/${model.revision}/${file.path}`
    fs.mkdirp(partial.slice(0, partial.lastIndexOf('/')))
    let length = fs.fileSize(partial) ?? 0
    if (length > file.sizeBytes) {
      fs.remove(partial)
      length = 0
    }
    let hash = length > 0 ? rehash(partial, length) : new Sha256()
    let restartedFor416 = false
    while (length < file.sizeBytes) {
      checkInterrupt(modelId)
      const to = Math.min(length + chunkBytes, file.sizeBytes) - 1
      const response = await fetchChunk(url, length, to, modelId)
      checkInterrupt(modelId)
      if (response.url && !response.url.startsWith('https://')) return 'http_4xx'
      if (response.status === 416) {
        if (restartedFor416) return 'http_4xx'
        restartedFor416 = true
        fs.remove(partial)
        length = 0
        hash = new Sha256()
        continue
      }
      if (response.status >= 400) return 'http_4xx'
      if (response.status === 200 && length > 0) {
        // The server ignored the range on a resume: start this file again from its first byte.
        fs.remove(partial)
        length = 0
        hash = new Sha256()
        continue
      }
      if (response.status !== 200 && response.status !== 206) return 'http_4xx'
      const bytes = new Uint8Array(await response.arrayBuffer())
      checkInterrupt(modelId)
      if (bytes.length === 0 || length + bytes.length > file.sizeBytes) return 'hash_mismatch'
      try {
        const writer = fs.openAppend(partial)
        try {
          writer.write(bytes)
        } finally {
          writer.close()
        }
      } catch (error) {
        return /ENOSPC|no space/i.test(error instanceof Error ? error.message : String(error)) ? 'no_space' : 'hash_mismatch'
      }
      // The hash covers the bytes received; the file must also hold them, or a model could turn `ready` with files
      // that never reached the disk (a write that did not land).
      if (fs.fileSize(partial) !== length + bytes.length) return 'hash_mismatch'
      hash.update(bytes)
      length += bytes.length
      model.doneBytes += bytes.length
      announce(modelId, false)
      await yieldToEvents()
    }
    if (hash.digestHex() !== file.sha256) return 'hash_mismatch'
    const finalPath = readyFilePath(modelId, file.path)
    fs.mkdirp(finalPath.slice(0, finalPath.lastIndexOf('/')))
    fs.remove(finalPath)
    await fs.move(partial, finalPath)
    return 'ok'
  }

  // ── lifecycle and network ────────────────────────────────────────────────────────────────────────────────────────
  options.lifecycle.onChange((lifecycle) => {
    if (lifecycle === 'background') {
      backgrounded = true
      return
    }
    backgrounded = false
    // Back in the app: a download paused offline is tried again too.
    offline = false
    resumePaused()
  })
  network.onChange((connected) => {
    if (!connected) return
    if (!offline) return
    offline = false
    resumePaused()
  })

  function resumePaused(): void {
    const head = state.line[0]
    if (head && state.models[head]?.state === 'paused') {
      state.models[head]!.state = 'waiting'
      state.models[head]!.pausedBecause = null
    }
    kick()
  }

  // ── requests ─────────────────────────────────────────────────────────────────────────────────────────────────────
  return {
    /** Start-up: the line resumes with its head, without a new prompt (FR-018e). */
    start(): void {
      for (const id of state.line) {
        const model = state.models[id]!
        model.doneBytes = bytesOnDisk(id, model)
        if (model.state === 'downloading' || model.state === 'paused') {
          model.state = 'waiting'
          model.pausedBecause = null
        }
      }
      if (state.line.length > 0) kick()
    },

    /** Resolves when the running line settles (tests). */
    async idle(): Promise<void> {
      while (running) await running
    },

    list(): { models: ModelStatus[]; totalReadyBytes: number } {
      const ids = Object.keys(state.models)
      const ready = ids.filter((id) => state.models[id]!.state === 'ready').sort()
      const rest = ids.filter((id) => !ready.includes(id) && !state.line.includes(id)).sort()
      const models = [...ready, ...state.line, ...rest].map(statusOf)
      const totalReadyBytes = ready.reduce((sum, id) => sum + totalOf(state.models[id]!), 0)
      return { models, totalReadyBytes }
    },

    status(raw: unknown): ModelStatus {
      return statusOf(checkModelId((raw as { modelId?: unknown } | null)?.modelId))
    },

    async download(raw: unknown): Promise<{ ok: true; status: ModelStatus } | { ok: false; code: 'INVALID_ARGUMENT' | 'NO_SPACE' | 'ALREADY_READY' }> {
      const args = validateDownload(raw)
      if (typeof args === 'string') return { ok: false, code: 'INVALID_ARGUMENT' }
      const { modelId } = args
      const existing = state.models[modelId]
      if (existing?.state === 'ready') return { ok: false, code: 'ALREADY_READY' }
      if (state.line.includes(modelId)) return { ok: true, status: statusOf(modelId) }
      if (existing && existing.revision !== args.revision) dropUnready(modelId)
      const model: StoredModel = {
        revision: args.revision,
        files: args.files,
        state: 'waiting',
        pausedBecause: null,
        doneBytes: 0,
        failed: null,
      }
      model.doneBytes = bytesOnDisk(modelId, model)
      if (fs.availableBytes() < totalOf(model) - model.doneBytes + SPACE_MARGIN_BYTES) return { ok: false, code: 'NO_SPACE' }
      state.models[modelId] = model
      state.line.push(modelId)
      await persist()
      announce(modelId)
      kick()
      return { ok: true, status: statusOf(modelId) }
    },

    async cancel(raw: unknown): Promise<{ ok: true }> {
      const modelId = checkModelId((raw as { modelId?: unknown } | null)?.modelId)
      const model = state.models[modelId]
      if (!model || model.state === 'ready') return { ok: true }
      const wasHead = state.line[0] === modelId
      state.line = state.line.filter((id) => id !== modelId)
      delete state.models[modelId]
      if (wasHead) currentAbort?.abort()
      if (!wasHead || !running) dropUnready(modelId)
      await persist()
      announce(modelId)
      for (const id of state.line) announce(id)
      // The head left: the next model starts (the running loop notices at its next check, or a new one starts).
      kick()
      return { ok: true }
    },

    async remove(raw: unknown): Promise<{ ok: true; freedBytes: number } | { ok: false; code: 'NOT_READY' }> {
      const modelId = checkModelId((raw as { modelId?: unknown } | null)?.modelId)
      const model = state.models[modelId]
      if (!model || model.state !== 'ready') return { ok: false, code: 'NOT_READY' }
      const freedBytes = model.files.reduce((sum, f) => sum + (fs.fileSize(readyFilePath(modelId, f.path)) ?? 0), 0)
      fs.remove(`${MODELS_DIR}/${modelId}`)
      dropPartials(modelId)
      delete state.models[modelId]
      await persist()
      announce(modelId)
      return { ok: true, freedBytes }
    },

    networkInfo: () => network.info(),

    storageInfo: () => ({ freeBytes: fs.availableBytes() }),
  }
}

export type TranslationModelsService = ReturnType<typeof createTranslationModelsService>
