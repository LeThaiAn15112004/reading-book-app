/**
 * `audio.*` host requests (spec 022, `specs/022-mobile-audiobooks/contracts/host-audio-service.md`): the WebView drives the
 * native audiobook player (Expo module `modules/audio-player`, Media3) through this dispatcher. Every argument is validated
 * here (a `bookId` / `sessionId` must be a UUID, numbers finite and in range) before the native port sees it; no path and no
 * audio bytes ever cross. Native events come back as the host event `audio`. Plain TypeScript with the native module behind
 * the `AudioPlayerPort` interface, so the vitest suite runs it on a fake port. The host imports none of the core (OD-1): the
 * few bounds below are literal copies, each pointing at its core source.
 */
import { isUuid } from './encoding'
import { HostServiceError } from './protocol'
import { argsObject } from './rpc'

/** Core `MIN_PLAYBACK_RATE` / `MAX_PLAYBACK_RATE` (`source/core/src/audio/audio-playback.ts`). */
export const AUDIO_MIN_RATE = 0.25
export const AUDIO_MAX_RATE = 4
/** Core `MAX_CHAPTERS` (`source/core/src/audio/audio-timeline.ts`). */
export const AUDIO_MAX_CHAPTERS = 2000
/** Upper bound for a position (≈ 115 days), as core `audio-progress.ts`. */
export const AUDIO_MAX_SECONDS = 10_000_000
const MAX_SKIP_SECONDS = 600
/**
 * Spec 026: a chapter file of a multi-chapter audiobook — core `chapterFileName` (`audio-book-layout.ts`,
 * `CHAPTER_FILE_NAME`): `NNNN-xxxxxxxx.ext`, a basename, never a path.
 */
export const AUDIO_TRACK_FILE = /^[0-9]{4,6}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$/
const MAX_TEXT_CHARS = 500
const MAX_LABEL_CHARS = 80

export type AudioSessionState = 'opening' | 'ready' | 'playing' | 'ended' | 'error'

/** A snapshot of the one native session (`audio.state`, `audio.open`). */
export interface AudioSessionSnapshot {
  sessionId: string
  bookId: string
  /** Spec 026: the chapter file being played (multi-chapter audiobook); absent / null otherwise. */
  trackFile?: string | null
  state: AudioSessionState
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  volume: number
  muted: boolean
  buffering: boolean
}

export interface AudioOpenArgs {
  bookId: string
  /** Spec 026: the chapter file to play (`AUDIO_TRACK_FILE`); absent = the single-file book's `books/{id}/file`. */
  trackFile?: string
  startSeconds: number
  playbackRate: number
  volume: number
  muted: boolean
  skipBackSeconds: number
  skipForwardSeconds: number
  metadata: AudioSessionMetadata
  chapters: AudioSessionChapter[]
}

export interface AudioSessionMetadata {
  title: string
  author?: string
  hasCover: boolean
}

export interface AudioSessionChapter {
  startSeconds: number
  title: string
}

export interface AudioSessionLabels {
  play: string
  pause: string
  skipBack: string
  skipForward: string
}

export interface AudioSessionInfo {
  skipBackSeconds?: number
  skipForwardSeconds?: number
  metadata?: AudioSessionMetadata
  chapters?: AudioSessionChapter[]
  labels?: AudioSessionLabels
  /** Spec 026: whether there is a chapter before / after the one playing (system next / previous become `trackCommand`). */
  trackNav?: { hasPrevious: boolean; hasNext: boolean }
}

export type AudioSleepOption = { kind: 'off' } | { kind: 'at'; atEpochMs: number } | { kind: 'position'; seconds: number }

export interface AudioCheckpointEntry {
  bookId: string
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  updatedAt: string
  /** Spec 026: the chapter file the position belongs to (multi-chapter audiobook). */
  trackFile?: string | null
}

export type AudioSessionEndReason = 'closed' | 'replaced' | 'dismissed' | 'removed'

/** What the native player emits; the service relays it as the host event `audio` (`{ sessionId, type, … }`). */
export type AudioNativeEvent =
  | { sessionId: string; type: 'state'; state: AudioSessionState; positionSeconds: number; durationSeconds: number | null; playbackRate: number; buffering: boolean }
  | { sessionId: string; type: 'time'; positionSeconds: number }
  | { sessionId: string; type: 'ended'; positionSeconds: number }
  | { sessionId: string; type: 'error'; code: string }
  | { sessionId: string; type: 'sleepFired'; positionSeconds: number }
  | { sessionId: string; type: 'sessionEnded'; reason: AudioSessionEndReason }
  /** Spec 026: system next / previous on a multi-chapter audiobook; the WebView switches the chapter. */
  | { sessionId: string; type: 'trackCommand'; command: 'next' | 'previous' }

/** `audio.state`: the running session, if any, and whether the system shows the app's notifications (research R7 hint). */
export interface AudioStateResult {
  session: AudioSessionSnapshot | null
  notificationsEnabled: boolean
}

export interface AudioOpenResult {
  sessionId: string
  durationSeconds: number | null
  /** True when the book was already playing natively: the session was adopted, nothing restarted (research R11). */
  attached: boolean
  snapshot: AudioSessionSnapshot
}

