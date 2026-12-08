/**
 * Platform adapter `readAloudEngine` (spec 020-6, research R13): the phone's native read-aloud queue as the shared UI sees
 * it. Mobile: `native/bridge/read-aloud-engine.ts` over the host `readAloud.*` service. Desktop: `null` — the computer
 * speaks through `components/reader/tts/webSpeechEngine.ts` and never uses this.
 */
import type {
  ReadAloudItem,
  ReadAloudNativeEvent,
  ReadAloudRate,
  ReadAloudSnapshot,
  ReadAloudVoiceStatus,
} from '@core'

export type { ReadAloudItem, ReadAloudNativeEvent, ReadAloudRate, ReadAloudSnapshot, ReadAloudVoiceStatus }

/** One or more whole sections (the first one may start mid-section), all in one language. */
export interface ReadAloudBatch {
  items: ReadAloudItem[]
  lang: string
  chapterTitle?: string
  endOfBook: boolean
}

export interface ReadAloudStartRequest extends ReadAloudBatch {
  bookId: string
  voice: 'language' | 'default'
  rate: ReadAloudRate
  metadata: { title: string; author?: string; hasCover: boolean }
  /** Notification button labels, in the app language; `speed` has one per step of `READ_ALOUD_RATES`, in order. */
  labels: { play: string; pause: string; stop: string; speed: string[] }
}

export interface ReadAloudEngineInfo {
  /** A text-to-speech engine is installed and initialised on the phone. */
  available: boolean
  /** The running app has no read-aloud module (Expo Go, an older build, iOS): there is nothing to fix on the phone. */
  missingModule: boolean
}

export interface ReadAloudEngine {
  engine(): Promise<ReadAloudEngineInfo>
  checkVoice(lang: string): Promise<ReadAloudVoiceStatus>
  /** Opens the phone's text-to-speech settings; false when no settings screen could be opened. */
  openVoiceSettings(): Promise<boolean>
  /** Starts a new session (ending any other) and returns its id; events of older sessions are dropped from now on. */
  start(request: ReadAloudStartRequest): Promise<string>
  /** Queues more text after what is queued; answers the characters queued after the current item. */
  append(batch: ReadAloudBatch): Promise<number>
  /** Replaces the queue with `batch` and speaks it (`play`) or keeps it paused. */
  restart(batch: ReadAloudBatch, play: boolean): Promise<number>
  pause(): Promise<void>
  resume(): Promise<void>
  setRate(rate: ReadAloudRate): Promise<void>
  stop(): Promise<void>
  /** The running native session, whichever page started it; null when none. */
  state(): Promise<ReadAloudSnapshot | null>
  /** Native events of the current session only. */
  onEvent(listener: (event: ReadAloudNativeEvent) => void): () => void
  /** The native state each time the app comes back to the foreground (events may have been missed meanwhile). */
  onResync(listener: (snapshot: ReadAloudSnapshot | null) => void): () => void
}
