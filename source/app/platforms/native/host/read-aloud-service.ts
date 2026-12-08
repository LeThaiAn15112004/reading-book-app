/**
 * `readAloud.*` host requests (spec 020-6, `specs/020-phone-reader-tools/020-6-read-aloud/contracts/host-read-aloud.md`):
 * the WebView drives the native speech queue (Expo module `ReadmateReadAloud` in `modules/audio-player`) through this
 * dispatcher. Every argument is validated here before the native port sees it; one bad item refuses the whole call and
 * nothing is queued. Only sentence text crosses (no path, no book bytes). Native events come back as the host event
 * `readAloud`, payload unchanged. Same shape as `audio-service.ts`: the native module sits behind `ReadAloudPort`, so the
 * vitest suite runs it on a fake port. The host imports none of the core (OD-1): the bounds below are literal copies,
 * each naming its source.
 */
import { isUuid } from './encoding'
import { HostServiceError } from './protocol'
import { argsObject } from './rpc'

/** Core `READ_ALOUD_RATES` (`source/core/src/app-models/phone-read-aloud.ts`). */
export const READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5, 2] as const
export type ReadAloudRate = (typeof READ_ALOUD_RATES)[number]
/** contracts/host-read-aloud.md `StartArgs`. */
const MAX_ITEMS = 2000
const MAX_ITEM_CHARS = 1000
const MAX_LANG_CHARS = 35
const LANG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/
const ITEM_KEY = /^\d{1,5}:\d{1,6}$/
const MAX_CHAPTER_TITLE_CHARS = 200
const MAX_METADATA_CHARS = 500
const MAX_LABEL_CHARS = 80

export type ReadAloudVoiceStatus = 'available' | 'missingData' | 'notSupported'
export type ReadAloudNativeStatus = 'starting' | 'playing' | 'paused'
export type ReadAloudPauseReason = 'user' | 'focusLost' | 'ducked' | 'noisy' | 'waitingForText' | 'engine'

export interface ReadAloudItem {
  key: string
  text: string
}

/** One or more whole sections in one language (`append` / `restart`; `start` carries one too). */
export interface ReadAloudBatch {
  items: ReadAloudItem[]
  lang: string
  chapterTitle?: string
  endOfBook: boolean
}

export interface ReadAloudStartArgs extends ReadAloudBatch {
  bookId: string
  voice: 'language' | 'default'
  rate: ReadAloudRate
  metadata: { title: string; author?: string; hasCover: boolean }
  /** `speed`: one label per speed step, in the order of the steps (the notification's speed button). */
  labels: { play: string; pause: string; stop: string; speed: string[] }
}

export interface ReadAloudSnapshot {
  sessionId: string
  bookId: string
  status: ReadAloudNativeStatus
  pauseReason: ReadAloudPauseReason | null
  currentKey: string | null
  rate: number
  queuedChars: number
  endOfBook: boolean
}

/** What the native queue emits; relayed as the host event `readAloud`. */
export type ReadAloudNativeEvent =
  | { sessionId: string; type: 'itemStarted'; key: string }
  | { sessionId: string; type: 'state'; status: ReadAloudNativeStatus; pauseReason: ReadAloudPauseReason | null }
  | { sessionId: string; type: 'needText'; queuedChars: number }
  | { sessionId: string; type: 'voiceFallback'; lang: string }
  | { sessionId: string; type: 'rate'; rate: number }
  | { sessionId: string; type: 'ended'; reason: 'endOfBook' | 'stopped' | 'dismissed' | 'replaced' | 'error'; code?: string }

/**
 * The native queue as the host sees it. A failure throws an `Error` with a `code` (`NO_SESSION`, `INVALID_ARGUMENT` —
 * incl. over 200 000 queued characters —, `ENGINE_UNAVAILABLE`, `NOT_AVAILABLE_ON_PLATFORM`); anything else becomes
 * `INTERNAL`.
 */
export interface ReadAloudPort {
  engine(): Promise<{ available: boolean }>
  checkVoice(lang: string): Promise<{ status: ReadAloudVoiceStatus }>
  openVoiceSettings(): Promise<{ opened: boolean }>
  start(args: ReadAloudStartArgs): Promise<{ sessionId: string }>
  append(sessionId: string, batch: ReadAloudBatch): Promise<{ queuedChars: number }>
  restart(sessionId: string, batch: ReadAloudBatch, play: boolean): Promise<{ queuedChars: number }>
  pause(sessionId: string): Promise<void>
  resume(sessionId: string): Promise<void>
  setRate(sessionId: string, rate: number): Promise<void>
  stop(sessionId: string): Promise<void>
  state(): Promise<ReadAloudSnapshot | null>
  onEvent(listener: (event: ReadAloudNativeEvent) => void): () => void
}

const PORT_CODES = new Set(['NO_SESSION', 'INVALID_ARGUMENT', 'ENGINE_UNAVAILABLE', 'NOT_AVAILABLE_ON_PLATFORM'])

function invalid(message: string): never {
  throw new HostServiceError('INVALID_ARGUMENT', message)
}

function uuidArg(value: unknown, name: string): string {
  if (!isUuid(value)) invalid(`${name} must be a UUID`)
  return value
}

function boolArg(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') invalid(`${name} must be a boolean`)
  return value
}

/** A string of 1…max characters (blank-only counts as empty). */
function textArg(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) invalid(`${name} must be a non-empty string of at most ${max} characters`)
  return value
}

function optionalTextArg(value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || value.length > max) invalid(`${name} must be a string of at most ${max} characters`)
  return value
}

