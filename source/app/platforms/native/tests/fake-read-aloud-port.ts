/**
 * A scriptable stand-in for the native read-aloud queue (spec 020-6): the `ReadAloudPort` of `host/read-aloud-service.ts`.
 * It records the calls it gets, keeps one session and its queued characters (refusing more than 200 000, as the native
 * queue does), and lets a test send native events. Events are sent synchronously, like the module's event emitter.
 */
import type {
  ReadAloudBatch,
  ReadAloudNativeEvent,
  ReadAloudPort,
  ReadAloudSnapshot,
  ReadAloudStartArgs,
  ReadAloudVoiceStatus,
} from '../host/read-aloud-service'

function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

const MAX_QUEUED_CHARS = 200_000

export class FakeReadAloudPort implements ReadAloudPort {
  readonly calls: { method: string; args: unknown[] }[] = []
  available = true
  voices = new Map<string, ReadAloudVoiceStatus>([['en', 'available']])
  /** When set, every call throws an error with this code (e.g. `NOT_AVAILABLE_ON_PLATFORM`). */
  failWith: string | null = null
  session: (ReadAloudSnapshot & { queued: number }) | null = null
  private listeners = new Set<(event: ReadAloudNativeEvent) => void>()
  private counter = 0

  private record(method: string, ...args: unknown[]) {
    this.calls.push({ method, args })
    if (this.failWith) throw coded(this.failWith, `fake ${this.failWith}`)
  }

  private requireSession(sessionId: string) {
    if (!this.session || this.session.sessionId !== sessionId) throw coded('NO_SESSION', 'no such session')
    return this.session
  }

  private queue(batch: ReadAloudBatch, base: number): number {
    const added = batch.items.reduce((n, item) => n + item.text.length, 0)
    if (base + added > MAX_QUEUED_CHARS) throw coded('INVALID_ARGUMENT', 'more than 200 000 queued characters')
    return base + added
  }

  async engine() {
    this.record('engine')
    return { available: this.available }
  }

  async checkVoice(lang: string) {
    this.record('checkVoice', lang)
    return { status: this.voices.get(lang.split('-')[0]!.toLowerCase()) ?? ('notSupported' as const) }
  }

  async openVoiceSettings() {
    this.record('openVoiceSettings')
    return { opened: true }
  }

  async start(args: ReadAloudStartArgs) {
    this.record('start', args)
    if (!this.available) throw coded('ENGINE_UNAVAILABLE', 'no engine')
    if (this.session) this.send({ sessionId: this.session.sessionId, type: 'ended', reason: 'replaced' })
    const sessionId = `00000000-0000-4000-8000-${String(++this.counter).padStart(12, '0')}`
    const queued = this.queue(args, 0)
    this.session = {
      sessionId,
      bookId: args.bookId,
      status: 'starting',
      pauseReason: null,
      currentKey: args.items[0]?.key ?? null,
      rate: args.rate,
      queuedChars: queued,
      endOfBook: args.endOfBook,
      queued,
    }
    return { sessionId }
  }

  async append(sessionId: string, batch: ReadAloudBatch) {
    this.record('append', sessionId, batch)
    const s = this.requireSession(sessionId)
    s.queued = this.queue(batch, s.queued)
    s.queuedChars = s.queued
    s.endOfBook = batch.endOfBook
    return { queuedChars: s.queued }
  }

  async restart(sessionId: string, batch: ReadAloudBatch, play: boolean) {
    this.record('restart', sessionId, batch, play)
    const s = this.requireSession(sessionId)
    s.queued = this.queue(batch, 0)
    s.queuedChars = s.queued
    s.endOfBook = batch.endOfBook
    s.currentKey = batch.items[0]?.key ?? null
    return { queuedChars: s.queued }
  }

  async pause(sessionId: string) {
    this.record('pause', sessionId)
    this.requireSession(sessionId).status = 'paused'
  }

  async resume(sessionId: string) {
    this.record('resume', sessionId)
    this.requireSession(sessionId).status = 'playing'
  }

  async setRate(sessionId: string, rate: number) {
    this.record('setRate', sessionId, rate)
    this.requireSession(sessionId).rate = rate
  }

  async stop(sessionId: string) {
    this.record('stop', sessionId)
    this.requireSession(sessionId)
    this.session = null
    this.send({ sessionId, type: 'ended', reason: 'stopped' })
  }

  async state(): Promise<ReadAloudSnapshot | null> {
    this.record('state')
    if (!this.session) return null
    const { queued: _queued, ...snapshot } = this.session
    return snapshot
  }

  onEvent(listener: (event: ReadAloudNativeEvent) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** A native event, as the module would emit it. */
  send(event: ReadAloudNativeEvent) {
    for (const listener of this.listeners) listener(event)
  }
}
