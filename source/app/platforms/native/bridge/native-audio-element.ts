/**
 * Spec 022 (research R9; contract specs/022-mobile-audiobooks/contracts/native-audio-element.md): the phone's media
 * element. It looks like the `HTMLAudioElement` subset the shared player store uses, but the audio is played by the
 * native player (Media3, in the React Native host) so listening goes on with the screen off. Requests go out as host
 * `audio.*` calls; the native player's state comes back as `audio` host events and is turned into the same DOM events,
 * in the same order, as a real `<audio>` element.
 *
 * Source: `readmate-audio:{bookId}` (built by `audioSource()`). Never a URL that loads bytes; no path crosses.
 */
import type { AudioElementLike, AudioSessionEndReason, AudioSessionInfo, NativeSleepOption } from '../../audioElement-types'
import type { AudioEventPayload, AudioOpenResult, AudioPlaybackState, AudioStateResult, LifecyclePayload } from '../host/protocol'
import type { HostClient } from './host-client'

export const NATIVE_AUDIO_SCHEME = 'readmate-audio:'

/** `readmate-audio:{bookId}` → bookId, or undefined. */
export function bookIdFromNativeSource(src: string): string | undefined {
  if (!src.startsWith(NATIVE_AUDIO_SCHEME)) return undefined
  const id = src.slice(NATIVE_AUDIO_SCHEME.length)
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : undefined
}

function abortError(): Error {
  // The store ignores exactly this (a pause() or a new src while play() is pending).
  return typeof DOMException === 'function'
    ? new DOMException('The play() request was interrupted', 'AbortError')
    : Object.assign(new Error('The play() request was interrupted'), { name: 'AbortError' })
}

const PLAYING_STATES: ReadonlySet<AudioPlaybackState> = new Set(['playing'])

export class NativeAudioElement extends EventTarget implements AudioElementLike {
  preload = 'metadata'
  onSleepFired: ((positionSeconds: number) => void) | null = null
  onSessionEnded: ((reason: AudioSessionEndReason) => void) | null = null

  private _src = ''
  private sessionId: string | null = null
  private opening: Promise<void> | null = null
  /** Bumped on every new source / close: answers of an older open are dropped. */
  private generation = 0
  private metadataLoaded = false
  private closedByUs = false
  private _position = 0
  private _duration = Number.NaN
  private _paused = true
  private _ended = false
  private _rate = 1
  private _defaultRate = 1
  private _volume = 1
  private _muted = false
  private buffering = false
  private failed = false
  /** True when `src` adopted a session the native player was already running (research R11). */
  private _attached = false
  private pendingPlays: { resolve: () => void; reject: (e: unknown) => void }[] = []
  private offAudio: (() => void) | null = null
  private offLifecycle: (() => void) | null = null

  constructor(private readonly client: HostClient) {
    super()
  }

  // ---- HTMLMediaElement subset ----

  get src(): string {
    return this._src
  }

  set src(value: string) {
    this.release(false)
    this._src = value
    const bookId = bookIdFromNativeSource(value)
    if (!bookId) {
      if (value) this.queueError()
      return
    }
    this.openSession(bookId)
  }

  get currentTime(): number {
    return this._position
  }

  set currentTime(value: number) {
    if (!Number.isFinite(value)) return
    const target = Math.max(0, Number.isFinite(this._duration) ? Math.min(value, this._duration) : value)
    this._position = target
    this._ended = false
    this.dispatch('seeking')
    const id = this.sessionId
    if (!id) return
    const gen = this.generation
    this.client.call('audio', 'seek', { sessionId: id, seconds: target }).then(
      () => {
        if (gen !== this.generation) return
        this.dispatch('timeupdate')
        this.dispatch('seeked')
      },
      () => {
        if (gen === this.generation) this.dispatch('seeked')
      },
    )
  }

  get duration(): number {
    return this._duration
  }

  get ended(): boolean {
    return this._ended
  }

  get paused(): boolean {
    return this._paused
  }

  /** Phone only: this element adopted a session that was already running (no restart). */
  get attachedToRunningSession(): boolean {
    return this._attached
  }

  get playbackRate(): number {
    return this._rate
  }

  set playbackRate(value: number) {
    if (!Number.isFinite(value) || value <= 0) return
    if (value === this._rate) return
    this._rate = value
    const id = this.sessionId
    if (id) void this.client.call('audio', 'setRate', { sessionId: id, rate: value }).catch(() => undefined)
    this.dispatchSoon('ratechange')
  }

