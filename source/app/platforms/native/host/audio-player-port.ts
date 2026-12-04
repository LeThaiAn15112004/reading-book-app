/**
 * The real `AudioPlayerPort` (spec 022): the `ReadmateAudioPlayer` Expo module (`modules/audio-player`, Media3 on Android).
 * Looked up on use, like the local server, so a binary without the module (Expo Go, a stale native build, iOS) answers
 * `NOT_AVAILABLE_ON_PLATFORM` instead of failing at load. No rule lives here: validation is the service's, playback the
 * module's.
 */
import type {
  AudioCheckpointEntry,
  AudioNativeEvent,
  AudioOpenResult,
  AudioPlayerPort,
  AudioStateResult,
} from './audio-service'

type AudioPlayerModule = NonNullable<typeof import('../modules/audio-player').default>

function optionalModule(): AudioPlayerModule | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- looked up on use, not at module load
  return (require('../modules/audio-player').default as AudioPlayerModule | null) ?? null
}

function moduleOrThrow(): AudioPlayerModule {
  const module = optionalModule()
  if (!module) throw Object.assign(new Error('This build has no native audiobook player'), { code: 'NOT_AVAILABLE_ON_PLATFORM' })
  return module
}

export function createNativeAudioPlayerPort(): AudioPlayerPort {
  return {
    probe: (bookId) => moduleOrThrow().probe(bookId),
    open: async (args) => (await moduleOrThrow().open({ ...args })) as unknown as AudioOpenResult,
    play: (sessionId) => moduleOrThrow().play(sessionId),
    pause: (sessionId) => moduleOrThrow().pause(sessionId),
    seek: (sessionId, seconds) => moduleOrThrow().seek(sessionId, seconds),
    setRate: (sessionId, rate) => moduleOrThrow().setRate(sessionId, rate),
    setVolume: (sessionId, volume, muted) => moduleOrThrow().setVolume(sessionId, volume, muted),
    setSessionInfo: (sessionId, info) => moduleOrThrow().setSessionInfo(sessionId, { ...info }),
    setSleep: (sessionId, option) => moduleOrThrow().setSleep(sessionId, { ...option }),
    close: (sessionId) => moduleOrThrow().close(sessionId),
    state: async () => (await moduleOrThrow().state()) as unknown as AudioStateResult,
    takeCheckpoints: async () => (await moduleOrThrow().takeCheckpoints()) as unknown as { entries: AudioCheckpointEntry[] },
    ackCheckpoint: (bookId, updatedAt) => moduleOrThrow().ackCheckpoint(bookId, updatedAt),
    closeIfBook: async (bookId) => {
      // Removing a book must work in a build without the player too: there is nothing to close then.
      const module = optionalModule()
      if (module) await module.closeIfBook(bookId)
    },
    onEvent(listener) {
      const module = optionalModule()
      if (!module) return () => {}
      const subscription = module.addListener('onAudioEvent', (event) => listener(event as unknown as AudioNativeEvent))
      return () => subscription.remove()
    },
  }
}
