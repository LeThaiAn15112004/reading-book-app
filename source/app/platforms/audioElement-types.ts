/**
 * The media element the audiobook player store drives (spec 022 research R9, contract
 * `specs/022-mobile-audiobooks/contracts/native-audio-element.md`): the subset of `HTMLMediaElement` the store really uses,
 * plus optional phone extensions the store feature-detects. Desktop's `new Audio()` satisfies it as is.
 */

/** The events the store listens to. */
export type AudioElementEventName =
  | 'loadedmetadata'
  | 'durationchange'
  | 'timeupdate'
  | 'seeking'
  | 'seeked'
  | 'waiting'
  | 'canplay'
  | 'playing'
  | 'pause'
  | 'ratechange'
  | 'ended'
  | 'error'

/** The phone's native sleep timer (research R4). */
export type NativeSleepOption = { kind: 'off' } | { kind: 'at'; atEpochMs: number } | { kind: 'position'; seconds: number }

/** Why a native listening session ended without the store asking (contract host-audio-service, `sessionEnded`). */
export type NativeSessionEndReason = 'closed' | 'replaced' | 'dismissed' | 'removed'

/** What the phone's lock screen / notification shows and how its buttons behave (`audio.setSessionInfo`). */
export interface NativeSessionInfo {
  skipBackSeconds?: number
  skipForwardSeconds?: number
  metadata?: { title: string; author?: string; hasCover: boolean }
  chapters?: Array<{ startSeconds: number; title: string }>
  /** Already translated by the WebView (FR-021); each a non-empty string ≤ 80 chars. */
  labels?: { play: string; pause: string; skipBack: string; skipForward: string }
}

export interface AudioElementLike {
  src: string
  preload: string
  currentTime: number
  readonly duration: number
  readonly ended: boolean
  playbackRate: number
  defaultPlaybackRate: number
  volume: number
  muted: boolean
  play(): Promise<void>
  pause(): void
  load(): void
  removeAttribute(name: 'src'): void
  addEventListener(type: AudioElementEventName, listener: () => void): void
  removeEventListener(type: AudioElementEventName, listener: () => void): void
  // ---- optional phone extensions (Desktop's element has none) ----
  setSleep?(option: NativeSleepOption): void
  setSessionInfo?(info: NativeSessionInfo): void
  /** The native sleep timer paused playback at this position. */
  onSleepFired?: ((positionSeconds: number) => void) | null
  /** The native session ended by itself (notification swiped away, book removed, another book took over). */
  onSessionEnded?: ((reason: NativeSessionEndReason) => void) | null
}

/** The phone's native player seen from outside the store (`audio.state`): the running session's book and the R7 hint. */
export interface AudioHostState {
  /** The book of the native session that is running, or `null`. */
  bookId: string | null
  /** False when the app may not post notifications (the lock-screen controls may then be hidden, research R7). */
  notificationsEnabled: boolean
}
