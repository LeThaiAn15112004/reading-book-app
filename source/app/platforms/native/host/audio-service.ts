/**
 * The host `audio` service (spec 022, research R1 / R9; `specs/022-mobile-audiobooks/contracts/host-audio-service.md`).
 * A thin, validating dispatcher in front of an `AudioPlayerPort` — the native player module on a device, a fake in the
 * tests. No path and no audio bytes ever cross it: the WebView names a book by its UUID and the native side resolves
 * `books/{id}/file` itself. Plain TypeScript (no React Native import) and no core import (OD-1).
 */
import { isUuid } from './encoding'
import {
  HostServiceError,
  type AudioCheckpointEntry,
  type AudioEventPayload,
  type AudioOpenArgs,
  type AudioOpenResult,
  type AudioSessionEndReason,
  type AudioSessionInfo,
  type AudioSleep,
  type AudioStateResult,
} from './protocol'
import { argsObject, type ServiceMethod } from './rpc'

/** What the native player offers. Errors carry a `code` (`NOT_FOUND`, `NOT_PLAYABLE`, `NO_SESSION`, …). */
export interface AudioPlayerPort {
  probe(bookId: string): Promise<{ durationSeconds: number }>
  open(args: AudioOpenArgs): Promise<AudioOpenResult>
  play(sessionId: string): Promise<void>
  pause(sessionId: string): Promise<void>
  seek(sessionId: string, seconds: number): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  setVolume(sessionId: string, volume: number, muted: boolean): Promise<void>
  setSessionInfo(sessionId: string, info: AudioSessionInfo): Promise<void>
  setSleep(sessionId: string, sleep: AudioSleep): Promise<void>
  close(sessionId: string): Promise<void>
  /** Host-internal (book removal): ends the session if it holds `bookId` and drops the book's checkpoint entry. */
  closeIfBook(bookId: string, reason: AudioSessionEndReason): Promise<void>
  state(): Promise<AudioStateResult>
  takeCheckpoints(): Promise<{ entries: AudioCheckpointEntry[] }>
  ackCheckpoint(bookId: string, updatedAt: string): Promise<void>
  onEvent(listener: (payload: AudioEventPayload) => void): () => void
}

/**
 * Playback rate bounds — the same numbers as core `MIN_PLAYBACK_RATE` / `MAX_PLAYBACK_RATE` (`core/src/audio/audio-playback.ts`);
 * written here because the host imports none of the core (OD-1).
 */
export const AUDIO_MIN_RATE = 0.25
export const AUDIO_MAX_RATE = 4
/** A skip length the reader can choose is one of core `SKIP_LENGTHS` (5–60 s); anything in 1–600 s is accepted here. */
const MAX_SKIP_SECONDS = 600
const MAX_LABEL_CHARS = 80
const MAX_TITLE_CHARS = 1000
const MAX_CHAPTERS = 2000
/** Sleep "at" must be in the future and within a day. */
const MAX_SLEEP_AHEAD_MS = 24 * 60 * 60 * 1000

const NATIVE_CODES = new Set(['INVALID_ARGUMENT', 'NOT_FOUND', 'NOT_PLAYABLE', 'NO_SESSION', 'NOT_AVAILABLE_ON_PLATFORM'])

function uuid(args: Record<string, unknown>, name: string): string {
  const value = args[name]
  if (!isUuid(value)) throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a UUID`)
  return value.toLowerCase()
}

function finite(args: Record<string, unknown>, name: string, min: number, max: number): number {
  const value = args[name]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a number from ${min} to ${max}`)
  }
  return value
}

function bool(args: Record<string, unknown>, name: string): boolean {
  const value = args[name]
  if (typeof value !== 'boolean') throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a boolean`)
  return value
}

function text(value: unknown, name: string, max: number, required: boolean): string | undefined {
  if (value === undefined && !required) return undefined
  if (typeof value !== 'string' || (required && value.length === 0) || value.length > max) {
    throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a${required ? ' non-empty' : ''} string of at most ${max} characters`)
  }
  return value
}

function sessionInfo(raw: unknown): AudioSessionInfo {
  const args = argsObject(raw)
  const info: AudioSessionInfo = {}
  if (args.skipBackSeconds !== undefined) info.skipBackSeconds = finite(args, 'skipBackSeconds', 1, MAX_SKIP_SECONDS)
  if (args.skipForwardSeconds !== undefined) info.skipForwardSeconds = finite(args, 'skipForwardSeconds', 1, MAX_SKIP_SECONDS)
  if (args.metadata !== undefined) {
    const m = argsObject(args.metadata)
    info.metadata = {
      title: text(m.title, 'metadata.title', MAX_TITLE_CHARS, true) as string,
      hasCover: bool(m, 'hasCover'),
    }
    const author = text(m.author, 'metadata.author', MAX_TITLE_CHARS, false)
    if (author !== undefined) info.metadata.author = author
  }
  if (args.chapters !== undefined) {
    if (!Array.isArray(args.chapters) || args.chapters.length > MAX_CHAPTERS) {
      throw new HostServiceError('INVALID_ARGUMENT', `chapters must be a list of at most ${MAX_CHAPTERS}`)
    }
    info.chapters = args.chapters.map((c, i) => {
      const chapter = argsObject(c)
      return {
        startSeconds: finite(chapter, 'startSeconds', 0, Number.MAX_SAFE_INTEGER),
        title: text(chapter.title, `chapters[${i}].title`, MAX_TITLE_CHARS, false) ?? '',
      }
    })
  }
  if (args.labels !== undefined) {
    const l = argsObject(args.labels)
    info.labels = {
      play: text(l.play, 'labels.play', MAX_LABEL_CHARS, true) as string,
      pause: text(l.pause, 'labels.pause', MAX_LABEL_CHARS, true) as string,
      skipBack: text(l.skipBack, 'labels.skipBack', MAX_LABEL_CHARS, true) as string,
      skipForward: text(l.skipForward, 'labels.skipForward', MAX_LABEL_CHARS, true) as string,
    }
  }
  return info
}

