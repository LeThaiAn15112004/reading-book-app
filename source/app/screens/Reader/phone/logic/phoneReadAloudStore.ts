/**
 * Read Aloud in the phone reader (spec 020-6): the ONE session store, wired to the real native engine
 * (`@app/platforms/readAloudEngine`, `null` in the Desktop build), the shared audiobook player, the app's texts and the
 * speed preference. Why a Mobile-only store (research R13): the phone speaks through a native queue that keeps reading
 * while the WebView is suspended, so its session is handed whole sections ahead of time and follows native events —
 * the computer's `readAloudStore` speaks sentence by sentence from the WebView. The logic lives in
 * `phoneReadAloudSession.ts` (tested in the Mobile suite on the real engine and host service).
 */
import { snapReadAloudRate, type ReadAloudRate } from '@core'
import { readAloudEngine } from '../../../../platforms/readAloudEngine'
import { getFormat, getT } from '../../../../i18n'
import { useAudioPlayerStore } from '../../../AudioBook/logic/audioPlayerStore'
import { createPhoneReadAloudStore } from './phoneReadAloudSession'

/**
 * Research R2 / FR-023 switch: `true` marks the spoken sentence while the page follows it. Set to `false` (the page
 * still follows, nothing is marked) if the FR-023 trial on the reference phone fails (task T025).
 */
export const PHONE_READ_ALOUD_MARK_SENTENCE = true

/** `{ rate }`, the only Read Aloud preference on the phone (data-model "Preference"); Desktop's key is separate. */
export const PHONE_READ_ALOUD_PREFS_KEY = 'readmate.phoneReadAloudPrefs.v1'
const DEFAULT_RATE: ReadAloudRate = 1

function loadRate(): number {
  try {
    const parsed = JSON.parse(localStorage.getItem(PHONE_READ_ALOUD_PREFS_KEY) ?? 'null') as { rate?: unknown } | null
    return typeof parsed?.rate === 'number' ? parsed.rate : DEFAULT_RATE
  } catch {
    return DEFAULT_RATE
  }
}

function saveRate(rate: ReadAloudRate): void {
  try {
    localStorage.setItem(PHONE_READ_ALOUD_PREFS_KEY, JSON.stringify({ rate }))
  } catch {
    /* quota / private mode: the speed is kept for this session only */
  }
}

/** A language tag's name in the app language ("Vietnamese" / "tiếng Việt"); the tag itself when unknown. */
function languageName(lang: string): string {
  return getFormat().languageName(lang, lang)
}

export const usePhoneReadAloudStore = createPhoneReadAloudStore({
  engine: readAloudEngine,
  pauseAudiobook: () => {
    const audio = useAudioPlayerStore.getState()
    if (audio.playing) audio.pause()
  },
  text: (key, params) => getT()(`reader.phone.readAloud.${key}`, params),
  languageName,
  loadRate,
  saveRate,
  formatRate: (rate) => `${getFormat().number(rate, 2)}×`,
  markSentence: PHONE_READ_ALOUD_MARK_SENTENCE,
  devLog: (message, detail) => {
    if (import.meta.env.DEV) console.warn(`[readmate] ${message}`, detail)
  },
})

/** Settings → Reset App Settings: the speed back to 1×. */
export function resetPhoneReadAloudPrefs(): void {
  try {
    localStorage.removeItem(PHONE_READ_ALOUD_PREFS_KEY)
  } catch {
    /* nothing stored */
  }
  usePhoneReadAloudStore.setState({ rate: snapReadAloudRate(DEFAULT_RATE) })
}
