/**
 * A scriptable stand-in for the native audiobook player (spec 022): the `AudioPlayerPort` of `host/audio-service.ts`,
 * with the session state machine of data-model "Listening session" and helpers to move time, end the file, fail or end the
 * session from the outside (notification swiped away). Events are sent synchronously, like the module's event emitter.
 */
import type {
  AudioCheckpointEntry,
  AudioNativeEvent,
  AudioOpenArgs,
  AudioOpenResult,
  AudioPlayerPort,
  AudioSessionEndReason,
  AudioSessionInfo,
  AudioSessionSnapshot,
  AudioSleepOption,
  AudioStateResult,
} from '../host/audio-service'

interface Session extends AudioSessionSnapshot {
  info: AudioSessionInfo
  sleep: AudioSleepOption
}

function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

export class FakeAudioPort implements AudioPlayerPort {
  /** Books whose file exists, with their duration; `null` = the file does not play. */
  readonly books = new Map<string, number | null>()
  readonly calls: string[] = []
  readonly checkpoints = new Map<string, AudioCheckpointEntry>()
  notificationsEnabled = true
  session: Session | null = null
  private listeners = new Set<(event: AudioNativeEvent) => void>()
  private counter = 0

  addBook(bookId: string, durationSeconds: number | null = 3600) {
    this.books.set(bookId, durationSeconds)
  }
  /**
   * Books not added by hand: the fake host points this at its file system, so an imported copy can be probed. Returns
   * the bytes of `books/{id}/file` or undefined.
   */
  fileOf: ((bookId: string) => Uint8Array | undefined) | null = null
  /** How long a file found through `fileOf` plays; `null` = it does not play. Scriptable. */
  durationOfFile: (bytes: Uint8Array) => number | null = () => 3600
  /** Called at the start of every probe (tests use it to cancel an import mid-way). */
  onProbe: ((bookId: string) => void) | null = null

  private durationOf(bookId: string): number | null | undefined {
    if (this.books.has(bookId)) return this.books.get(bookId)
    const bytes = this.fileOf?.(bookId)
    return bytes ? this.durationOfFile(bytes) : undefined
  }

  private send(event: AudioNativeEvent) {
    for (const l of this.listeners) l(event)
  }
  private sendState(s: Session) {
    this.send({ sessionId: s.sessionId, type: 'state', state: s.state, positionSeconds: s.positionSeconds, durationSeconds: s.durationSeconds, playbackRate: s.playbackRate, buffering: s.buffering })
  }
  private require(sessionId: string): Session {
    if (!this.session || this.session.sessionId !== sessionId) throw coded('NO_SESSION', 'No such session')
    return this.session
  }
  private snapshot(s: Session): AudioSessionSnapshot {
    const { info: _i, sleep: _s, ...snap } = s
    return { ...snap }
  }
  private checkpoint(s: Session) {
    this.checkpoints.set(s.bookId, {
      bookId: s.bookId,
      positionSeconds: s.positionSeconds,
      durationSeconds: s.durationSeconds,
      playbackRate: s.playbackRate,
      updatedAt: new Date(Date.now() + this.counter++).toISOString(),
    })
  }
  private endSession(reason: AudioSessionEndReason) {
    const s = this.session
    if (!s) return
    this.checkpoint(s)
    this.session = null
    this.send({ sessionId: s.sessionId, type: 'sessionEnded', reason })
  }

  async probe(bookId: string) {
    this.calls.push(`probe ${bookId}`)
    this.onProbe?.(bookId)
    const duration = this.durationOf(bookId)
    if (duration === undefined) throw coded('NOT_FOUND', 'No such book file')
    if (duration === null) throw coded('NOT_PLAYABLE', 'The file does not play')
    return { durationSeconds: duration }
  }

  async open(args: AudioOpenArgs): Promise<AudioOpenResult> {
    this.calls.push(`open ${args.bookId}`)
    const duration = this.durationOf(args.bookId)
    if (duration === undefined) throw coded('NOT_FOUND', 'No such book file')
    if (duration === null) throw coded('NOT_PLAYABLE', 'The file does not play')
    if (this.session && this.session.bookId === args.bookId) {
      return { sessionId: this.session.sessionId, durationSeconds: this.session.durationSeconds, attached: true, snapshot: this.snapshot(this.session) }
    }
    if (this.session) this.endSession('replaced')
    const s: Session = {
      sessionId: `00000000-0000-4000-9000-${String(++this.counter).padStart(12, '0')}`,
      bookId: args.bookId,
      state: 'ready',
      positionSeconds: Math.min(args.startSeconds, duration),
      durationSeconds: duration,
      playbackRate: args.playbackRate,
      volume: args.volume,
      muted: args.muted,
      buffering: false,
      info: { skipBackSeconds: args.skipBackSeconds, skipForwardSeconds: args.skipForwardSeconds, metadata: args.metadata, chapters: args.chapters },
      sleep: { kind: 'off' },
    }
    this.session = s
    return { sessionId: s.sessionId, durationSeconds: duration, attached: false, snapshot: this.snapshot(s) }
  }

