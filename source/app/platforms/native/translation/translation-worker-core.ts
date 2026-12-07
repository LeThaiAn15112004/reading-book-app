/**
 * Spec 020-7 (T034): the logic of the phone's translation worker, without the worker globals (testable with a fake
 * engine loader). Mirrors the computer's `platforms/electron/translation/translation.worker.ts`:
 *
 * - one core `LocalTranslationService` per model, `idleUnloadMs` 5 min, ONE resident model;
 * - a model still LOADING when the pair changes is parked, not disposed (as the computer's FR-018i): when its load
 *   settles it is unloaded, then disposed; a request for it meanwhile takes it back;
 * - progress is posted with the id of the request that started the load (throttled like the computer);
 * - `release` disposes the model (before the host deletes its files), `unloadIdle` unloads every model with no pending
 *   request (background / low memory).
 */
import {
  LocalTranslationService,
  isSdkError,
  type TranslationEngineLoader,
  type TranslationLoadProgress,
} from '@core'
import type { TranslationErrorCode } from '@app/platforms/electron/ipc/api-types'
import type { TranslationWorkerMessage, TranslationWorkerRequest } from './translation-worker-protocol'

export const IDLE_UNLOAD_MS = 5 * 60_000
const PROGRESS_INTERVAL_MS = 120

const KNOWN_CODES = new Set<TranslationErrorCode>([
  'NETWORK_UNAVAILABLE',
  'MODEL_LOAD_FAILED',
  'TRANSLATION_FAILED',
  'INVALID_ARGUMENT',
  'ABORTED',
])

export interface TranslationWorkerCoreOptions {
  /** Built once the worker knows the local server (`init`). */
  createLoader: (init: { baseUrl: string; token: string }) => TranslationEngineLoader
  post: (message: TranslationWorkerMessage) => void
  now?: () => number
}

export function createTranslationWorkerCore(options: TranslationWorkerCoreOptions) {
  const now = options.now ?? (() => Date.now())
  const post = options.post
  let loadEngine: TranslationEngineLoader | null = null
  let resident: LocalTranslationService | null = null
  const parked = new Map<string, { service: LocalTranslationService; stopWatching: () => void }>()
  const inflight = new Map<string, { controller: AbortController; modelId: string }>()

  const pendingFor = (modelId: string) => [...inflight.values()].some((entry) => entry.modelId === modelId)

  function retire(service: LocalTranslationService): void {
    if (service.status !== 'loading') {
      void service.dispose()
      return
    }
    const stopWatching = service.onStatusChange((status) => {
      if (status === 'loading') return
      const entry = parked.get(service.modelId)
      if (!entry || entry.service !== service) return
      parked.delete(service.modelId)
      entry.stopWatching()
      void service.unload().then(() => service.dispose())
    })
    parked.get(service.modelId)?.stopWatching()
    parked.set(service.modelId, { service, stopWatching })
  }

  function serviceFor(modelId: string, loader: TranslationEngineLoader): LocalTranslationService {
    if (resident && resident.modelId === modelId && resident.status !== 'disposed') return resident
    const previous = resident
    const back = parked.get(modelId)
    if (back && back.service.status !== 'disposed') {
      parked.delete(modelId)
      back.stopWatching()
      resident = back.service
    } else {
      resident = new LocalTranslationService({ loadEngine: loader, modelId, idleUnloadMs: IDLE_UNLOAD_MS })
    }
    if (previous) retire(previous)
    return resident
  }

  function throttledProgress(id: string, modelId: string): (event: TranslationLoadProgress) => void {
    let lastSent = -Infinity
    return (event) => {
      const isByteProgress = event.status === 'progress' || event.status === 'total'
      const t = now()
      const finished = event.progress !== undefined && event.progress >= 100
      if (isByteProgress && !finished && t - lastSent < PROGRESS_INTERVAL_MS) return
      lastSent = t
      post({ type: 'progress', id, modelId, event })
    }
  }

  async function translate(request: Extract<TranslationWorkerRequest, { type: 'translate' }>): Promise<void> {
    const { id, text, route } = request
    if (!loadEngine) {
      post({ type: 'error', id, code: 'WORKER_FAILED', message: 'translation worker not initialised' })
      return
    }
    const controller = new AbortController()
    inflight.set(id, { controller, modelId: route.modelId })
    try {
      const result = await serviceFor(route.modelId, loadEngine).translate({
        text,
        sourceLang: route.sourceLang,
        targetLang: route.targetLang,
        signal: controller.signal,
        onLoadProgress: throttledProgress(id, route.modelId),
      })
      post({ type: 'result', id, text: result.text, modelId: result.modelId, durationMs: result.durationMs })
    } catch (error) {
      const code: TranslationErrorCode =
        isSdkError(error) && KNOWN_CODES.has(error.code as TranslationErrorCode)
          ? (error.code as TranslationErrorCode)
          : isSdkError(error) && error.code === 'DISPOSED'
            ? 'ABORTED'
            : 'TRANSLATION_FAILED'
      post({ type: 'error', id, code, message: error instanceof Error ? error.message : String(error) })
    } finally {
      inflight.delete(id)
    }
  }

  async function release(modelId: string): Promise<void> {
    const services: LocalTranslationService[] = []
    if (resident?.modelId === modelId) {
      services.push(resident)
      resident = null
    }
    const entry = parked.get(modelId)
    if (entry) {
      parked.delete(modelId)
      entry.stopWatching()
      services.push(entry.service)
    }
    for (const [id, request] of inflight) if (request.modelId === modelId) inflight.get(id)?.controller.abort()
    await Promise.all(services.map((service) => service.dispose().catch(() => undefined)))
    post({ type: 'released', modelId })
  }

  async function unloadIdle(): Promise<void> {
    if (resident && !pendingFor(resident.modelId) && resident.status === 'ready') await resident.unload().catch(() => undefined)
  }

  return {
    handle(request: TranslationWorkerRequest): Promise<void> | void {
      switch (request.type) {
        case 'init':
          loadEngine ??= options.createLoader({ baseUrl: request.baseUrl, token: request.token })
          return
        case 'cancel':
          inflight.get(request.id)?.controller.abort()
          return
        case 'translate':
          return translate(request)
        case 'release':
          return release(request.modelId)
        case 'unloadIdle':
          return unloadIdle()
      }
    },
    /** Tests. */
    residentModel: () => resident?.modelId ?? null,
    parkedModels: () => [...parked.keys()],
  }
}
