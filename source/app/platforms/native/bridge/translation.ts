/**
 * Spec 020-7 (T036 / T042, `contracts/translation-models-adapter.md` §1): the phone's `translation` group, the EXISTING
 * `DesktopApi['translation']` shape. Translation runs in a WebView module worker (`translation/translation.worker.ts`),
 * started lazily on the first translation; the model files come from the host (`translationModels.*`).
 *
 * - Same pre-checks as Main: `SAME_LANGUAGE`, `UNSUPPORTED_LANGUAGE` (through core `phoneTranslationRoute`, the
 *   multilingual model only when `phoneMultilingualTranslation` is on), `sanitizeTranslationInput`, 20 000 characters.
 * - A model that is not `ready` on the phone → `MODEL_LOAD_FAILED`, and nothing reaches the worker: the phone never
 *   downloads without the reader's confirmation (the shared store asks first).
 * - Progress (load into memory) is relayed with the id of the request that started the load, also after a cancel.
 * - Memory (T042): `unloadIdle` on the host lifecycle `background` and on `memoryLow`; after a worker failure the next
 *   request starts a new worker.
 *
 * Only the text, the model id and the languages reach the worker — never a book id, title or path.
 */
import { phoneTranslationRoute, sanitizeTranslationInput, type ModelStatus } from '@core'
import { defaultFeatures } from '@core/config'
import type {
  TranslateRequestDto,
  TranslateResultDto,
  TranslationErrorCode,
  TranslationProgressDto,
} from '@app/platforms/electron/ipc/api-types'
import type { TranslationWorkerMessage, TranslationWorkerRequest } from '../translation/translation-worker-protocol'
import type { BridgeContext } from './context'
import type { DesktopApi } from './index'

/** Same cap as Main's `MAX_INPUT_CHARS` (`platforms/electron/translation/translation-service.ts`). */
export const MAX_INPUT_CHARS = 20_000

/** The worker as the bridge sees it (a real `Worker`, or a fake in the tests). */
export interface TranslationWorkerPort {
  post(message: TranslationWorkerRequest): void
  onMessage(handler: (message: TranslationWorkerMessage) => void): void
  onError(handler: (message: string) => void): void
  terminate(): void
}

export function createWebWorkerPort(): TranslationWorkerPort {
  const worker = new Worker(new URL('../translation/translation.worker.ts', import.meta.url), { type: 'module' })
  return {
    post: (message) => worker.postMessage(message),
    onMessage: (handler) => {
      worker.onmessage = (event: MessageEvent<TranslationWorkerMessage>) => handler(event.data)
    },
    onError: (handler) => {
      worker.onerror = (event) => handler(event.message || 'translation worker failed')
    },
    terminate: () => worker.terminate(),
  }
}

export interface TranslationGroupOptions {
  createWorker?: () => TranslationWorkerPort
  /** FR-018c: defaults to `defaultFeatures.phoneMultilingualTranslation`. */
  multilingualAllowed?: boolean
}

/** What `bridge/translation-models.ts` needs from the running translations (remove refuses `busy`, releases first). */
export interface TranslationRuntime {
  isModelBusy(modelId: string): boolean
  releaseModel(modelId: string): Promise<void>
  /** Unloads every model with no pending request (memory signals; the development trial page's "Unload"). */
  unloadIdle(): void
}

let runtime: TranslationRuntime | null = null

/** The page load's translation runtime, set by `createTranslationGroup` (null before / in the tests of other groups). */
export function getTranslationRuntime(): TranslationRuntime | null {
  return runtime
}

const fail = (code: TranslationErrorCode, message: string): TranslateResultDto => ({ state: 'error', code, message })

