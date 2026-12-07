/**
 * Translate on the phone (spec 020-7, research R5 / R10, `contracts/translation-models-adapter.md` §3): which model a
 * pair needs on the phone, whether the phone may use it, what the download prompt says, and how a model is named.
 * Pure: no DOM, no timers, no fetch. The computer never reads this module's gating (it always offers every pair).
 */
import { TRANSLATION_LANGUAGES, findTranslationLanguage, resolveTranslationRoute, type TranslationRoute } from '../services/translation/translation-languages.js'
import { TRANSLATION_MODEL_MANIFEST, type TranslationModelManifestEntry } from '../config/translation-model-manifest.js'
import type { MessageKey } from '../i18n/translate.js'
import type { Params } from '../i18n/types.js'

/**
 * The q8 files a model needs, and the only files the phone downloads and serves. The manifest script, the host service
 * (`platforms/native/host/translation-models-service.ts`) and the loopback route (`LoopbackServer.kt`) keep literal copies.
 */
export const MODEL_FILE_SET: readonly string[] = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
]

/** Free space the phone keeps after a model download (R10): a download is offered only above size + this. */
export const DOWNLOAD_SPACE_MARGIN_BYTES = 200 * 1024 * 1024

/** A model's state on the phone, as the host reports it (`contracts/host-translation-models.md`). */
export type ModelState = 'missing' | 'waiting' | 'downloading' | 'paused' | 'ready'

export type ModelFailureReason = 'hash_mismatch' | 'http_4xx' | 'no_space'

export interface ModelStatus {
  modelId: string
  state: ModelState
  totalBytes: number
  doneBytes: number
  /** Only while `paused`. */
  pausedBecause?: 'background' | 'offline'
  /** Set when the model fell back to `missing` (Retry), or was paused for lack of space. */
  failed?: { reason: ModelFailureReason }
  /** Its index in the download line, for `waiting`. */
  linePosition?: number
}

export type PhoneTranslationRoute =
  | { kind: 'route'; route: TranslationRoute; model: TranslationModelManifestEntry }
  /** The pair needs the multilingual model, which the phone may not run (FR-018c trial not passed). */
  | { kind: 'computer-only' }
  | { kind: 'unsupported' }

/**
 * The model the phone uses for `source → target` (FR-018a): the computer's route, gated by the FR-018c flag when that
 * route needs the multilingual model. Same language or a code outside the catalogue → `unsupported`.
 */
export function phoneTranslationRoute(
  source: string,
  target: string,
  options: { multilingualAllowed: boolean },
): PhoneTranslationRoute {
  const from = findTranslationLanguage(source)
  const to = findTranslationLanguage(target)
  if (!from || !to || from.code === to.code) return { kind: 'unsupported' }
  const route = resolveTranslationRoute(from.code, to.code)
  if (!route) return { kind: 'unsupported' }
  if (route.multilingual && !options.multilingualAllowed) return { kind: 'computer-only' }
  const model = TRANSLATION_MODEL_MANIFEST[route.modelId]
  if (!model) return { kind: 'unsupported' }
  return { kind: 'route', route, model }
}

export type DownloadPrompt =
  | { kind: 'ask'; sizeBytes: number; cellular: boolean }
  | { kind: 'no-space'; sizeBytes: number; freeBytes: number }

/** What the download prompt offers (FR-018): ask with the size (and the mobile-data notice), or say there is no room. */
export function downloadPrompt(
  model: Pick<TranslationModelManifestEntry, 'totalBytes'>,
  facts: { cellular: boolean; freeBytes: number },
): DownloadPrompt {
  const sizeBytes = model.totalBytes
  if (facts.freeBytes < sizeBytes + DOWNLOAD_SPACE_MARGIN_BYTES) {
    return { kind: 'no-space', sizeBytes, freeBytes: facts.freeBytes }
  }
  return { kind: 'ask', sizeBytes, cellular: facts.cellular }
}

export interface ModelName {
  key: MessageKey
  params?: Params
}

/** Pair model id → its first catalogue pair (`Xenova/opus-mt-en-jap` → en → ja). */
const PAIR_OF_MODEL: ReadonlyMap<string, { source: string; target: string }> = (() => {
  const map = new Map<string, { source: string; target: string }>()
  for (const from of TRANSLATION_LANGUAGES) {
    for (const to of TRANSLATION_LANGUAGES) {
      if (from.code === to.code) continue
      const route = resolveTranslationRoute(from.code, to.code)
      if (route && !route.multilingual && !map.has(route.modelId)) map.set(route.modelId, { source: from.name, target: to.name })
    }
  }
  return map
})()

/** "English → Vietnamese" for a pair model, "Multilingual model" for NLLB — as a catalogue key + params. */
export function modelDisplayName(modelId: string): ModelName {
  const pair = PAIR_OF_MODEL.get(modelId)
  if (pair) return { key: 'reader.tools.translate.pairName', params: { source: pair.source, target: pair.target } }
  if (TRANSLATION_MODEL_MANIFEST[modelId]?.multilingual) return { key: 'reader.tools.translate.multilingualModel' }
  return { key: 'reader.tools.translate.unknownModel', params: { id: modelId } }
}

/** The whole percentage a status shows (0 – 100; a ready model is 100). */
export function modelPercent(status: Pick<ModelStatus, 'state' | 'doneBytes' | 'totalBytes'>): number {
  if (status.state === 'ready') return 100
  if (status.totalBytes <= 0) return 0
  return Math.max(0, Math.min(100, Math.floor((status.doneBytes / status.totalBytes) * 100)))
}
