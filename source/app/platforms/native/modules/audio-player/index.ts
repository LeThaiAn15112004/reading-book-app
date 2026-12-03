import { requireOptionalNativeModule } from 'expo'

/** Plain values the Kotlin module returns / sends (see `host/protocol.ts` for the shapes they map to). */
export type NativeAudioEvent = Record<string, unknown> & { sessionId: string; type: string }

export interface AudioPlayerNative {
  /** Where `books/{id}/file`, `covers/{id}.png` and `audio-checkpoint.json` live: `Paths.document.uri`. Call once. */
  configure(documentDirUri: string): void
  probe(bookId: string): Promise<{ durationSeconds: number }>
  open(args: {
    bookId: string
    startSeconds: number
    playbackRate: number
    volume: number
    muted: boolean
  }): Promise<{ sessionId: string; attached: boolean; state: string; positionSeconds: number; durationSeconds: number | null }>
  play(sessionId: string): Promise<void>
  pause(sessionId: string): Promise<void>
  seek(sessionId: string, seconds: number): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  setVolume(sessionId: string, volume: number, muted: boolean): Promise<void>
  setSessionInfo(sessionId: string, info: Record<string, unknown>): Promise<void>
  setSleep(sessionId: string, sleep: Record<string, unknown>): Promise<void>
  close(sessionId: string): Promise<void>
  closeIfBook(bookId: string, reason: string): Promise<void>
  state(): Promise<{ session: Record<string, unknown> | null; notificationsEnabled: boolean }>
  takeCheckpoints(): Promise<{ entries: Record<string, unknown>[] }>
  ackCheckpoint(bookId: string, updatedAt: string): Promise<void>
  addListener(eventName: 'onAudioEvent', listener: (event: NativeAudioEvent) => void): { remove(): void }
}

/**
 * Spec 022 (research R1): the native audiobook player — AndroidX Media3 ExoPlayer inside a `MediaSessionService`.
 * `null` when the running binary does not carry the module (Expo Go, a native build made before it); the iOS side
 * rejects every call with `NOT_AVAILABLE_ON_PLATFORM`. Loading never throws.
 */
export default requireOptionalNativeModule<AudioPlayerNative>('ReadmateAudioPlayer')
