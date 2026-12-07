import { create } from 'zustand'
import type { MessageKey, ModelStatus } from '@core'
import { translationModels } from '../../../../platforms/translationModels'

/**
 * Phone More → Storage, "Translation models" (spec 020-7 FR-018f / FR-018g, `contracts/phone-translate-ui.md` §3): a
 * mirror of the host's model list (`translationModels.list()` + `onChange`). Phone only — it mirrors host-owned download
 * state the computer does not have (reason recorded in `specs/008-shared-core-architecture/contracts/phone-ui.md`). It
 * holds no download logic: every action is one host call and the list follows the host's answer.
 */
export interface TranslationModelsState {
  /** Ready models first, then the download line in its order, then failed ones (Retry). */
  models: ModelStatus[]
  totalReadyBytes: number
  loaded: boolean
  /** The model a Remove is running for. */
  removing: string | null
  error: MessageKey | null
  load: () => Promise<void>
  /** Follows the host's changes; returns the unsubscribe. */
  subscribe: () => () => void
  remove: (modelId: string) => Promise<void>
  cancel: (modelId: string) => Promise<void>
  retry: (modelId: string) => Promise<void>
}

const RANK: Record<ModelStatus['state'], number> = { ready: 0, downloading: 1, paused: 1, waiting: 1, missing: 2 }

/** Shown: everything the host lists except a plain `missing` (only a failed one, with its Retry). */
function shown(status: ModelStatus): boolean {
  return status.state !== 'missing' || status.failed !== undefined
}

export function orderModels(models: readonly ModelStatus[]): ModelStatus[] {
  return models
    .filter(shown)
    .map((status, index) => ({ status, index }))
    .sort((a, b) => {
      const rank = RANK[a.status.state] - RANK[b.status.state]
      if (rank !== 0) return rank
      const line = (a.status.linePosition ?? 0) - (b.status.linePosition ?? 0)
      return line !== 0 ? line : a.index - b.index
    })
    .map(({ status }) => status)
}

function readyBytes(models: readonly ModelStatus[]): number {
  return models.reduce((sum, m) => (m.state === 'ready' ? sum + m.totalBytes : sum), 0)
}

export const useTranslationModelsStore = create<TranslationModelsState>()((set, get) => ({
  models: [],
  totalReadyBytes: 0,
  loaded: false,
  removing: null,
  error: null,

  load: async () => {
    if (!translationModels) return
    try {
      const { models, totalReadyBytes } = await translationModels.list()
      set({ models: orderModels(models), totalReadyBytes, loaded: true, error: null })
    } catch {
      set({ loaded: true, error: 'settings.storage.translationModels.loadFailed' })
    }
  },

  subscribe: () => {
    if (!translationModels) return () => {}
    return translationModels.onChange((status) => {
      const others = get().models.filter((m) => m.modelId !== status.modelId)
      const models = orderModels([...others, status])
      set({ models, totalReadyBytes: readyBytes(models) })
    })
  },

  remove: async (modelId) => {
    if (!translationModels || get().removing) return
    set({ removing: modelId, error: null })
    try {
      const answer = await translationModels.remove(modelId)
      if (!answer.ok) {
        set({ error: answer.code === 'busy' ? 'settings.storage.translationModels.busy' : 'settings.storage.translationModels.removeFailed' })
        return
      }
      await get().load()
    } catch {
      set({ error: 'settings.storage.translationModels.removeFailed' })
    } finally {
      set({ removing: null })
    }
  },

  cancel: async (modelId) => {
    if (!translationModels) return
    await translationModels.cancel(modelId).catch(() => {})
    await get().load()
  },

  retry: async (modelId) => {
    if (!translationModels) return
    await translationModels.download(modelId).catch(() => null)
    await get().load()
  },
}))
