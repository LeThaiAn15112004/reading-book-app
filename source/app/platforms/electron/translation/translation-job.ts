import type { TranslationLoadProgress, TranslationRoute } from '@core'
import type { TranslationErrorCode } from '../ipc/api-types'

/** `workerData` for translation.worker.ts. */
export type TranslationWorkerData = {
  /** Model cache — under userData, because the default (inside node_modules) is read-only once packaged. */
  cacheDir: string
}

export type TranslationWorkerRequest =
  | {
      type: 'translate'
      id: string
      text: string
      route: TranslationRoute
      /** Spec 021 (R7): Main's connectivity state — a pair that is not on the device is downloaded only when true. */
      allowDownload: boolean
    }
  | { type: 'cancel'; id: string }

export type TranslationWorkerMessage =
  | { type: 'progress'; id: string; modelId: string; event: TranslationLoadProgress }
  | { type: 'result'; id: string; text: string; modelId: string; durationMs: number }
  | {
      type: 'error'
      id: string
      code: TranslationErrorCode
      message: string
      /**
       * Spec 021 (US3): the model was NOT on the device when this request started, so a `NETWORK_UNAVAILABLE` /
       * `ABORTED` may have left part of its files behind (Main removes them).
       */
      wasDownloading?: boolean
    }
