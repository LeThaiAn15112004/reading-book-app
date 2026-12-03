/**
 * A scriptable stand-in for the native audio player module (spec 022): implements `AudioPlayerPort` in memory, with the
 * same session rules as the Kotlin module (one session at a time, attach on the same book, stale ids refused) and helpers
 * to make the "system" act (focus loss, headphones, the notification's button, the sleep timer, the end of the file).
 */
import type { AudioPlayerPort } from '../host/audio-service'
import {
  HostServiceError,
  type AudioCheckpointEntry,
  type AudioEventPayload,
  type AudioOpenArgs,
  type AudioPlaybackState,
  type AudioSessionEndReason,
  type AudioSessionInfo,
  type AudioSleep,
} from '../host/protocol'

export interface FakeSession {
  sessionId: string
  bookId: string
  state: AudioPlaybackState
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  volume: number
  muted: boolean
  buffering: boolean
  sleep: AudioSleep
  info: AudioSessionInfo
}

export class FakeAudioPlayer implements AudioPlayerPort {
  /** Book id → duration of a playable file; a book missing here is `NOT_FOUND`, `null` is `NOT_PLAYABLE`. */
  readonly files = new Map<string, number | null>()
  session: FakeSession | null = null
  readonly calls: string[] = []
  readonly checkpoints = new Map<string, AudioCheckpointEntry>()
  notificationsEnabled = true
  /** When false, `open` resolves before the file is prepared (duration unknown, state `opening`). */
  prepareOnOpen = true
  private readonly listeners = new Set<(payload: AudioEventPayload) => void>()
  private counter = 0
  private clock = Date.parse('2026-12-03T20:00:00.000Z')

  addFile(bookId: string, durationSeconds: number | null = 3600): this {
    this.files.set(bookId.toLowerCase(), durationSeconds)
    return this
  }

