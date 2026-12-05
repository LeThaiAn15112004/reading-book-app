/**
 * Platform adapter `readAloudEngine`, Desktop renderer (spec 020-6, research R13): none. The computer speaks through
 * `components/reader/tts/webSpeechEngine.ts` and never uses the phone's native queue.
 */
import type { ReadAloudEngine } from './readAloudEngine-types'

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

export const readAloudEngine: ReadAloudEngine | null = null
