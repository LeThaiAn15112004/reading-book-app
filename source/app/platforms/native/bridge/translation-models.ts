/**
 * Spec 020-7 (T037 / T040, `contracts/translation-models-adapter.md` §2): the WebView side of the host service
 * `translationModels.*` and its event, on this page load's host client (set by `createMobileApi`).
 *
 * - `download` sends the core manifest entry unchanged (the WebView never invents files or paths).
 * - `remove` refuses `busy` while a translation with that model runs, and otherwise asks the worker to release the model
 *   BEFORE the host deletes its files.
 * - Without a host channel every read answers "missing" / empty, every action is refused.
 */
import { TRANSLATION_MODEL_MANIFEST } from '@core/config'
import type { ModelStatus } from '@core'
import type { TranslationModelDownloadResult, TranslationModelRemoveResult, TranslationModelsAdapter } from '../../translationModels-types'
import type { HostClient } from './host-client'
import { getTranslationRuntime } from './translation'

let client: HostClient | null = null
let unsubscribe: (() => void) | null = null
const listeners = new Set<(status: ModelStatus) => void>()

function isChanged(value: unknown): value is { type: 'changed'; status: ModelStatus } {
  const event = value as { type?: unknown; status?: { modelId?: unknown } } | null
  return event?.type === 'changed' && typeof event.status?.modelId === 'string'
}

/** Installed by `createMobileApi` with this page load's client (a reload replaces the subscription). */
export function setTranslationModelsHost(next: HostClient | null): void {
  unsubscribe?.()
  unsubscribe = null
  client = next
  if (next) {
    unsubscribe = next.onEvent('translationModels', (payload) => {
      if (!isChanged(payload)) return
      for (const listener of [...listeners]) listener(payload.status)
    })
  }
}

function host(): HostClient {
  if (!client) throw new Error('translation models need the phone host')
  return client
}

export const translationModelsBridge: TranslationModelsAdapter = {
  status: (modelId) => host().call<ModelStatus>('translationModels', 'status', { modelId }),

  list: () => host().call<{ models: ModelStatus[]; totalReadyBytes: number }>('translationModels', 'list', {}),

  async download(modelId): Promise<TranslationModelDownloadResult> {
    const entry = TRANSLATION_MODEL_MANIFEST[modelId]
    if (!entry) return { ok: false, code: 'INVALID_ARGUMENT' }
    const answer = await host().call<{ ok: true; status: ModelStatus } | { ok: false; code: 'NO_SPACE' | 'INVALID_ARGUMENT' | 'ALREADY_READY' }>(
      'translationModels',
      'download',
      { modelId: entry.modelId, revision: entry.revision, files: entry.files.map((f) => ({ path: f.path, sizeBytes: f.sizeBytes, sha256: f.sha256 })) },
    )
    return answer.ok ? { ok: true } : { ok: false, code: answer.code }
  },

  async cancel(modelId) {
    await host().call('translationModels', 'cancel', { modelId })
  },

  async remove(modelId): Promise<TranslationModelRemoveResult> {
    const runtime = getTranslationRuntime()
    if (runtime?.isModelBusy(modelId)) return { ok: false, code: 'busy' }
    await runtime?.releaseModel(modelId)
    return host().call<TranslationModelRemoveResult>('translationModels', 'remove', { modelId })
  },

  networkInfo: () => host().call<{ connected: boolean; cellular: boolean }>('translationModels', 'networkInfo', {}),

  storageInfo: () => host().call<{ freeBytes: number }>('translationModels', 'storageInfo', {}),

  onChange(handler) {
    listeners.add(handler)
    return () => {
      listeners.delete(handler)
    }
  },
}
