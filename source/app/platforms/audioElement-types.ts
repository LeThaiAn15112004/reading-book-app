/**
 * The media element the shared audiobook player store drives (spec 022, research R9; contract
 * specs/022-mobile-audiobooks/contracts/native-audio-element.md). Desktop: a real `HTMLAudioElement`. Phone: a
 * `NativeAudioElement` that forwards to the native player. Only the members the store uses are listed.
 */

/** The native sleep timer (phone): a wall-clock moment, a position in the audio, or off (research R4). */
export type NativeSleepOption = { kind: 'off' } | { kind: 'at'; atEpochMs: number } | { kind: 'position'; seconds: number }

/** Why the native session ended without the store asking for it. */
export type AudioSessionEndReason = 'closed' | 'replaced' | 'dismissed' | 'removed'

/** What the system controls show and how the headset / notification buttons act (research R5). */
export interface AudioSessionInfo {
  skipBackSeconds?: number
  skipForwardSeconds?: number
  metadata?: { title: string; author?: string; hasCover: boolean }
  chapters?: Array<{ startSeconds: number; title: string }>
  /** Button labels, already translated (FR-021). */
  labels?: { play: string; pause: string; skipBack: string; skipForward: string }
}

export interface AudioElementLike {
  src: string
  preload: string
  currentTime: number
  readonly duration: number
  readonly ended: boolean
  readonly paused: boolean
  playbackRate: number
  defaultPlaybackRate: number
  volume: number
  muted: boolean
  play(): Promise<void>
  pause(): void
  load(): void
  removeAttribute(name: string): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
  /** Phone only: `src` adopted a session the native player was already running (after a WebView reload): no restart. */
  readonly attachedToRunningSession?: boolean
  /** Phone only: the native sleep timer. Feature-detected by the store. */
  setSleep?(option: NativeSleepOption): void
  /** Phone only: what the system controls show. Feature-detected by `phoneMediaSession`. */
  setSessionInfo?(info: AudioSessionInfo): void
  /** Phone only: the native sleep timer paused playback. */
  onSleepFired?: ((positionSeconds: number) => void) | null
  /** Phone only: the native session ended without the store asking (notification dismissed, book removed, replaced). */
  onSessionEnded?: ((reason: AudioSessionEndReason) => void) | null
}
