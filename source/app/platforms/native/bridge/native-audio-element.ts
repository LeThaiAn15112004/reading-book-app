/**
 * The phone's audiobook media element (spec 022 research R9, contract
 * `specs/022-mobile-audiobooks/contracts/native-audio-element.md`): the subset of `HTMLMediaElement` the shared player
 * store uses, forwarded over the host channel (`audio.*` requests, host event `audio`) to the native Media3 player. It
 * mirrors the native session and dispatches the same DOM events in the same order as `<audio>`, so the store runs
 * unchanged. No URL, path or byte ever crosses: the source is the opaque token `readmate-audio:{bookId}`.
 */
import type {
  AudioElementEventName,
  AudioElementLike,
  NativeSessionEndReason,
  NativeSessionInfo,
  NativeSleepOption,
} from '../../audioElement-types'
import type { AudioNativeEvent, AudioOpenResult, AudioSessionSnapshot, AudioStateResult } from '../host/audio-service'
import type { HostClient } from './host-client'

const SOURCE_PREFIX = 'readmate-audio:'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Listening prefs defaults (core `DEFAULT_LISTENING_PREFS`), until `phoneMediaSession` sends the reader's lengths. */
const DEFAULT_SKIP_BACK = 15
const DEFAULT_SKIP_FORWARD = 30

let host: HostClient | null = null
/** What the notification shows (title, chapters, skip lengths, labels); shared, so it survives a new element. */
let sharedInfo: NativeSessionInfo = {}
const live = new Set<NativeAudioElement>()

/** Installed by `createMobileApi` (one host client per page load). */
export function setNativeAudioHost(client: HostClient | null): void {
  host = client
}

export function nativeAudioSource(bookId: string): string {
  return `${SOURCE_PREFIX}${bookId}`
}

function bookIdOf(src: string): string | null {
  if (!src.startsWith(SOURCE_PREFIX)) return null
  const id = src.slice(SOURCE_PREFIX.length)
  return UUID.test(id) ? id.toLowerCase() : null
}

/** Merge into the shared session info and send it to the open session (used by `phoneMediaSession`). */
export function setNativeSessionInfo(info: NativeSessionInfo): void {
  sharedInfo = { ...sharedInfo, ...info }
  for (const el of live) el.pushSessionInfo(info)
}

/**
 * The native player's state without an element (phone boot, the notification-permission hint): the book of the running
 * session (or `null`) and whether the app may show notifications. `null` when there is no host.
 */
export async function readNativeAudioState(): Promise<{ bookId: string | null; notificationsEnabled: boolean } | null> {
  if (!host) return null
  try {
    const result = await host.call<AudioStateResult>('audio', 'state', {})
    return { bookId: result.session?.bookId ?? null, notificationsEnabled: result.notificationsEnabled !== false }
  } catch {
    return null
  }
}

/** Test helper: forget the shared info (a new page load). */
export function resetNativeAudioForTests(): void {
  sharedInfo = {}
  live.clear()
}

function abortError(): Error {
  return typeof DOMException === 'function' ? new DOMException('The play() request was interrupted', 'AbortError') : Object.assign(new Error('AbortError'), { name: 'AbortError' })
}

export class NativeAudioElement extends EventTarget implements AudioElementLike {
  preload = ''
  defaultPlaybackRate = 1
  onSleepFired: ((positionSeconds: number) => void) | null = null
  onSessionEnded: ((reason: NativeSessionEndReason) => void) | null = null
  /** The native failure code of the last `error` (diagnostics only). */
  nativeErrorCode: string | null = null

  private _src = ''
  private bookId: string | null = null
  private sessionId: string | null = null
  private closed = false
  private opened = false
  private metadataLoaded = false
  private position = 0
  private positionAt = Date.now()
  private playing = false
  private buffering = false
  private _duration = Number.NaN
  private _ended = false
  private rate = 1
  private _volume = 1
  private _muted = false
  /** While `loadedmetadata` of an ATTACHED session is dispatched, the store's restore seek is ignored (no jump back). */
  private adopting = false
  private pendingPlays: { resolve: () => void; reject: (e: unknown) => void }[] = []
  private pendingSeek: number | null = null
  private unsubscribe: (() => void)[] = []