  async play(sessionId: string) {
    this.calls.push('play')
    const s = this.require(sessionId)
    if (s.state === 'ended') s.positionSeconds = 0
    s.state = 'playing'
    this.sendState(s)
  }
  async pause(sessionId: string) {
    this.calls.push('pause')
    const s = this.require(sessionId)
    if (s.state === 'playing') {
      s.state = 'ready'
      this.checkpoint(s)
      this.sendState(s)
    }
  }
  async seek(sessionId: string, seconds: number) {
    this.calls.push(`seek ${seconds}`)
    const s = this.require(sessionId)
    s.positionSeconds = Math.min(seconds, s.durationSeconds ?? seconds)
    if (s.state === 'ended') s.state = 'ready'
    this.checkpoint(s)
    this.sendState(s)
  }
  async setRate(sessionId: string, rate: number) {
    this.calls.push(`rate ${rate}`)
    const s = this.require(sessionId)
    s.playbackRate = rate
    this.sendState(s)
  }
  async setVolume(sessionId: string, volume: number, muted: boolean) {
    this.calls.push(`volume ${volume} ${muted}`)
    const s = this.require(sessionId)
    s.volume = volume
    s.muted = muted
  }
  async setSessionInfo(sessionId: string, info: AudioSessionInfo) {
    this.calls.push('info')
    const s = this.require(sessionId)
    s.info = { ...s.info, ...info }
  }
  async setSleep(sessionId: string, option: AudioSleepOption) {
    this.calls.push(`sleep ${option.kind}`)
    this.require(sessionId).sleep = option
  }
  async close(sessionId: string) {
    this.calls.push('close')
    this.require(sessionId)
    this.endSession('closed')
  }
  async state(): Promise<AudioStateResult> {
    return { session: this.session ? this.snapshot(this.session) : null, notificationsEnabled: this.notificationsEnabled }
  }
  async takeCheckpoints() {
    return { entries: [...this.checkpoints.values()].map((e) => ({ ...e })) }
  }
  async ackCheckpoint(bookId: string, updatedAt: string) {
    this.calls.push(`ack ${bookId}`)
    if (this.checkpoints.get(bookId)?.updatedAt === updatedAt) this.checkpoints.delete(bookId)
  }
  async closeIfBook(bookId: string) {
    this.calls.push(`closeIfBook ${bookId}`)
    if (this.session?.bookId === bookId) this.endSession('removed')
    this.checkpoints.delete(bookId)
  }
  onEvent(listener: (event: AudioNativeEvent) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  // ---- scripting ----
  /** Playback moved on (a `time` event, as the module sends ~4 / s in the foreground). */
  advance(seconds: number) {
    const s = this.session
    if (!s) return
    s.positionSeconds = Math.min(s.positionSeconds + seconds * s.playbackRate, s.durationSeconds ?? Infinity)
    this.send({ sessionId: s.sessionId, type: 'time', positionSeconds: s.positionSeconds })
  }
  /** End of the file. */
  finish() {
    const s = this.session
    if (!s) return
    s.positionSeconds = s.durationSeconds ?? s.positionSeconds
    s.state = 'ended'
    this.checkpoint(s)
    this.sendState(s)
    this.send({ sessionId: s.sessionId, type: 'ended', positionSeconds: s.positionSeconds })
  }
  /** The native sleep timer fired. */
  fireSleep() {
    const s = this.session
    if (!s) return
    s.state = 'ready'
    s.sleep = { kind: 'off' }
    this.checkpoint(s)
    this.sendState(s)
    this.send({ sessionId: s.sessionId, type: 'sleepFired', positionSeconds: s.positionSeconds })
  }
  /** A playback failure. */
  fail(code = 'DECODER_FAILED') {
    const s = this.session
    if (!s) return
    s.state = 'error'
    this.send({ sessionId: s.sessionId, type: 'error', code })
  }
  /** The paused notification was swiped away. */
  dismiss() {
    this.endSession('dismissed')
  }
  /** An event of a session that is not the current one (a late event). */
  sendStale(event: AudioNativeEvent) {
    this.send(event)
  }
  /** Change state while the WebView is "suspended": no event is sent. */
  silently(change: (s: Session) => void) {
    if (this.session) change(this.session)
  }
}
