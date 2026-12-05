/**
 * The real `ReadAloudPort` (spec 020-6): the `ReadmateReadAloud` Expo module (`modules/audio-player`, Android
 * `TextToSpeech`). Looked up on use, like `audio-player-port.ts`, so a binary without the module (Expo Go, an older
 * build, iOS) answers `NOT_AVAILABLE_ON_PLATFORM` instead of failing at load. Native errors keep their `code` (the
 * service maps them). No rule lives here: validation is the service's, speaking the module's.
 */
import type { ReadAloudNativeEvent, ReadAloudPort, ReadAloudSnapshot, ReadAloudVoiceStatus } from './read-aloud-service'

type ReadAloudModule = NonNullable<typeof import('../modules/audio-player/read-aloud').default>

function optionalModule(): ReadAloudModule | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- looked up on use, not at module load
  return (require('../modules/audio-player/read-aloud').default as ReadAloudModule | null) ?? null
}

function moduleOrThrow(): ReadAloudModule {
  const module = optionalModule()
  if (!module) throw Object.assign(new Error('This build has no native read-aloud module'), { code: 'NOT_AVAILABLE_ON_PLATFORM' })
  return module
}

export function createNativeReadAloudPort(): ReadAloudPort {
  return {
    engine: () => moduleOrThrow().engine(),
    checkVoice: async (lang) => (await moduleOrThrow().checkVoice(lang)) as { status: ReadAloudVoiceStatus },
    openVoiceSettings: () => moduleOrThrow().openVoiceSettings(),
    start: (args) => moduleOrThrow().start({ ...args }),
    append: (sessionId, batch) => moduleOrThrow().append(sessionId, { ...batch }),
    restart: (sessionId, batch, play) => moduleOrThrow().restart(sessionId, { ...batch }, play),
    pause: (sessionId) => moduleOrThrow().pause(sessionId),
    resume: (sessionId) => moduleOrThrow().resume(sessionId),
    setRate: (sessionId, rate) => moduleOrThrow().setRate(sessionId, rate),
    stop: (sessionId) => moduleOrThrow().stop(sessionId),
    state: async () => (await moduleOrThrow().state()) as unknown as ReadAloudSnapshot | null,
    onEvent(listener) {
      const module = optionalModule()
      if (!module) return () => {}
      const subscription = module.addListener('onReadAloudEvent', (event) => listener(event as unknown as ReadAloudNativeEvent))
      return () => subscription.remove()
    },
  }
}
