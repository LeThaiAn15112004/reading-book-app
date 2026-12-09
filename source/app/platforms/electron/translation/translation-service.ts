import { app, type WebContents } from 'electron'
import path from 'node:path'
import { isOnline, resolveFailure } from '../network/connectivity-monitor'
import { removeTranslationModelFolder } from './translation-model-cleanup'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { resolveTranslationRoute, sanitizeTranslationInput } from '@core'
import { TranslationChannels } from '../ipc/channels'
import type {
  TranslateRequestDto,
  TranslateResultDto,
  TranslationErrorCode,
  TranslationProgressDto,
} from '../ipc/api-types'
import type { TranslationWorkerData, TranslationWorkerMessage, TranslationWorkerRequest } from './translation-job'
import { tMain } from '../i18n/main-translate'

/** Emitted next to main.js by the extra bundle entry in vite.config.ts. */
const WORKER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'translation.worker.js')

/** JS heap only — ONNX weights live in native memory outside this limit. */
const WORKER_HEAP_LIMIT_MB = 1024
/** Matches `LocalTranslationService`'s default input cap — reject before crossing threads. */
const MAX_INPUT_CHARS = 20_000

type Pending = {
  resolve: (result: TranslateResultDto) => void
  sender: WebContents
}

let worker: Worker | null = null
const pending = new Map<string, Pending>()

/**
 * Spec 020-7 FR-018i (parent FR-017 exception): a model download outlives the panel. Every window that asked for a model
 * watches its load: progress keeps reaching it after its request was cancelled (panel closed, another selection, another
 * language, book closed), until `ready` or a load failure. A window that never asked gets nothing.
 */
const modelWatchers = new Map<string, Set<WebContents>>()
/** Models being downloaded / loaded now (from the progress statuses): the worker must not be stopped under them. */
const loadingModels = new Set<string>()
/** Request id → its model, kept until the worker answers (also after a cancel), to tell which load failed. */
const requestModels = new Map<string, string>()
/** Codes of a request that failed because its model could not be loaded. */
const LOAD_FAILURES: ReadonlySet<TranslationErrorCode> = new Set<TranslationErrorCode>([
  'MODEL_LOAD_FAILED',
  'NETWORK_UNAVAILABLE',
  'WORKER_FAILED',
])

function watchModel(modelId: string, sender: WebContents): void {
  const watchers = modelWatchers.get(modelId) ?? new Set<WebContents>()
  watchers.add(sender)
  modelWatchers.set(modelId, watchers)
}

function clearModel(modelId: string): void {
  modelWatchers.delete(modelId)
  loadingModels.delete(modelId)
}

function fail(code: TranslationErrorCode, message: string): TranslateResultDto {
  return { state: 'error', code, message }
}

function failAllPending(message: string): void {
  for (const entry of pending.values()) entry.resolve(fail('WORKER_FAILED', message))
  pending.clear()
  // The worker is gone: so are its loads.
  modelWatchers.clear()
  loadingModels.clear()
  requestModels.clear()
}

/**
 * Spec 021 (US3, FR-007): models whose download stopped (connection lost, or cancelled) before they were complete. Their
 * folder is removed once no translation is pending and no model is loading (the worker is stopped first, so no file is
 * held open). A model that still finishes meanwhile (its load went on for another window, FR-018i) is kept.
 */
const partialModels = new Set<string>()
let cleanupTimer: ReturnType<typeof setTimeout> | null = null
const CLEANUP_RETRY_MS = 1_000
/** Give up after this long (the next download completes the model's missing files anyway). */
const CLEANUP_GIVE_UP_MS = 5 * 60_000
let cleanupStartedAt = 0

function scheduleCleanup(): void {
  if (cleanupTimer || partialModels.size === 0) return
  cleanupTimer = setTimeout(() => {
    cleanupTimer = null
    void runCleanup()
  }, CLEANUP_RETRY_MS)
}

