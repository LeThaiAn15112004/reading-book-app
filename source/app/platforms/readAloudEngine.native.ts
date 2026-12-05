/**
 * Platform adapter `readAloudEngine`, Mobile WebView (spec 020-6, research R13): the phone's native read-aloud queue
 * (Android `TextToSpeech` in the `audio-player` module) over the host `readAloud.*` service.
 */
import type { ReadAloudEngine } from './readAloudEngine-types'
import { readAloudEngine as nativeEngine } from './native/bridge/read-aloud-engine'

export type {
  ReadAloudBatch,
  ReadAloudEngine,
  ReadAloudEngineInfo,
  ReadAloudItem,
  ReadAloudNativeEvent,
  ReadAloudRate,
  ReadAloudSnapshot,
  ReadAloudStartRequest,
  ReadAloudVoiceStatus,
} from './readAloudEngine-types'

/** Typed nullable on both hosts so shared code handles Desktop's `null` the same way. */
export const readAloudEngine: ReadAloudEngine | null = nativeEngine
