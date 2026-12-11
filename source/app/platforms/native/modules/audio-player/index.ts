import { requireOptionalNativeModule, type EventSubscription } from 'expo'

/** One native event; the host relays it as the host event `audio` (spec 022, contracts/host-audio-service.md). */
export type NativeAudioEvent = { sessionId: string; type: string } & Record<string, unknown>

type AudioPlayerNative = {
  /** Throw-away player: proves `books/{bookId}/file` plays (≥ 0.2 s within 3 s); `durationSeconds` 0 = unknown. */
  probe(bookId: string): Promise<{ durationSeconds: number }>
  /** Spec 026: the same probe on a file under `zip-import/` (relative path); `durationSeconds` 0 = unknown. */
  probeFile(rel: string): Promise<{ durationSeconds: number }>
  open(options: Record<string, unknown>): Promise<Record<string, unknown>>
  play(sessionId: string): Promise<void>
  pause(sessionId: string): Promise<void>
  seek(sessionId: string, seconds: number): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  setVolume(sessionId: string, volume: number, muted: boolean): Promise<void>
  setSessionInfo(sessionId: string, info: Record<string, unknown>): Promise<void>
  setSleep(sessionId: string, option: Record<string, unknown>): Promise<void>
  close(sessionId: string): Promise<void>
  state(): Promise<{ session: Record<string, unknown> | null; notificationsEnabled: boolean }>
  takeCheckpoints(): Promise<{ entries: Record<string, unknown>[] }>
  ackCheckpoint(bookId: string, updatedAt: string): Promise<void>
  closeIfBook(bookId: string): Promise<void>
  addListener(event: 'onAudioEvent', listener: (event: NativeAudioEvent) => void): EventSubscription
}

/**
 * `null` when the running binary does not carry the module (Expo Go, or a native build made before it): the host then
 * answers `NOT_AVAILABLE_ON_PLATFORM`. Loading never throws; no logic here.
 */
export default requireOptionalNativeModule<AudioPlayerNative>('ReadmateAudioPlayer')