async function runCleanup(): Promise<void> {
  if (partialModels.size === 0) return
  if (!releaseTranslationWorker()) {
    if (Date.now() - cleanupStartedAt > CLEANUP_GIVE_UP_MS) {
      partialModels.clear()
      return
    }
    scheduleCleanup()
    return
  }
  const models = [...partialModels]
  partialModels.clear()
  for (const modelId of models) {
    await removeTranslationModelFolder(getTranslationModelsDir(), modelId).catch((err: unknown) => {
      console.warn('[translation] could not remove a stopped model download', err)
    })
  }
}

/**
 * Spec 021 (US3): forget the files of a model whose download stopped. Waits until `releaseTranslationWorker()` can stop
 * the worker (nothing pending, nothing loading), then removes `{models}/<org>/<name>`; an unsafe id is refused there.
 */
/** Spec 021 (US3): a model whose stopped download is waiting to be removed — Settings → Storage does not list it. */
export function isPartialTranslationModel(modelId: string): boolean {
  return partialModels.has(modelId)
}

export function removePartialTranslationModel(modelId: string): void {
  if (partialModels.size === 0) cleanupStartedAt = Date.now()
  partialModels.add(modelId)
  scheduleCleanup()
}

function handleProgress(message: Extract<TranslationWorkerMessage, { type: 'progress' }>): void {
  const { modelId, event } = message
  // A model that finished loading is complete on disk: nothing to clean up.
  if (event.status === 'ready') partialModels.delete(modelId)
  const targets = new Set<WebContents>(modelWatchers.get(modelId) ?? [])
  const entry = pending.get(message.id)
  if (entry) targets.add(entry.sender)
  // A load nobody waits on or watches (it failed, or its window closed) is not tracked: it cannot block a removal.
  if (targets.size === 0) {
    loadingModels.delete(modelId)
    return
  }
  if (event.status === 'ready') loadingModels.delete(modelId)
  else loadingModels.add(modelId)
  const progress: TranslationProgressDto = { requestId: message.id, modelId, ...event }
  for (const sender of targets) {
    if (!sender.isDestroyed()) sender.send(TranslationChannels.progress, progress)
  }
  if (event.status === 'ready') clearModel(modelId)
}

function handleWorkerMessage(message: TranslationWorkerMessage): void {
  if (message.type === 'progress') {
    handleProgress(message)
    return
  }
  const modelId = requestModels.get(message.id)
  requestModels.delete(message.id)
  if (modelId !== undefined) {
    // A result means the model is in memory; a load failure ends the load (FR-018i: the watchers stop there).
    if (message.type === 'result') {
      loadingModels.delete(modelId)
      partialModels.delete(modelId)
    }
    else if (LOAD_FAILURES.has(message.code)) clearModel(modelId)
    // Refused before anything started (offline, not on the device): drop the watch this request added — unless the
    // same model is downloading for an earlier request, whose watchers must keep getting its progress.
    else if (message.code === 'MODEL_DOWNLOAD_OFFLINE' && !loadingModels.has(modelId)) clearModel(modelId)
  }
  if (message.type === 'error' && message.wasDownloading && modelId !== undefined) {
    // Spec 021 (US3): the download stopped before the model was complete — its files go, so nothing partial stays.
    if (message.code === 'NETWORK_UNAVAILABLE' || message.code === 'ABORTED') removePartialTranslationModel(modelId)
    // The connection was lost mid-download (the worker's fetch is not the one the monitor hears): let it decide.
    if (message.code === 'NETWORK_UNAVAILABLE') void resolveFailure({ kind: 'connection-lost', started: true })
  }
  const entry = pending.get(message.id)
  if (!entry) return
  pending.delete(message.id)
  entry.resolve(
    message.type === 'result'
      ? { state: 'ok', text: message.text, modelId: message.modelId, durationMs: message.durationMs }
      : fail(message.code, message.message),
  )
}

/** Directory where downloaded translation models persist (`<org>/<model>` sub-folders). */
export function getTranslationModelsDir(): string {
  return path.join(app.getPath('userData'), 'models')
}