  get defaultPlaybackRate(): number {
    return this._defaultRate
  }

  set defaultPlaybackRate(value: number) {
    if (Number.isFinite(value) && value > 0) this._defaultRate = value
  }

  get volume(): number {
    return this._volume
  }

  set volume(value: number) {
    if (!Number.isFinite(value)) return
    this._volume = Math.min(1, Math.max(0, value))
    this.sendVolume()
  }

  get muted(): boolean {
    return this._muted
  }

  set muted(value: boolean) {
    this._muted = !!value
    this.sendVolume()
  }

  play(): Promise<void> {
    if (this.failed) return Promise.reject(new Error('The audio cannot be played'))
    this._paused = false
    if (this._ended) {
      this._ended = false
      this._position = 0
    }
    const promise = new Promise<void>((resolve, reject) => this.pendingPlays.push({ resolve, reject }))
    const gen = this.generation
    const start = async () => {
      if (this.opening) await this.opening
      if (gen !== this.generation || !this.sessionId) throw abortError()
      if (this._paused) throw abortError() // paused again before the session was ready
      await this.client.call('audio', 'play', { sessionId: this.sessionId })
    }
    start().catch((error: unknown) => {
      if (gen !== this.generation) return
      this._paused = true
      this.settlePlays(error instanceof Error && error.name === 'AbortError' ? error : new Error('The audio cannot be played'))
    })
    return promise
  }

  pause(): void {
    if (this.pendingPlays.length > 0) this.settlePlays(abortError())
    if (this._paused) return
    this._paused = true
    const id = this.sessionId
    if (id) void this.client.call('audio', 'pause', { sessionId: id }).catch(() => undefined)
    this.dispatch('pause')
  }

  /** With no source, releases the media (closes the native session). With a source, nothing (it is already loaded). */
  load(): void {
    if (!this._src) this.release(true)
  }

  removeAttribute(name: string): void {
    if (name === 'src') this._src = ''
  }

  // ---- phone extensions ----

  setSleep(option: NativeSleepOption): void {
    const id = this.sessionId
    if (id) void this.client.call('audio', 'setSleep', { sessionId: id, sleep: option }).catch(() => undefined)
  }

  setSessionInfo(info: AudioSessionInfo): void {
    const id = this.sessionId
    if (id) void this.client.call('audio', 'setSessionInfo', { sessionId: id, info }).catch(() => undefined)
  }

  // ---- internals ----

  private dispatch(type: string): void {
    this.dispatchEvent(new Event(type))
  }

  private dispatchSoon(type: string): void {
    const gen = this.generation
    queueMicrotask(() => {
      if (gen === this.generation) this.dispatch(type)
    })
  }

  private queueError(): void {
    this.failed = true
    this.dispatchSoon('error')
  }

  private settlePlays(error?: unknown): void {
    const plays = this.pendingPlays
    this.pendingPlays = []
    for (const p of plays) {
      if (error === undefined) p.resolve()
      else p.reject(error)
    }
  }

  private sendVolume(): void {
    const id = this.sessionId
    if (id) void this.client.call('audio', 'setVolume', { sessionId: id, volume: this._volume, muted: this._muted }).catch(() => undefined)
  }

  private openSession(bookId: string): void {
    const gen = ++this.generation
    this.closedByUs = false
    this.offAudio = this.client.onEvent('audio', (payload) => this.onAudioEvent(payload as AudioEventPayload))
    this.offLifecycle = this.client.onEvent('lifecycle', (payload) => {
      if ((payload as LifecyclePayload | null)?.state === 'active') void this.resync()
    })
    this.opening = this.client
      .call<AudioOpenResult>(
        'audio',
        'open',
        {
          bookId,
          startSeconds: this._position,
          playbackRate: this._rate,
          volume: this._volume,
          muted: this._muted,
        },
        { timeoutMs: 0 },
      )
      .then(
        (result) => {
          if (gen !== this.generation) return
          this.sessionId = result.sessionId
          this._attached = result.attached
          this._position = result.positionSeconds
          this.applyState(result.state, result.durationSeconds, false)
        },
        () => {
          if (gen !== this.generation) return
          this.failed = true
          this.settlePlays(new Error('The audio cannot be played'))
          this.dispatch('error')
        },
      )
      .finally(() => {
        if (gen === this.generation) this.opening = null
      })
  }