export function createTranslationGroup(ctx: BridgeContext, options: TranslationGroupOptions = {}): DesktopApi['translation'] {
  const createWorker = options.createWorker ?? createWebWorkerPort
  const multilingualAllowed = options.multilingualAllowed ?? defaultFeatures.phoneMultilingualTranslation
  let worker: TranslationWorkerPort | null = null
  const pending = new Map<string, { resolve: (result: TranslateResultDto) => void; modelId: string }>()
  /** Request id → model, kept until the worker answers (also after a cancel), for `isModelBusy`. */
  const running = new Map<string, string>()
  const releases = new Map<string, () => void>()
  const progressHandlers = new Set<(progress: TranslationProgressDto) => void>()

  function failAll(message: string): void {
    for (const entry of pending.values()) entry.resolve(fail('WORKER_FAILED', message))
    pending.clear()
    running.clear()
    for (const done of releases.values()) done()
    releases.clear()
  }

  function handle(message: TranslationWorkerMessage): void {
    switch (message.type) {
      case 'progress': {
        const progress: TranslationProgressDto = { requestId: message.id, modelId: message.modelId, ...message.event }
        for (const handler of [...progressHandlers]) handler(progress)
        return
      }
      case 'released': {
        releases.get(message.modelId)?.()
        releases.delete(message.modelId)
        return
      }
      default: {
        running.delete(message.id)
        const entry = pending.get(message.id)
        if (!entry) return
        pending.delete(message.id)
        if (message.type === 'result') {
          entry.resolve({ state: 'ok', text: message.text, modelId: message.modelId, durationMs: message.durationMs })
        } else {
          entry.resolve(fail(message.code, message.message))
          // A load that failed may have left the WASM heap in a bad state: the next request starts a fresh worker.
          if (message.code === 'MODEL_LOAD_FAILED' || message.code === 'WORKER_FAILED') stopWorker()
        }
      }
    }
  }

  function stopWorker(): void {
    const current = worker
    worker = null
    current?.terminate()
  }

  function ensureWorker(): TranslationWorkerPort {
    if (worker) return worker
    const created = createWorker()
    created.onMessage((message) => {
      if (worker === created) handle(message)
    })
    created.onError((message) => {
      if (worker !== created) return
      worker = null
      created.terminate()
      failAll(message)
    })
    const { baseUrl, token } = ctx.boot
    created.post({ type: 'init', baseUrl: baseUrl ?? '', token: token ?? '' })
    worker = created
    return created
  }

  async function modelStatus(modelId: string): Promise<ModelStatus | null> {
    try {
      return await ctx.client.call<ModelStatus>('translationModels', 'status', { modelId })
    } catch {
      return null
    }
  }

  // T042: free the model's memory when the app leaves the screen or memory runs low (not while it translates).
  const unloadIdle = () => worker?.post({ type: 'unloadIdle' })
  ctx.client.onEvent('lifecycle', (payload) => {
    const state = (payload as { state?: unknown } | null)?.state
    if (state === 'background' || state === 'memoryLow') unloadIdle()
  })

  runtime = {
    unloadIdle,
    isModelBusy: (modelId) => [...running.values()].includes(modelId),
    releaseModel(modelId) {
      if (!worker) return Promise.resolve()
      const current = worker
      return new Promise<void>((resolve) => {
        const previous = releases.get(modelId)
        releases.set(modelId, () => {
          previous?.()
          resolve()
        })
        current.post({ type: 'release', modelId })
      })
    },
  }

  return {
    async translate(request: TranslateRequestDto): Promise<TranslateResultDto> {
      const { requestId, text, sourceLang, targetLang } = request ?? ({} as TranslateRequestDto)
      if (typeof requestId !== 'string' || !requestId || typeof text !== 'string') return fail('INVALID_ARGUMENT', 'invalid request')
      if (sourceLang === targetLang) return fail('SAME_LANGUAGE', 'source and target are the same language')
      const resolved = phoneTranslationRoute(sourceLang, targetLang, { multilingualAllowed })
      if (resolved.kind !== 'route') return fail('UNSUPPORTED_LANGUAGE', `No model for ${sourceLang} → ${targetLang} on this phone.`)
      const clean = sanitizeTranslationInput(text)
      if (!clean) return fail('INVALID_ARGUMENT', 'nothing to translate')
      if (clean.length > MAX_INPUT_CHARS) return fail('INVALID_ARGUMENT', `Selection is too long (${clean.length} characters).`)
      const { route } = resolved
      const status = await modelStatus(route.modelId)
      if (status?.state !== 'ready') return fail('MODEL_LOAD_FAILED', 'the translation model is not on this phone')
      // A reused id would orphan the earlier promise: settle it first.
      pending.get(requestId)?.resolve(fail('ABORTED', 'Superseded by a newer request.'))
      return new Promise<TranslateResultDto>((resolve) => {
        pending.set(requestId, { resolve, modelId: route.modelId })
        running.set(requestId, route.modelId)
        try {
          ensureWorker().post({ type: 'translate', id: requestId, text: clean, route })
        } catch (error) {
          pending.delete(requestId)
          running.delete(requestId)
          resolve(fail('WORKER_FAILED', error instanceof Error ? error.message : String(error)))
        }
      })
    },

    async cancel(requestId: string): Promise<void> {
      const entry = pending.get(requestId)
      if (!entry) return
      pending.delete(requestId)
      entry.resolve(fail('ABORTED', 'cancelled'))
      worker?.post({ type: 'cancel', id: requestId })
    },

    onProgress(handler) {
      progressHandlers.add(handler)
      return () => {
        progressHandlers.delete(handler)
      }
    },

    getSourceLanguage: (bookId) => ctx.overlay.getTranslationSource(typeof bookId === 'string' ? bookId : ''),

    setSourceLanguage(input) {
      const { bookId, lang } = (input ?? {}) as { bookId?: unknown; lang?: unknown }
      if (typeof bookId !== 'string') return Promise.resolve({ ok: false as const, code: 'invalid_request' as const })
      if (lang !== null && typeof lang !== 'string') return Promise.resolve({ ok: false as const, code: 'invalid_request' as const })
      return ctx.writes.run(() => ctx.overlay.setTranslationSource(bookId, lang))
    },
  }
}