  // ---- HTMLMediaElement subset ----

  get src(): string {
    return this._src
  }
  set src(value: string) {
    this._src = value
    const bookId = bookIdOf(value)
    if (!bookId || this.opened || this.closed) return
    this.bookId = bookId
    this.opened = true
    void this.open(bookId)
  }

  get currentTime(): number {
    if (!this.playing) return this.position
    const advanced = this.position + ((Date.now() - this.positionAt) / 1000) * this.rate
    return Number.isFinite(this._duration) ? Math.min(advanced, this._duration) : advanced
  }
  set currentTime(value: number) {
    if (!Number.isFinite(value)) return
    if (this.adopting) return
    const target = Math.max(0, Number.isFinite(this._duration) ? Math.min(value, this._duration) : value)
    this.setPosition(target)
    this._ended = false
    if (!this.sessionId) {
      this.pendingSeek = target
      return
    }
    this.fire('seeking')
    const sessionId = this.sessionId
    this.send('seek', { sessionId, seconds: target }).then(
      () => {
        if (this.isCurrent(sessionId)) this.fire('seeked')
      },
      () => undefined,
    )
  }

  get duration(): number {
    return this._duration
  }
  get ended(): boolean {
    return this._ended
  }
  get paused(): boolean {
    return !this.playing
  }

  get playbackRate(): number {
    return this.rate
  }
  set playbackRate(value: number) {
    if (!Number.isFinite(value) || value <= 0) return
    // Keep the extrapolated position continuous across the rate change.
    if (this.playing) this.setPosition(this.currentTime)
    const changed = value !== this.rate
    this.rate = value
    if (this.sessionId) void this.send('setRate', { sessionId: this.sessionId, rate: value }).catch(() => undefined)
    if (changed) queueMicrotask(() => this.fire('ratechange'))
  }

  get volume(): number {
    return this._volume
  }
  set volume(value: number) {
    this._volume = Math.min(1, Math.max(0, value))
    this.sendVolume()
  }
  get muted(): boolean {
    return this._muted
  }
  set muted(value: boolean) {
    this._muted = value
    this.sendVolume()
  }

  play(): Promise<void> {
    if (this.closed || !this.bookId) return Promise.reject(Object.assign(new Error('No source'), { name: 'NotSupportedError' }))
    // As in a browser: an element whose source failed rejects play() at once.
    if (this.nativeErrorCode !== null) {
      return Promise.reject(Object.assign(new Error(`Audio failed: ${this.nativeErrorCode}`), { name: 'NotSupportedError', code: this.nativeErrorCode }))
    }
    if (this.playing) return Promise.resolve()
    const promise = new Promise<void>((resolve, reject) => this.pendingPlays.push({ resolve, reject }))
    const start = () => {
      if (!this.sessionId || this.closed) return
      const sessionId = this.sessionId
      this.send('play', { sessionId }).catch((error: unknown) => {
        if (this.isCurrent(sessionId)) this.settlePlays(error)
      })
    }
    if (this.sessionId) start()
    else this.whenOpen = start
    return promise
  }

  pause(): void {
    // A play() still waiting is interrupted, as in a browser.
    this.settlePlays(abortError())
    this.whenOpen = null
    if (!this.sessionId || this.closed) return
    if (this.playing) this.setPosition(this.currentTime)
    void this.send('pause', { sessionId: this.sessionId }).catch(() => undefined)
  }

  load(): void {
    if (this._src) return
    this.release(true)
  }

  removeAttribute(name: 'src'): void {
    if (name === 'src') this._src = ''
  }

  // ---- phone extensions ----

  setSleep(option: NativeSleepOption): void {
    if (!this.sessionId || this.closed) return
    void this.send('setSleep', { sessionId: this.sessionId, sleep: option }).catch(() => undefined)
  }

  setSessionInfo(info: NativeSessionInfo): void {
    setNativeSessionInfo(info)
  }

