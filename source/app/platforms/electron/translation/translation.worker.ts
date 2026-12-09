/**
 * Worker-thread entry: hosts the translation model. Built as its own bundle entry (see
 * vite.config.ts) and started by translation-service.ts. Must not import `electron`.
 *
 * ONNX inference is seconds of solid CPU per paragraph — on the Main thread it would freeze every
 * window. Here it only blocks this thread, and the SDK's `LocalTranslationService` serializes
 * requests, so two quick selections never run two inferences side by side.
 */
import { parentPort, workerData } from 'node:worker_threads'
import {
  LocalTranslationService,
  createConsoleLogger,
  isSdkError,
  type TranslationLoadProgress,
} from '@core'
import { createTransformersTranslationEngineLoader, isTranslationModelCached } from '../host-adapters/translation'
import type { TranslationErrorCode } from '../ipc/api-types'
import type {
  TranslationWorkerData,
  TranslationWorkerMessage,
  TranslationWorkerRequest,
} from './translation-job'

/** Free the model after this long without a request; the next one reloads it from disk cache. */
const IDLE_UNLOAD_MS = 5 * 60_000
/** Byte-progress events arrive per network chunk — forward at most this often per request. */
const PROGRESS_INTERVAL_MS = 120

const KNOWN_CODES = new Set<TranslationErrorCode>([
  'NETWORK_UNAVAILABLE',
  'MODEL_DOWNLOAD_OFFLINE',
  'MODEL_LOAD_FAILED',
  'TRANSLATION_FAILED',
  'INVALID_ARGUMENT',
  'ABORTED',
])

const { cacheDir } = workerData as TranslationWorkerData
const logger = createConsoleLogger('[translation-worker]')
/**
 * Spec 021: models known to be complete on disk. Their load is disk-only (`local_files_only`), so a pair already on the
 * device never touches the network. Kept per model, not as one flag: a flag shared by every request let one request's
 * choice reach another request's load (and turned a running download off).
 */
const onDisk = new Set<string>()
const loadEngine = createTransformersTranslationEngineLoader({ cacheDir, offlineOnly: (modelId) => onDisk.has(modelId) })
const inflight = new Map<string, AbortController>()

/**
 * One resident model at a time: an OPUS pair is a few hundred MB of RAM, NLLB over a GB. Switching
 * language pair disposes the previous model once its running inference drains (its queued
 * requests reject with DISPOSED — the renderer has already moved on from them).
 */
let resident: LocalTranslationService | null = null

/**
 * Spec 020-7 FR-018i: a previous model that is still LOADING (its files downloading) when the pair changes is parked, not
 * disposed, so its download completes and keeps reporting progress. When its load settles it is unloaded, then disposed
 * (the files stay on disk, the weights are freed). A request for a parked model takes it back as the resident one.
 */
const parked = new Map<string, { service: LocalTranslationService; stopWatching: () => void }>()

function retire(service: LocalTranslationService): void {
  if (service.status !== 'loading') {
    void service.dispose()
    return
  }
  const stopWatching = service.onStatusChange((status) => {
    if (status === 'loading') return
    const entry = parked.get(service.modelId)
    if (!entry || entry.service !== service) return // taken back meanwhile
    parked.delete(service.modelId)
    entry.stopWatching()
    void service.unload().then(() => service.dispose())
  })
  parked.get(service.modelId)?.stopWatching()
  parked.set(service.modelId, { service, stopWatching })
}

function serviceFor(modelId: string): LocalTranslationService {
  if (resident && resident.modelId === modelId && resident.status !== 'disposed') return resident
  const previous = resident
  const back = parked.get(modelId)
  if (back && back.service.status !== 'disposed') {
    parked.delete(modelId)
    back.stopWatching()
    resident = back.service
  } else {
    resident = new LocalTranslationService({ loadEngine, modelId, idleUnloadMs: IDLE_UNLOAD_MS, logger })
  }
  if (previous) retire(previous)
  return resident
}

function post(message: TranslationWorkerMessage): void {
  parentPort?.postMessage(message)
}

function throttledProgress(id: string, modelId: string): (event: TranslationLoadProgress) => void {
  let lastSent = 0
  return (event) => {
    const isByteProgress = event.status === 'progress' || event.status === 'total'
    const now = Date.now()
    const finished = event.progress !== undefined && event.progress >= 100
    if (isByteProgress && !finished && now - lastSent < PROGRESS_INTERVAL_MS) return
    lastSent = now
    post({ type: 'progress', id, modelId, event })
  }
}

async function translate(request: Extract<TranslationWorkerRequest, { type: 'translate' }>): Promise<void> {
  const { id, text, route, allowDownload } = request
  const controller = new AbortController()
  inflight.set(id, controller)
  /** Spec 021: the model was not on the device — this request may be downloading it. */
  let downloading = false
  try {
    // A model already in memory needs no disk check: it is used as it is.
    const inMemory = resident?.modelId === route.modelId && resident.status === 'ready'
    if (!inMemory) {
      // Spec 021 (FR-008): a pair that is not on the device is never downloaded while offline — nothing starts.
      const cached = await isTranslationModelCached(route.modelId, cacheDir)
      if (!cached && !allowDownload) {
        post({ type: 'error', id, code: 'MODEL_DOWNLOAD_OFFLINE', message: 'translation model not on this device' })
        return
      }
      if (cached) onDisk.add(route.modelId)
      else onDisk.delete(route.modelId)
      downloading = !cached
    }
    const result = await serviceFor(route.modelId).translate({
      text,
      sourceLang: route.sourceLang,
      targetLang: route.targetLang,
      signal: controller.signal,
      onLoadProgress: throttledProgress(id, route.modelId),
    })
    // Loaded (downloaded if it had to be): its files are on disk now, so a reload after the idle unload is disk-only.
    onDisk.add(result.modelId)
    post({ type: 'result', id, text: result.text, modelId: result.modelId, durationMs: result.durationMs })
  } catch (error) {
    const code: TranslationErrorCode =
      isSdkError(error) && KNOWN_CODES.has(error.code as TranslationErrorCode)
        ? (error.code as TranslationErrorCode)
        : isSdkError(error) && error.code === 'DISPOSED'
          ? 'ABORTED'
          : 'TRANSLATION_FAILED'
    const message = error instanceof Error ? error.message : String(error)
    if (code !== 'ABORTED') logger.warn('translation failed', { code, message, modelId: route.modelId })
    post({ type: 'error', id, code, message, ...(downloading ? { wasDownloading: true } : {}) })
  } finally {
    inflight.delete(id)
  }
}

parentPort?.on('message', (request: TranslationWorkerRequest) => {
  if (request.type === 'cancel') {
    inflight.get(request.id)?.abort()
    return
  }
  void translate(request)
})