function sleepOption(raw: unknown, now: number): AudioSleep {
  const args = argsObject(raw)
  if (args.kind === 'off') return { kind: 'off' }
  if (args.kind === 'at') return { kind: 'at', atEpochMs: finite(args, 'atEpochMs', now, now + MAX_SLEEP_AHEAD_MS) }
  if (args.kind === 'position') return { kind: 'position', seconds: finite(args, 'seconds', 0, Number.MAX_SAFE_INTEGER) }
  throw new HostServiceError('INVALID_ARGUMENT', "sleep.kind must be 'off', 'at' or 'position'")
}

/** Native errors keep their stable code; anything else is re-thrown as is (the dispatcher answers `INTERNAL`). */
async function native<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (typeof code === 'string' && NATIVE_CODES.has(code)) {
      throw new HostServiceError(code as 'NOT_FOUND', (error as Error).message || code)
    }
    throw error
  }
}

export interface AudioServiceOptions {
  port: AudioPlayerPort
  /** Delivers an `audio` host event to the WebView. */
  emit: (payload: AudioEventPayload) => void
  now?: () => number
}

export interface AudioService {
  /** The `audio.*` methods of the service table. */
  methods: Record<string, ServiceMethod>
  /** Stops relaying native events (host teardown). Not a host method. */
  dispose(): void
}

export function createAudioService(options: AudioServiceOptions): AudioService {
  const { port } = options
  const now = options.now ?? Date.now
  const unsubscribe = port.onEvent((payload) => options.emit(payload))
  const session = (args: Record<string, unknown>) => uuid(args, 'sessionId')

  const methods: Record<string, ServiceMethod> = {
    probe: (raw) => {
      const args = argsObject(raw)
      return native(() => port.probe(uuid(args, 'bookId')))
    },
    open: (raw) => {
      const args = argsObject(raw)
      return native(() =>
        port.open({
          bookId: uuid(args, 'bookId'),
          startSeconds: finite(args, 'startSeconds', 0, Number.MAX_SAFE_INTEGER),
          playbackRate: finite(args, 'playbackRate', AUDIO_MIN_RATE, AUDIO_MAX_RATE),
          volume: finite(args, 'volume', 0, 1),
          muted: bool(args, 'muted'),
        }),
      )
    },
    play: (raw) => native(() => port.play(session(argsObject(raw)))),
    pause: (raw) => native(() => port.pause(session(argsObject(raw)))),
    seek: (raw) => {
      const args = argsObject(raw)
      return native(() => port.seek(session(args), finite(args, 'seconds', 0, Number.MAX_SAFE_INTEGER)))
    },
    setRate: (raw) => {
      const args = argsObject(raw)
      return native(() => port.setRate(session(args), finite(args, 'rate', AUDIO_MIN_RATE, AUDIO_MAX_RATE)))
    },
    setVolume: (raw) => {
      const args = argsObject(raw)
      return native(() => port.setVolume(session(args), finite(args, 'volume', 0, 1), bool(args, 'muted')))
    },
    setSessionInfo: (raw) => {
      const args = argsObject(raw)
      return native(() => port.setSessionInfo(session(args), sessionInfo(args.info)))
    },
    setSleep: (raw) => {
      const args = argsObject(raw)
      return native(() => port.setSleep(session(args), sleepOption(args.sleep, now())))
    },
    close: (raw) => native(() => port.close(session(argsObject(raw)))),
    state: () => native(() => port.state()),
    takeCheckpoints: () => native(() => port.takeCheckpoints()),
    ackCheckpoint: (raw) => {
      const args = argsObject(raw)
      const updatedAt = text(args.updatedAt, 'updatedAt', 64, true) as string
      return native(() => port.ackCheckpoint(uuid(args, 'bookId'), updatedAt))
    },
  }
  return { methods, dispose: unsubscribe }
}

/** A port for a platform without the native player: every call answers `NOT_AVAILABLE_ON_PLATFORM`. */
export function unavailableAudioPort(): AudioPlayerPort {
  const refuse = () => Promise.reject(new HostServiceError('NOT_AVAILABLE_ON_PLATFORM', 'There is no audio player on this platform'))
  return {
    probe: refuse,
    open: refuse,
    play: refuse,
    pause: refuse,
    seek: refuse,
    setRate: refuse,
    setVolume: refuse,
    setSessionInfo: refuse,
    setSleep: refuse,
    close: refuse,
    closeIfBook: () => Promise.resolve(),
    state: () => Promise.resolve({ session: null, notificationsEnabled: true }),
    takeCheckpoints: () => Promise.resolve({ entries: [] }),
    ackCheckpoint: () => Promise.resolve(),
    onEvent: () => () => undefined,
  }
}