/**
 * The native player as the host sees it. A failure throws an `Error` with a `code` (`NOT_FOUND`, `NOT_PLAYABLE`,
 * `NO_SESSION`, `NOT_AVAILABLE_ON_PLATFORM`); anything else becomes `INTERNAL`.
 */
export interface AudioPlayerPort {
  probe(bookId: string): Promise<{ durationSeconds: number }>
  open(args: AudioOpenArgs): Promise<AudioOpenResult>
  play(sessionId: string): Promise<void>
  pause(sessionId: string): Promise<void>
  seek(sessionId: string, seconds: number): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  setVolume(sessionId: string, volume: number, muted: boolean): Promise<void>
  setSessionInfo(sessionId: string, info: AudioSessionInfo): Promise<void>
  setSleep(sessionId: string, option: AudioSleepOption): Promise<void>
  close(sessionId: string): Promise<void>
  state(): Promise<AudioStateResult>
  takeCheckpoints(): Promise<{ entries: AudioCheckpointEntry[] }>
  ackCheckpoint(bookId: string, updatedAt: string): Promise<void>
  /** Host-internal: end the session if it holds this book (`sessionEnded 'removed'`) and drop its checkpoint entry. */
  closeIfBook(bookId: string): Promise<void>
  onEvent(listener: (event: AudioNativeEvent) => void): () => void
}

const PORT_CODES = new Set(['NOT_FOUND', 'NOT_PLAYABLE', 'NO_SESSION', 'NOT_AVAILABLE_ON_PLATFORM', 'INVALID_ARGUMENT'])

function invalid(message: string): never {
  throw new HostServiceError('INVALID_ARGUMENT', message)
}

function uuidArg(value: unknown, name: string): string {
  if (!isUuid(value)) invalid(`${name} must be a UUID`)
  return (value as string).toLowerCase()
}

function numberArg(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid(`${name} must be a number from ${min} to ${max}`)
  return value
}

function boolArg(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') invalid(`${name} must be a boolean`)
  return value
}

function textArg(value: unknown, name: string, max: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) invalid(`${name} must be a ${allowEmpty ? '' : 'non-empty '}string of at most ${max} characters`)
  return value
}