  /** Sends part of the session info to the open session (called by `setNativeSessionInfo`). */
  pushSessionInfo(info: NativeSessionInfo): void {
    if (!this.sessionId || this.closed) return
    void this.send('setSessionInfo', { sessionId: this.sessionId, ...info }).catch(() => undefined)
  }

  // ---- internals ----

  private whenOpen: (() => void) | null = null

  private client(): HostClient {
    if (!host) throw new Error('The audiobook player needs the phone host')
    return host
  }

  private send<T = unknown>(method: string, args: Record<string, unknown>): Promise<T> {
    return this.client().call<T>('audio', method, args)
  }

  private isCurrent(sessionId: string): boolean {
    return !this.closed && this.sessionId === sessionId
  }

  private fire(type: AudioElementEventName): void {
    this.dispatchEvent(new Event(type))
  }

  private setPosition(seconds: number): void {
    this.position = seconds
    this.positionAt = Date.now()
  }

  private settlePlays(error?: unknown): void {
    const pending = this.pendingPlays
    this.pendingPlays = []
    for (const p of pending) {
      if (error === undefined) p.resolve()
      else p.reject(error)
    }
  }

  private sendVolume(): void {
    if (!this.sessionId || this.closed) return
    void this.send('setVolume', { sessionId: this.sessionId, volume: this._volume, muted: this._muted }).catch(() => undefined)
  }

  private async open(bookId: string): Promise<void> {
    let client: HostClient
    try {
      client = this.client()
    } catch {
      this.failWith('NOT_AVAILABLE_ON_PLATFORM')
      return
    }
    live.add(this)
    this.unsubscribe.push(
      client.onEvent('audio', (payload) => this.onNative(payload as AudioNativeEvent)),
      client.onEvent('lifecycle', (payload) => {
        if ((payload as { state?: string } | null)?.state === 'active') void this.resync()
      }),
    )
    const info = sharedInfo
    let result: AudioOpenResult
    try {
      result = await this.send<AudioOpenResult>('open', {
        bookId,
        startSeconds: 0,
        playbackRate: this.rate,
        volume: this._volume,
        muted: this._muted,
        skipBackSeconds: info.skipBackSeconds ?? DEFAULT_SKIP_BACK,
        skipForwardSeconds: info.skipForwardSeconds ?? DEFAULT_SKIP_FORWARD,
        metadata: info.metadata ?? { title: '', hasCover: false },
        chapters: info.chapters ?? [],
      })
    } catch (error) {
      if (!this.closed) this.failWith((error as { code?: string } | null)?.code ?? 'OPEN_FAILED')
      return
    }
    if (this.closed) {
      // Released while opening: close the session we just got (unless it is one we only attached to).
      if (!result.attached) void client.call('audio', 'close', { sessionId: result.sessionId }).catch(() => undefined)
      return
    }
    this.sessionId = result.sessionId
    if (info.labels) this.pushSessionInfo({ labels: info.labels })
    const snap = result.snapshot
    if (result.attached) {
      // The native player already holds this book (a WebView reload, research R11): adopt it, nothing restarts.
      this.rate = snap.playbackRate
      this._volume = snap.volume
      this._muted = snap.muted
      this.adoptSnapshot(snap, true)
    } else if (snap.state !== 'opening') {
      this.adoptSnapshot(snap, false)
    }
    if (this.pendingSeek !== null && this.metadataLoaded) {
      const seek = this.pendingSeek
      this.pendingSeek = null
      this.currentTime = seek
    }
    const start = this.whenOpen
    this.whenOpen = null
    start?.()
  }

  /** First metadata of a session (or of an attached one): duration, then `loadedmetadata`, then its play state. */
  private adoptSnapshot(snap: AudioSessionSnapshot, attached: boolean): void {
    this.setPosition(snap.positionSeconds)
    this._ended = snap.state === 'ended'
    this.loadMetadata(snap.durationSeconds, attached)
    if (snap.state === 'playing') this.becomePlaying()
  }

  private loadMetadata(durationSeconds: number | null, attached: boolean): void {
    if (this.metadataLoaded) return
    this.metadataLoaded = true
    this._duration = durationSeconds ?? Number.NaN
    this.fire('durationchange')
    this.adopting = attached
    try {
      this.fire('loadedmetadata')
    } finally {
      this.adopting = false
    }
    this.fire('canplay')
  }