  /** Applies a native state; `fromEvent` false = the open answer (duration may make the metadata known). */
  private applyState(state: AudioPlaybackState, durationSeconds: number | null, fromEvent: boolean, buffering = false): void {
    if (!this.metadataLoaded && durationSeconds !== null && Number.isFinite(durationSeconds) && state !== 'opening' && state !== 'error') {
      this.metadataLoaded = true
      this._duration = durationSeconds
      this.dispatch('loadedmetadata')
      this.dispatch('durationchange')
      this.dispatch('canplay')
    } else if (this.metadataLoaded && durationSeconds !== null && durationSeconds !== this._duration) {
      this._duration = durationSeconds
      this.dispatch('durationchange')
    }
    if (state === 'error') {
      this.failed = true
      this.settlePlays(new Error('The audio cannot be played'))
      this.dispatch('error')
      return
    }
    if (buffering !== this.buffering) {
      this.buffering = buffering
      this.dispatch(buffering ? 'waiting' : 'canplay')
    }
    const playing = PLAYING_STATES.has(state)
    if (playing) {
      this._ended = false
      if (this._paused || this.pendingPlays.length > 0 || !fromEvent) {
        this._paused = false
        this.settlePlays()
        this.dispatch('playing')
      }
      return
    }
    if (state === 'ended') {
      if (!this._ended) {
        this._ended = true
        if (Number.isFinite(this._duration)) this._position = this._duration
        this.dispatch('timeupdate')
        if (!this._paused) {
          this._paused = true
          this.dispatch('pause')
        }
        this.dispatch('ended')
      }
      return
    }
    // ready / paused: a pause the store did not ask for (focus loss, headphones, the notification, the sleep timer).
    if ((state === 'paused' || state === 'ready') && !this._paused && this.pendingPlays.length === 0) {
      this._paused = true
      this.dispatch('pause')
    }
  }

  private onAudioEvent(payload: AudioEventPayload): void {
    if (!payload || payload.sessionId !== this.sessionId) return // another (older) session: dropped
    switch (payload.type) {
      case 'state':
        this._position = payload.positionSeconds
        if (payload.playbackRate !== this._rate) {
          this._rate = payload.playbackRate
          this.dispatch('ratechange')
        }
        this.applyState(payload.state, payload.durationSeconds, true, payload.buffering)
        return
      case 'time':
        this._position = payload.positionSeconds
        this.dispatch('timeupdate')
        return
      case 'ended':
        this._position = payload.positionSeconds
        this.applyState('ended', null, true)
        return
      case 'error':
        this.applyState('error', null, true)
        return
      case 'sleepFired':
        this._position = payload.positionSeconds
        this.onSleepFired?.(payload.positionSeconds)
        return
      case 'sessionEnded': {
        const byUs = this.closedByUs
        this.detach()
        this.sessionId = null
        if (!byUs) {
          if (!this._paused) {
            this._paused = true
            this.dispatch('pause')
          }
          this.onSessionEnded?.(payload.reason)
        }
        return
      }
    }
  }

  /** Foreground again: the native player kept going while the WebView may have missed events. */
  private async resync(): Promise<void> {
    const id = this.sessionId
    if (!id) return
    const gen = this.generation
    let result: AudioStateResult
    try {
      result = await this.client.call<AudioStateResult>('audio', 'state')
    } catch {
      return
    }
    if (gen !== this.generation || this.sessionId !== id) return
    const s = result.session
    if (!s || s.sessionId !== id) {
      // The session ended while the WebView was away (dismissed from the notification, the process was restarted).
      this.onAudioEvent({ sessionId: id, type: 'sessionEnded', reason: 'closed' })
      return
    }
    this._position = s.positionSeconds
    this.dispatch('timeupdate')
    this.applyState(s.state, s.durationSeconds, true, s.buffering)
  }

  private detach(): void {
    this.offAudio?.()
    this.offAudio = null
    this.offLifecycle?.()
    this.offLifecycle = null
  }

  /** Drops the current source. `close` also ends the native session (the store's `removeAttribute('src')` + `load()`). */
  private release(close: boolean): void {
    const id = this.sessionId
    this.generation += 1
    this.settlePlays(abortError())
    if (close && id) {
      this.closedByUs = true
      void this.client.call('audio', 'close', { sessionId: id }).catch(() => undefined)
    }
    this.detach()
    this.sessionId = null
    this.opening = null
    this.metadataLoaded = false
    this._attached = false
    this.failed = false
    this.buffering = false
    this._paused = true
    this._ended = false
    this._duration = Number.NaN
  }
}