/**
 * Stop the idle worker so no loaded model keeps its files in use (before removing a model). The
 * next translation respawns it. Returns false while a translation is pending, and (020-7 FR-018i) while a model is
 * being downloaded / loaded — even one whose request was cancelled — so removing another model never kills a download.
 */
export function releaseTranslationWorker(): boolean {
  if (pending.size > 0 || loadingModels.size > 0) return false
  const current = worker
  worker = null
  if (current) void current.terminate()
  return true
}

/** Started on the first translation, never at app launch. */
function ensureWorker(): Worker {
  if (worker) return worker
  const data: TranslationWorkerData = { cacheDir: getTranslationModelsDir() }
  const created = new Worker(WORKER_PATH, {
    workerData: data,
    resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_LIMIT_MB },
  })
  created.on('message', handleWorkerMessage)
  created.on('error', (err) => {
    if (worker === created) worker = null
    failAllPending(`Translation worker crashed: ${err instanceof Error ? err.message : String(err)}`)
  })
  created.on('exit', (code) => {
    // A crash / OOM: the next request respawns a fresh worker.
    if (worker === created) worker = null
    failAllPending(`Translation worker exited with code ${code}`)
  })
  worker = created
  return created
}

function post(message: TranslationWorkerRequest): void {
  ensureWorker().postMessage(message)
}

export function translate(request: TranslateRequestDto, sender: WebContents): Promise<TranslateResultDto> {
  const { requestId, text, sourceLang, targetLang } = request
  if (sourceLang === targetLang) {
    return Promise.resolve(fail('SAME_LANGUAGE', tMain('main.messages.translation.sameLanguage')))
  }
  const route = resolveTranslationRoute(sourceLang, targetLang)
  if (!route) {
    return Promise.resolve(fail('UNSUPPORTED_LANGUAGE', `No model for ${sourceLang} → ${targetLang}.`))
  }
  const clean = sanitizeTranslationInput(text)
  if (!clean) return Promise.resolve(fail('INVALID_ARGUMENT', tMain('main.messages.translation.nothing')))
  if (clean.length > MAX_INPUT_CHARS) {
    return Promise.resolve(
      fail('INVALID_ARGUMENT', `Selection is too long (${clean.length} characters, limit ${MAX_INPUT_CHARS}).`),
    )
  }
  // A reused id would orphan the earlier promise — settle it first.
  pending.get(requestId)?.resolve(fail('ABORTED', 'Superseded by a newer request.'))

  return new Promise<TranslateResultDto>((resolve) => {
    pending.set(requestId, { resolve, sender })
    requestModels.set(requestId, route.modelId)
    watchModel(route.modelId, sender)
    try {
      // Spec 021 (R7): the worker downloads a missing pair only while Main's connectivity state is online.
      post({ type: 'translate', id: requestId, text: clean, route, allowDownload: isOnline() })
    } catch (err) {
      pending.delete(requestId)
      requestModels.delete(requestId)
      resolve(fail('WORKER_FAILED', err instanceof Error ? err.message : String(err)))
    }
  })
}

export function cancelTranslation(requestId: string): void {
  const entry = pending.get(requestId)
  if (!entry) return
  pending.delete(requestId)
  entry.resolve(fail('ABORTED', tMain('main.messages.translation.cancelled')))
  worker?.postMessage({ type: 'cancel', id: requestId } satisfies TranslationWorkerRequest)
}

/** Drop requests from a window that is going away (its promises can't be delivered anyway). */
export function cancelTranslationsFor(sender: WebContents): void {
  for (const [id, entry] of pending) {
    if (entry.sender === sender) cancelTranslation(id)
  }
  // A closed window stops watching its loads (the load itself goes on).
  for (const watchers of modelWatchers.values()) watchers.delete(sender)
}

/** Stop the worker on app quit so ONNX threads can't outlive the process. */
export function disposeTranslationWorker(): void {
  const current = worker
  worker = null
  failAllPending('App is quitting.') // i18n-ignore: ABORTED while quitting, never shown
  void current?.terminate()
}