  onEvent(listener: (payload: AudioEventPayload) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(payload: AudioEventPayload): void {
    for (const listener of this.listeners) listener(payload)
  }

  private newSessionId(): string {
    this.counter += 1
    return `aaaaaaaa-0000-4000-8000-${String(this.counter).padStart(12, '0')}`
  }

  private current(sessionId: string): FakeSession {
    if (!this.session || this.session.sessionId !== sessionId) throw Object.assign(new Error('stale session'), { code: 'NO_SESSION' })
    return this.session
  }

  private stamp(): string {
    this.clock += 1000
    return new Date(this.clock).toISOString()
  }

  /** The checkpoint the native side writes (research R3). */
  writeCheckpoint(s: FakeSession = this.session as FakeSession): void {
    if (!s) return
    this.checkpoints.set(s.bookId, {
      bookId: s.bookId,
      positionSeconds: s.positionSeconds,
      durationSeconds: s.durationSeconds,
      playbackRate: s.playbackRate,
      updatedAt: this.stamp(),
    })
  }

  stateEvent(s: FakeSession = this.session as FakeSession): void {
    this.emit({
      sessionId: s.sessionId,
      type: 'state',
      state: s.state,
      positionSeconds: s.positionSeconds,
      durationSeconds: s.durationSeconds,
      playbackRate: s.playbackRate,
      buffering: s.buffering,
    })
  }

  private end(reason: AudioSessionEndReason): void {
    const s = this.session
    if (!s) return
    this.writeCheckpoint(s)
    this.session = null
    this.emit({ sessionId: s.sessionId, type: 'sessionEnded', reason })
  }

  // ---- AudioPlayerPort ----

  async probe(bookId: string) {
    this.calls.push(`probe ${bookId}`)
    if (!this.files.has(bookId)) throw Object.assign(new Error('no file'), { code: 'NOT_FOUND' })
    const d = this.files.get(bookId)
    if (d === null || d === undefined) throw Object.assign(new Error('cannot play'), { code: 'NOT_PLAYABLE' })
    return { durationSeconds: d }
  }

  async open(args: AudioOpenArgs) {
    this.calls.push(`open ${args.bookId}`)
    if (this.session && this.session.bookId === args.bookId) {
      const s = this.session
      return { sessionId: s.sessionId, attached: true, state: s.state, positionSeconds: s.positionSeconds, durationSeconds: s.durationSeconds }
    }
    if (!this.files.has(args.bookId)) throw Object.assign(new Error('no file'), { code: 'NOT_FOUND' })
    const d = this.files.get(args.bookId) ?? null
    if (d === null) throw Object.assign(new Error('cannot play'), { code: 'NOT_PLAYABLE' })
    this.end('replaced')
    const ready = this.prepareOnOpen
    this.session = {
      sessionId: this.newSessionId(),
      bookId: args.bookId,
      state: ready ? 'ready' : 'opening',
      positionSeconds: Math.min(args.startSeconds, d),
      durationSeconds: ready ? d : null,
      playbackRate: args.playbackRate,
      volume: args.volume,
      muted: args.muted,
      buffering: false,
      sleep: { kind: 'off' },
      info: {},
    }
    const s = this.session
    return { sessionId: s.sessionId, attached: false, state: s.state, positionSeconds: s.positionSeconds, durationSeconds: s.durationSeconds }
  }

  /** Finishes a deferred prepare (`prepareOnOpen = false`). */
  finishPrepare(): void {
    const s = this.session as FakeSession
    s.durationSeconds = this.files.get(s.bookId) ?? null
    s.state = 'ready'
    this.stateEvent(s)
  }

  async play(sessionId: string) {
    this.calls.push('play')
    const s = this.current(sessionId)
    if (s.state === 'ended') s.positionSeconds = 0
    s.state = 'playing'
    this.stateEvent(s)
  }

  async pause(sessionId: string) {
    this.calls.push('pause')
    const s = this.current(sessionId)
    if (s.state !== 'playing') return
    s.state = 'paused'
    this.writeCheckpoint(s)
    this.stateEvent(s)
  }

  async seek(sessionId: string, seconds: number) {
    this.calls.push(`seek ${seconds}`)
    const s = this.current(sessionId)
    s.positionSeconds = Math.max(0, Math.min(seconds, s.durationSeconds ?? seconds))
    if (s.state === 'ended') s.state = 'paused'
    this.writeCheckpoint(s)
  }

  async setRate(sessionId: string, rate: number) {
    this.calls.push(`rate ${rate}`)
    const s = this.current(sessionId)
    s.playbackRate = rate
    this.writeCheckpoint(s)
    this.stateEvent(s)
  }

  async setVolume(sessionId: string, volume: number, muted: boolean) {
    this.calls.push(`volume ${volume} ${muted}`)
    const s = this.current(sessionId)
    s.volume = volume
    s.muted = muted
  }

  async setSessionInfo(sessionId: string, info: AudioSessionInfo) {
    this.calls.push('info')
    const s = this.current(sessionId)
    s.info = { ...s.info, ...info }
  }

  async setSleep(sessionId: string, sleep: AudioSleep) {
    this.calls.push(`sleep ${sleep.kind}`)
    this.current(sessionId).sleep = sleep
  }

  async close(sessionId: string) {
    this.calls.push('close')
    this.current(sessionId)
    this.end('closed')
  }

  async closeIfBook(bookId: string, reason: AudioSessionEndReason) {
    this.calls.push(`closeIfBook ${bookId}`)
    if (this.session?.bookId === bookId) this.end(reason)
    this.checkpoints.delete(bookId)
  }

  async state() {
    const s = this.session
    return {
      session: s
        ? {
            sessionId: s.sessionId,
            bookId: s.bookId,
            state: s.state,
            positionSeconds: s.positionSeconds,
            durationSeconds: s.durationSeconds,
            playbackRate: s.playbackRate,
            volume: s.volume,
            muted: s.muted,
            buffering: s.buffering,
            sleep: s.sleep,
          }
        : null,
      notificationsEnabled: this.notificationsEnabled,
    }
  }

  async takeCheckpoints() {
    return { entries: [...this.checkpoints.values()].map((e) => ({ ...e })) }
  }

  async ackCheckpoint(bookId: string, updatedAt: string) {
    this.calls.push(`ack ${bookId}`)
    if (this.checkpoints.get(bookId)?.updatedAt === updatedAt) this.checkpoints.delete(bookId)
  }

  // ---- the "system" acting on the running session ----

  /** Playback moves on (as ExoPlayer would), with `time` events. */
  advance(seconds: number): void {
    const s = this.session as FakeSession
    s.positionSeconds = Math.min(s.positionSeconds + seconds, s.durationSeconds ?? Infinity)
    this.emit({ sessionId: s.sessionId, type: 'time', positionSeconds: s.positionSeconds })
  }

  /** A pause the app did not ask for (focus loss, headphones unplugged, the notification's button). */
  systemPause(): void {
    const s = this.session as FakeSession
    s.state = 'paused'
    this.writeCheckpoint(s)
    this.stateEvent(s)
  }

  systemPlay(): void {
    const s = this.session as FakeSession
    s.state = 'playing'
    this.stateEvent(s)
  }

  reachEnd(): void {
    const s = this.session as FakeSession
    s.positionSeconds = s.durationSeconds ?? s.positionSeconds
    s.state = 'ended'
    this.writeCheckpoint(s)
    this.stateEvent(s)
    this.emit({ sessionId: s.sessionId, type: 'ended', positionSeconds: s.positionSeconds })
  }

  fireSleep(): void {
    const s = this.session as FakeSession
    s.state = 'paused'
    s.sleep = { kind: 'off' }
    this.writeCheckpoint(s)
    this.stateEvent(s)
    this.emit({ sessionId: s.sessionId, type: 'sleepFired', positionSeconds: s.positionSeconds })
  }

  /** The paused notification swiped away. */
  dismiss(): void {
    this.end('dismissed')
  }

  failPlayback(code = 'DECODER_FAILED'): void {
    const s = this.session as FakeSession
    s.state = 'error'
    this.emit({ sessionId: s.sessionId, type: 'error', code })
  }
}

/** For tests that need an error with a host code. */
export function hostError(code: 'NOT_FOUND'): HostServiceError {
  return new HostServiceError(code, code)
}
