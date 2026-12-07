/**
 * Spec 020-7 (T034): messages between `bridge/translation.ts` (the WebView's main thread) and `translation.worker.ts`.
 * Only text to translate, model ids and routes cross — never a book id, title or path.
 */
import type { TranslationLoadProgress, TranslationRoute } from '@core'
import type { TranslationErrorCode } from '@app/platforms/electron/ipc/api-types'

export type TranslationWorkerInit = {
  type: 'init'
  baseUrl: string
  token: string
}

export type TranslationWorkerRequest =
  | TranslationWorkerInit
  | { type: 'translate'; id: string; text: string; route: TranslationRoute }
  | { type: 'cancel'; id: string }
  /** Dispose the model (before its files are removed), then answer `released`. */
  | { type: 'release'; modelId: string }
  /** Background / low memory: unload every model with no pending request. */
  | { type: 'unloadIdle' }

export type TranslationWorkerMessage =
  | { type: 'progress'; id: string; modelId: string; event: TranslationLoadProgress }
  | { type: 'result'; id: string; text: string; modelId: string; durationMs: number }
  | { type: 'error'; id: string; code: TranslationErrorCode; message: string }
  | { type: 'released'; modelId: string }
