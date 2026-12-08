/**
 * Read Aloud on the phone (spec 020-6, `specs/020-phone-reader-tools/020-6-read-aloud/data-model.md` "Core rules"): pure
 * rules of the phone's read-aloud session. The phone speaks through a NATIVE queue that keeps reading while the WebView is
 * suspended (research R3), so the WebView sends items (one sentence-sized segment of `segmentSectionText` each) ahead of
 * time and follows the native events. No DOM, no timers: `phoneReadAloudStore` holds the state and does the I/O.
 *
 * The speed steps are the computer's (FR-019d): the Desktop read-aloud store re-exports `READ_ALOUD_RATES` from here.
 */

/** The computer's speed steps (Desktop `ReadAloudMenu`), shared by both hosts. */
export const READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5, 2] as const
export type ReadAloudRate = (typeof READ_ALOUD_RATES)[number]

/** Characters kept queued after the sentence being spoken: about 20 minutes at 1× (research R3). */
export const READ_ALOUD_LOOKAHEAD_CHARS = 20_000
/** Below this many queued characters the native queue asks for more (`needText`). */
export const READ_ALOUD_LOW_WATER_CHARS = 10_000
/** Sections with no speakable text (image-only pages, separators) skipped before giving up — the computer's rule. */
export const READ_ALOUD_MAX_EMPTY_SECTIONS = 5

/** One spoken unit: `key` = `"<spineIndex>:<segmentIndex>"`. */
export interface ReadAloudItem {
  key: string
  text: string
}

export interface ReadAloudCursor {
  spineIndex: number
  index: number
}

/** A section's segments as the EPUB renderer gives them (`ReadAloudSection`, kept here so core never imports the app). */
export interface ReadAloudSectionInput {
  spineIndex: number
  lang: string
  segments: readonly string[]
  startIndex: number
  /** Exclusive. */
  endIndex: number
}

/** `readAloud.checkVoice`: a voice (any region of the language) / listed but not downloaded / none. */
export type ReadAloudVoiceStatus = 'available' | 'missingData' | 'notSupported'

/** Why a native session is paused; only `ducked` (a short sound of another app) resumes by itself (research R7). */
export type ReadAloudPauseReason = 'user' | 'focusLost' | 'ducked' | 'noisy' | 'waitingForText' | 'engine'

export type ReadAloudNativeStatus = 'starting' | 'playing' | 'paused'

/** The host event `readAloud` (`contracts/host-read-aloud.md` "Event"). */
export type ReadAloudNativeEvent =
  | { sessionId: string; type: 'itemStarted'; key: string }
  | { sessionId: string; type: 'state'; status: ReadAloudNativeStatus; pauseReason: ReadAloudPauseReason | null }
  | { sessionId: string; type: 'needText'; queuedChars: number }
  | { sessionId: string; type: 'voiceFallback'; lang: string }
  /** The notification's speed button moved to the next step (the WebView shows and remembers it). */
  | { sessionId: string; type: 'rate'; rate: number }
  | {
      sessionId: string
      type: 'ended'
      reason: 'endOfBook' | 'stopped' | 'dismissed' | 'replaced' | 'error'
      code?: string
    }

/** `readAloud.state` (`contracts/host-read-aloud.md`). */
export interface ReadAloudSnapshot {
  sessionId: string
  bookId: string
  status: ReadAloudNativeStatus
  pauseReason: ReadAloudPauseReason | null
  currentKey: string | null
  rate: number
  queuedChars: number
  endOfBook: boolean
}

/** The phone store's status (data-model "PhoneReadAloudState"); the strip shows for `starting` / `playing` / `paused`. */
export type ReadAloudPhoneStatus = 'idle' | 'checkingVoice' | 'askingVoice' | 'starting' | 'playing' | 'paused'

export interface ReadAloudSessionState {
  status: ReadAloudPhoneStatus
  sessionId: string | null
  cursor: ReadAloudCursor | null
  pauseReason: ReadAloudPauseReason | null
}

const KEY = /^(\d{1,5}):(\d{1,6})$/
const HAS_SPEAKABLE = /[\p{L}\p{N}]/u

export function readAloudItemKey(spineIndex: number, index: number): string {
  return `${spineIndex}:${index}`
}

export function parseReadAloudItemKey(key: string): ReadAloudCursor | null {
  const match = KEY.exec(key)
  if (!match) return null
  return { spineIndex: Number(match[1]), index: Number(match[2]) }
}

/** Items of `section` from segment `from` (default: its `startIndex`) to its `endIndex`; unspeakable segments dropped. */
export function itemsFromSection(section: ReadAloudSectionInput, from: number = section.startIndex): ReadAloudItem[] {
  const items: ReadAloudItem[] = []
  const end = Math.min(section.endIndex, section.segments.length)
  for (let i = Math.max(0, from); i < end; i++) {
    const text = section.segments[i] ?? ''
    if (HAS_SPEAKABLE.test(text)) items.push({ key: readAloudItemKey(section.spineIndex, i), text })
  }
  return items
}

/** How many more characters to queue so that `READ_ALOUD_LOOKAHEAD_CHARS` wait after the current sentence. */
export function lookaheadNeed(queuedChars: number): number {
  return Math.max(0, READ_ALOUD_LOOKAHEAD_CHARS - Math.max(0, queuedChars))
}

/** The nearest speed step (a stored or foreign value); not a number → 1×. */
export function snapReadAloudRate(rate: number): ReadAloudRate {
  if (!Number.isFinite(rate)) return 1
  let best: ReadAloudRate = READ_ALOUD_RATES[0]
  for (const step of READ_ALOUD_RATES) if (Math.abs(step - rate) < Math.abs(best - rate)) best = step
  return best
}

/** The strip's speed button: the next step, wrapping from 2× to 0.75×. */
export function nextReadAloudRate(rate: number): ReadAloudRate {
  const at = READ_ALOUD_RATES.indexOf(snapReadAloudRate(rate))
  return READ_ALOUD_RATES[(at + 1) % READ_ALOUD_RATES.length]!
}

/** FR-019: with no voice for the language, ask — unless the reader already chose the default voice for it. */
export function voiceDecision(check: ReadAloudVoiceStatus, defaultChosen: boolean): 'speak' | 'speakDefault' | 'ask' {
  if (check === 'available') return 'speak'
  return defaultChosen ? 'speakDefault' : 'ask'
}

export function initialReadAloudSession(): ReadAloudSessionState {
  return { status: 'idle', sessionId: null, cursor: null, pauseReason: null }
}

/** The session after a native event; an event of another (or no) session returns the same object. */
export function readAloudReducer(state: ReadAloudSessionState, event: ReadAloudNativeEvent): ReadAloudSessionState {
  if (state.sessionId === null || event.sessionId !== state.sessionId) return state
  switch (event.type) {
    case 'itemStarted': {
      const cursor = parseReadAloudItemKey(event.key)
      return cursor ? { ...state, cursor } : state
    }
    case 'state':
      return { ...state, status: event.status, pauseReason: event.status === 'paused' ? event.pauseReason : null }
    case 'ended':
      return initialReadAloudSession()
    default:
      return state
  }
}

/** Scenario 3: a page turned (or a jump made) by hand restarts reading from the new place, keeping play / pause. */
export function restartAfterNavigation(status: ReadAloudPhoneStatus): 'restart-playing' | 'restart-paused' | 'none' {
  if (status === 'playing' || status === 'starting') return 'restart-playing'
  if (status === 'paused') return 'restart-paused'
  return 'none'
}