/** A nested object argument (the request itself goes through `argsObject`). */
function objArg(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${name} must be an object`)
  return value as Record<string, unknown>
}

function metadataArg(value: unknown): AudioSessionMetadata {
  const o = objArg(value, 'metadata')
  const out: AudioSessionMetadata = { title: textArg(o.title, 'metadata.title', MAX_TEXT_CHARS, true), hasCover: boolArg(o.hasCover, 'metadata.hasCover') }
  if (o.author !== undefined && o.author !== null) out.author = textArg(o.author, 'metadata.author', MAX_TEXT_CHARS, true)
  return out
}

function chaptersArg(value: unknown): AudioSessionChapter[] {
  if (!Array.isArray(value) || value.length > AUDIO_MAX_CHAPTERS) invalid(`chapters must be a list of at most ${AUDIO_MAX_CHAPTERS}`)
  return value.map((c, i) => {
    const o = objArg(c, `chapters[${i}]`)
    return {
      startSeconds: numberArg(o.startSeconds, `chapters[${i}].startSeconds`, 0, AUDIO_MAX_SECONDS),
      title: textArg(o.title, `chapters[${i}].title`, MAX_TEXT_CHARS, true),
    }
  })
}

function labelsArg(value: unknown): AudioSessionLabels {
  const o = objArg(value, 'labels')
  return {
    play: textArg(o.play, 'labels.play', MAX_LABEL_CHARS),
    pause: textArg(o.pause, 'labels.pause', MAX_LABEL_CHARS),
    skipBack: textArg(o.skipBack, 'labels.skipBack', MAX_LABEL_CHARS),
    skipForward: textArg(o.skipForward, 'labels.skipForward', MAX_LABEL_CHARS),
  }
}

function sleepArg(value: unknown): AudioSleepOption {
  const o = objArg(value, 'sleep')
  if (o.kind === 'off') return { kind: 'off' }
  if (o.kind === 'at') return { kind: 'at', atEpochMs: numberArg(o.atEpochMs, 'atEpochMs', 0, 8.64e15) }
  if (o.kind === 'position') return { kind: 'position', seconds: numberArg(o.seconds, 'seconds', 0, AUDIO_MAX_SECONDS) }
  return invalid("sleep kind must be 'off', 'at' or 'position'")
}

function infoArg(o: Record<string, unknown>): AudioSessionInfo {
  const info: AudioSessionInfo = {}
  if (o.skipBackSeconds !== undefined) info.skipBackSeconds = numberArg(o.skipBackSeconds, 'skipBackSeconds', 1, MAX_SKIP_SECONDS)
  if (o.skipForwardSeconds !== undefined) info.skipForwardSeconds = numberArg(o.skipForwardSeconds, 'skipForwardSeconds', 1, MAX_SKIP_SECONDS)
  if (o.metadata !== undefined) info.metadata = metadataArg(o.metadata)
  if (o.chapters !== undefined) info.chapters = chaptersArg(o.chapters)
  if (o.labels !== undefined) info.labels = labelsArg(o.labels)
  if (o.trackNav !== undefined) {
    const nav = objArg(o.trackNav, 'trackNav')
    info.trackNav = { hasPrevious: boolArg(nav.hasPrevious, 'trackNav.hasPrevious'), hasNext: boolArg(nav.hasNext, 'trackNav.hasNext') }
  }
  return info
}

/** A port failure as a stable host error; an unknown failure is re-thrown (the dispatcher answers `INTERNAL`). */
async function viaPort<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (typeof code === 'string' && PORT_CODES.has(code)) {
      throw new HostServiceError(code as 'NOT_FOUND', error instanceof Error ? error.message : code)
    }
    throw error
  }
}

export interface AudioServiceOptions {
  port: AudioPlayerPort
  /** Sends the host event `audio` with this payload. */
  emit: (payload: AudioNativeEvent) => void
}

export function createAudioService({ port, emit }: AudioServiceOptions) {
  port.onEvent((event) => emit(event))
  const session = (raw: unknown) => {
    const o = argsObject(raw)
    return { o, sessionId: uuidArg(o.sessionId, 'sessionId') }
  }
  return {
    async probe(raw: unknown): Promise<{ ok: true; durationSeconds: number }> {
      const bookId = uuidArg(argsObject(raw).bookId, 'bookId')
      const { durationSeconds } = await viaPort(() => port.probe(bookId))
      return { ok: true, durationSeconds }
    },
    async open(raw: unknown): Promise<AudioOpenResult> {
      const o = argsObject(raw)
      const args: AudioOpenArgs = {
        bookId: uuidArg(o.bookId, 'bookId'),
        startSeconds: numberArg(o.startSeconds, 'startSeconds', 0, AUDIO_MAX_SECONDS),
        playbackRate: numberArg(o.playbackRate, 'playbackRate', AUDIO_MIN_RATE, AUDIO_MAX_RATE),
        volume: numberArg(o.volume, 'volume', 0, 1),
        muted: boolArg(o.muted, 'muted'),
        skipBackSeconds: numberArg(o.skipBackSeconds, 'skipBackSeconds', 1, MAX_SKIP_SECONDS),
        skipForwardSeconds: numberArg(o.skipForwardSeconds, 'skipForwardSeconds', 1, MAX_SKIP_SECONDS),
        metadata: metadataArg(o.metadata),
        chapters: chaptersArg(o.chapters ?? []),
      }
      if (o.trackFile !== undefined) {
        if (typeof o.trackFile !== 'string' || !AUDIO_TRACK_FILE.test(o.trackFile)) invalid('trackFile must be a chapter file name')
        args.trackFile = o.trackFile
      }
      return viaPort(() => port.open(args))
    },
    async play(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.play(sessionId))
      return { ok: true }
    },
    async pause(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.pause(sessionId))
      return { ok: true }
    },
    async seek(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const seconds = numberArg(o.seconds, 'seconds', 0, AUDIO_MAX_SECONDS)
      await viaPort(() => port.seek(sessionId, seconds))
      return { ok: true }
    },
    async setRate(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const rate = numberArg(o.rate, 'rate', AUDIO_MIN_RATE, AUDIO_MAX_RATE)
      await viaPort(() => port.setRate(sessionId, rate))
      return { ok: true }
    },
    async setVolume(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const volume = numberArg(o.volume, 'volume', 0, 1)
      const muted = boolArg(o.muted, 'muted')
      await viaPort(() => port.setVolume(sessionId, volume, muted))
      return { ok: true }
    },
    async setSessionInfo(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const info = infoArg(o)
      await viaPort(() => port.setSessionInfo(sessionId, info))
      return { ok: true }
    },
    async setSleep(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const option = sleepArg(o.sleep)
      await viaPort(() => port.setSleep(sessionId, option))
      return { ok: true }
    },
    async close(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.close(sessionId))
      return { ok: true }
    },
    async state(): Promise<AudioStateResult> {
      const { session: snapshot, notificationsEnabled } = await viaPort(() => port.state())
      return { session: snapshot, notificationsEnabled }
    },
    async takeCheckpoints(): Promise<{ entries: AudioCheckpointEntry[] }> {
      return viaPort(() => port.takeCheckpoints())
    },
    /** Spec 026: a book is being removed — end the native session if it plays that book, drop its checkpoint entry. */
    async closeIfBook(raw: unknown): Promise<{ ok: true }> {
      const bookId = uuidArg(argsObject(raw).bookId, 'bookId')
      await viaPort(() => port.closeIfBook(bookId))
      return { ok: true }
    },
    async ackCheckpoint(raw: unknown): Promise<{ ok: true }> {
      const o = argsObject(raw)
      const bookId = uuidArg(o.bookId, 'bookId')
      const updatedAt = textArg(o.updatedAt, 'updatedAt', 40)
      await viaPort(() => port.ackCheckpoint(bookId, updatedAt))
      return { ok: true }
    },
  }
}