function objArg(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${name} must be an object`)
  return value as Record<string, unknown>
}

function langArg(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_LANG_CHARS || !LANG.test(value)) invalid('lang must be a BCP-47 tag of at most 35 characters')
  return value
}

function rateArg(value: unknown): ReadAloudRate {
  if (!READ_ALOUD_RATES.includes(value as ReadAloudRate)) invalid(`rate must be one of ${READ_ALOUD_RATES.join(', ')}`)
  return value as ReadAloudRate
}

function itemsArg(value: unknown): ReadAloudItem[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ITEMS) invalid(`items must be a list of 1 to ${MAX_ITEMS}`)
  return value.map((raw, i) => {
    const o = objArg(raw, `items[${i}]`)
    if (typeof o.key !== 'string' || !ITEM_KEY.test(o.key)) invalid(`items[${i}].key must be "<section>:<segment>"`)
    if (typeof o.text !== 'string' || o.text.length === 0 || o.text.length > MAX_ITEM_CHARS) {
      invalid(`items[${i}].text must be 1 to ${MAX_ITEM_CHARS} characters`)
    }
    return { key: o.key, text: o.text }
  })
}

function batchArg(o: Record<string, unknown>): ReadAloudBatch {
  const batch: ReadAloudBatch = { items: itemsArg(o.items), lang: langArg(o.lang), endOfBook: boolArg(o.endOfBook, 'endOfBook') }
  const chapterTitle = optionalTextArg(o.chapterTitle, 'chapterTitle', MAX_CHAPTER_TITLE_CHARS)
  if (chapterTitle !== undefined) batch.chapterTitle = chapterTitle
  return batch
}

/** One label per speed step (as many as `READ_ALOUD_RATES`, in order), each 1–80 characters. */
function speedLabelsArg(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== READ_ALOUD_RATES.length) {
    invalid(`labels.speed must list ${READ_ALOUD_RATES.length} labels`)
  }
  return value.map((label, i) => textArg(label, `labels.speed[${i}]`, MAX_LABEL_CHARS))
}

function startArg(o: Record<string, unknown>): ReadAloudStartArgs {
  const bookId = uuidArg(o.bookId, 'bookId')
  if (o.voice !== 'language' && o.voice !== 'default') invalid("voice must be 'language' or 'default'")
  const rate = rateArg(o.rate)
  const m = objArg(o.metadata, 'metadata')
  const metadata: ReadAloudStartArgs['metadata'] = {
    title: textArg(m.title, 'metadata.title', MAX_METADATA_CHARS),
    hasCover: boolArg(m.hasCover, 'metadata.hasCover'),
  }
  const author = optionalTextArg(m.author, 'metadata.author', MAX_METADATA_CHARS)
  if (author !== undefined) metadata.author = author
  const l = objArg(o.labels, 'labels')
  const labels = {
    play: textArg(l.play, 'labels.play', MAX_LABEL_CHARS),
    pause: textArg(l.pause, 'labels.pause', MAX_LABEL_CHARS),
    stop: textArg(l.stop, 'labels.stop', MAX_LABEL_CHARS),
    speed: speedLabelsArg(l.speed),
  }
  return { bookId, ...batchArg(o), voice: o.voice, rate, metadata, labels }
}

/** A port failure with a known code as a stable host error; anything else is re-thrown (the dispatcher answers `INTERNAL`). */
async function viaPort<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (typeof code === 'string' && PORT_CODES.has(code)) {
      throw new HostServiceError(code as 'NO_SESSION', error instanceof Error ? error.message : code)
    }
    throw error
  }
}

export interface ReadAloudServiceOptions {
  port: ReadAloudPort
  /** Sends the host event `readAloud` with this payload. */
  emit: (payload: ReadAloudNativeEvent) => void
}

export function createReadAloudService({ port, emit }: ReadAloudServiceOptions) {
  port.onEvent((event) => emit(event))
  const session = (raw: unknown) => {
    const o = argsObject(raw)
    return { o, sessionId: uuidArg(o.sessionId, 'sessionId') }
  }
  return {
    engine: () => viaPort(() => port.engine()),
    checkVoice: (raw: unknown) => {
      const lang = langArg(argsObject(raw).lang)
      return viaPort(() => port.checkVoice(lang))
    },
    openVoiceSettings: () => viaPort(() => port.openVoiceSettings()),
    start: (raw: unknown) => {
      const args = startArg(argsObject(raw))
      return viaPort(() => port.start(args))
    },
    append: (raw: unknown) => {
      const { o, sessionId } = session(raw)
      const batch = batchArg(o)
      return viaPort(() => port.append(sessionId, batch))
    },
    restart: (raw: unknown) => {
      const { o, sessionId } = session(raw)
      const batch = batchArg(o)
      const play = boolArg(o.play, 'play')
      return viaPort(() => port.restart(sessionId, batch, play))
    },
    async pause(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.pause(sessionId))
      return { ok: true }
    },
    async resume(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.resume(sessionId))
      return { ok: true }
    },
    async setRate(raw: unknown): Promise<{ ok: true }> {
      const { o, sessionId } = session(raw)
      const rate = rateArg(o.rate)
      await viaPort(() => port.setRate(sessionId, rate))
      return { ok: true }
    },
    async stop(raw: unknown): Promise<{ ok: true }> {
      const { sessionId } = session(raw)
      await viaPort(() => port.stop(sessionId))
      return { ok: true }
    },
    state: () => viaPort(() => port.state()),
  }
}
