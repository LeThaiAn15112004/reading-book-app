/**
 * The real `AudioPlayerPort` (spec 022): the native `ReadmateAudioPlayer` module, configured with the app's document
 * folder. Returns the unavailable port when the binary has no module (Expo Go, a stale native build), so the WebView
 * gets `NOT_AVAILABLE_ON_PLATFORM` instead of a crash.
 */
import { Paths } from 'expo-file-system'

import { unavailableAudioPort, type AudioPlayerPort } from './audio-service'
import type {
  AudioCheckpointEntry,
  AudioEventPayload,
  AudioOpenResult,
  AudioSessionSnapshot,
  AudioStateResult,
} from './protocol'

type AudioPlayerModule = NonNullable<typeof import('../modules/audio-player').default>

function optionalAudioPlayer(): AudioPlayerModule | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- looked up on use, not at module load
  return (require('../modules/audio-player').default as AudioPlayerModule | null) ?? null
}

export function createNativeAudioPlayerPort(): AudioPlayerPort {
  const native = optionalAudioPlayer()
  if (!native) return unavailableAudioPort()
  native.configure(Paths.document.uri)
  return {
    probe: (bookId) => native.probe(bookId),
    open: (args) => native.open(args) as Promise<AudioOpenResult>,
    play: (id) => native.play(id),
    pause: (id) => native.pause(id),
    seek: (id, seconds) => native.seek(id, seconds),
    setRate: (id, rate) => native.setRate(id, rate),
    setVolume: (id, volume, muted) => native.setVolume(id, volume, muted),
    setSessionInfo: (id, info) => native.setSessionInfo(id, info as Record<string, unknown>),
    setSleep: (id, sleep) => native.setSleep(id, sleep as Record<string, unknown>),
    close: (id) => native.close(id),
    closeIfBook: (bookId, reason) => native.closeIfBook(bookId, reason),
    state: async () => {
      const raw = await native.state()
      return { session: (raw.session as AudioSessionSnapshot | null) ?? null, notificationsEnabled: raw.notificationsEnabled } satisfies AudioStateResult
    },
    takeCheckpoints: async () => ({ entries: (await native.takeCheckpoints()).entries as unknown as AudioCheckpointEntry[] }),
    ackCheckpoint: (bookId, updatedAt) => native.ackCheckpoint(bookId, updatedAt),
    onEvent: (listener) => {
      const sub = native.addListener('onAudioEvent', (event) => listener(event as unknown as AudioEventPayload))
      return () => sub.remove()
    },
  }
}
