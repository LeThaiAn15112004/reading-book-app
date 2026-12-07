/**
 * Platform adapter `translationModels` (spec 020-7, `specs/020-phone-reader-tools/020-7-translate/contracts/translation-models-adapter.md` §2):
 * the phone's translation model files, owned and downloaded by the host. The computer has none (`null`): its models are
 * downloaded by Main on first use, with no prompt and no line.
 */
import type { ModelStatus } from '@core'

export type { ModelStatus } from '@core'

export type TranslationModelDownloadResult = { ok: true } | { ok: false; code: 'NO_SPACE' | 'INVALID_ARGUMENT' | 'ALREADY_READY' }
export type TranslationModelRemoveResult = { ok: true; freedBytes: number } | { ok: false; code: 'busy' | 'NOT_READY' }

export interface TranslationModelsAdapter {
  /** Host `translationModels.status`. */
  status(modelId: string): Promise<ModelStatus>
  list(): Promise<{ models: ModelStatus[]; totalReadyBytes: number }>
  /** Reads the manifest entry from core and sends it; the WebView never invents files. */
  download(modelId: string): Promise<TranslationModelDownloadResult>
  cancel(modelId: string): Promise<void>
  /** Refuses `busy` while a translation runs with this model; releases it in the worker, then asks the host. */
  remove(modelId: string): Promise<TranslationModelRemoveResult>
  networkInfo(): Promise<{ connected: boolean; cellular: boolean }>
  storageInfo(): Promise<{ freeBytes: number }>
  onChange(handler: (status: ModelStatus) => void): () => void
}
