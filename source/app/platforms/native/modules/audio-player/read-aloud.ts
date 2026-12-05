import { requireOptionalNativeModule, type EventSubscription } from 'expo'

/** One native event; the host relays it as the host event `readAloud` (spec 020-6, contracts/host-read-aloud.md). */
export type NativeReadAloudEvent = { sessionId: string; type: string } & Record<string, unknown>

type ReadAloudNative = {
  engine(): Promise<{ available: boolean }>
  checkVoice(lang: string): Promise<{ status: string }>
  openVoiceSettings(): Promise<{ opened: boolean }>
  start(args: Record<string, unknown>): Promise<{ sessionId: string }>
  append(sessionId: string, batch: Record<string, unknown>): Promise<{ queuedChars: number }>
  restart(sessionId: string, batch: Record<string, unknown>, play: boolean): Promise<{ queuedChars: number }>
  pause(sessionId: string): Promise<void>
  resume(sessionId: string): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  stop(sessionId: string): Promise<void>
  state(): Promise<Record<string, unknown> | null>
  addListener(event: 'onReadAloudEvent', listener: (event: NativeReadAloudEvent) => void): EventSubscription
}

/**
 * `null` when the running binary does not carry the module (Expo Go, a native build made before it, iOS): the host then
 * answers `NOT_AVAILABLE_ON_PLATFORM`. Loading never throws; no logic here.
 */
export default requireOptionalNativeModule<ReadAloudNative>('ReadmateReadAloud')