  private becomePlaying(): void {
    if (this.playing) return
    this.playing = true
    this._ended = false
    this.positionAt = Date.now()
    this.fire('playing')
    this.settlePlays()
  }

  private becomePaused(ended: boolean): void {
    const was = this.playing
    this.playing = false
    if (ended) this._ended = true
    if (was) this.fire('pause')
    if (ended) this.fire('ended')
  }

  private onNative(event: AudioNativeEvent): void {
    // Session-id drop rule: only events of this element's own session.
    if (!event || this.closed || !this.sessionId || event.sessionId !== this.sessionId) return
    switch (event.type) {
      case 'state': {
        if (event.state === 'opening') return
        if (!this.metadataLoaded) {
          this.setPosition(event.positionSeconds)
          this.loadMetadata(event.durationSeconds, false)
        } else if ((event.durationSeconds ?? Number.NaN) !== this._duration && !(event.durationSeconds === null && Number.isNaN(this._duration))) {
          this._duration = event.durationSeconds ?? Number.NaN
          this.fire('durationchange')
        }
        if (Math.abs(event.playbackRate - this.rate) > 1e-6) {
          this.rate = event.playbackRate
          this.fire('ratechange')
        }
        this.setPosition(event.positionSeconds)
        if (event.buffering !== this.buffering) {
          this.buffering = event.buffering
          this.fire(event.buffering ? 'waiting' : 'canplay')
        }
        if (event.state === 'playing') this.becomePlaying()
        else if (event.state === 'ended') {
          if (!this._ended) this.becomePaused(true)
        } else if (event.state === 'ready') this.becomePaused(false)
        return
      }
      case 'time':
        this.setPosition(event.positionSeconds)
        this.fire('timeupdate')
        return
      case 'ended':
        this.setPosition(event.positionSeconds)
        if (!this._ended) this.becomePaused(true)
        return
      case 'error':
        this.failWith(event.code)
        return
      case 'sleepFired':
        this.setPosition(event.positionSeconds)
        this.becomePaused(false)
        this.onSleepFired?.(event.positionSeconds)
        return
      case 'sessionEnded':
        this.endedNatively(event.reason)
        return
    }
  }

  private failWith(code: string): void {
    this.nativeErrorCode = code
    this.whenOpen = null
    this.playing = false
    this.settlePlays(Object.assign(new Error(`Audio failed: ${code}`), { name: 'NotSupportedError', code }))
    this.fire('error')
  }

  private endedNatively(reason: NativeSessionEndReason): void {
    const wasPlaying = this.playing
    this.release(false)
    if (wasPlaying) this.fire('pause')
    this.onSessionEnded?.(reason)
  }

  /** Foreground resync: events sent while the WebView was suspended may have been lost. */
  private async resync(): Promise<void> {
    const sessionId = this.sessionId
    if (!sessionId || this.closed) return
    let result: AudioStateResult
    try {
      result = await this.send<AudioStateResult>('state', {})
    } catch {
      return
    }
    if (!this.isCurrent(sessionId)) return
    const snap = result.session
    if (!snap || snap.sessionId !== sessionId) {
      this.endedNatively('closed')
      return
    }
    if (Math.abs(snap.playbackRate - this.rate) > 1e-6) {
      this.rate = snap.playbackRate
      this.fire('ratechange')
    }
    this.setPosition(snap.positionSeconds)
    this.fire('timeupdate')
    if (snap.state === 'playing') this.becomePlaying()
    else this.becomePaused(snap.state === 'ended' && !this._ended)
  }

  private release(closeNatively: boolean): void {
    if (this.closed) return
    this.closed = true
    live.delete(this)
    this.settlePlays(abortError())
    this.whenOpen = null
    for (const off of this.unsubscribe) off()
    this.unsubscribe = []
    const sessionId = this.sessionId
    this.playing = false
    if (closeNatively && sessionId && host) void host.call('audio', 'close', { sessionId }).catch(() => undefined)
  }
}
