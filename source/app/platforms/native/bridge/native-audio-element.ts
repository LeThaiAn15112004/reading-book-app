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
  NativeTrackNav,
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

/**
 * Spec 026: the chapter file of one chapter of a multi-chapter audiobook (`book_audio_chapters.file_name`), or null when
 * the book has no such chapter. Installed by `createMobileApi`; the file name never leaves the bridge / host.
 */
export type NativeTrackFileResolver = (bookId: string, trackId: string) => Promise<string | null>
let trackFileOf: NativeTrackFileResolver | null = null

/** Installed by `createMobileApi` (one host client per page load). */
export function setNativeAudioHost(client: HostClient | null, resolveTrackFile: NativeTrackFileResolver | null = null): void {
  host = client
  trackFileOf = resolveTrackFile
}

export function nativeAudioSource(bookId: string, trackId?: string): string {
  if (trackId === undefined) return `${SOURCE_PREFIX}${bookId}`
  if (!UUID.test(trackId)) throw new Error('Not a chapter id')
  return `${SOURCE_PREFIX}${bookId}/${trackId}`
}

/** `{ bookId }` or `{ bookId, trackId }` (spec 026), or null for anything else. */
function sourceOf(src: string): { bookId: string; trackId?: string } | null {
  if (!src.startsWith(SOURCE_PREFIX)) return null
  const [bookId, trackId, ...rest] = src.slice(SOURCE_PREFIX.length).split('/')
  if (rest.length || !bookId || !UUID.test(bookId)) return null
  if (trackId === undefined) return { bookId: bookId.toLowerCase() }
  return UUID.test(trackId) ? { bookId: bookId.toLowerCase(), trackId: trackId.toLowerCase() } : null
}

/**
 * Spec 026: a retired element's native `close` waits this long. When the next element opens ANOTHER CHAPTER of the same book
 * meanwhile, the close is dropped: the native player swaps the file on the same session (no teardown). Any other case
 * (leaving the book, another book) closes as before, just later.
 */
export const DEFERRED_CLOSE_MS = 400
let pendingClose: { sessionId: string; bookId: string; timer: ReturnType<typeof setTimeout> } | null = null

function flushPendingClose(): void {
  const pending = pendingClose
  if (!pending) return
  pendingClose = null
  clearTimeout(pending.timer)
  if (host) void host.call('audio', 'close', { sessionId: pending.sessionId }).catch(() => undefined)
}

/** Merge into the shared session info and send it to the open session (used by `phoneMediaSession`). */
export function setNativeSessionInfo(info: NativeSessionInfo): void {
  sharedInfo = { ...sharedInfo, ...info }
  for (const el of live) el.pushSessionInfo(info)
}

/** Test helper: forget the shared info (a new page load). */
export function resetNativeAudioForTests(): void {
  sharedInfo = {}
  live.clear()
  if (pendingClose) clearTimeout(pendingClose.timer)
  pendingClose = null
}

function abortError(): Error {
  return typeof DOMException === 'function' ? new DOMException('The play() request was interrupted', 'AbortError') : Object.assign(new Error('AbortError'), { name: 'AbortError' })
}

export class NativeAudioElement extends EventTarget implements AudioElementLike {
  preload = ''
  defaultPlaybackRate = 1
  onSleepFired: ((positionSeconds: number) => void) | null = null
  onSessionEnded: ((reason: NativeSessionEndReason) => void) | null = null
  onTrackCommand: ((command: 'next' | 'previous') => void) | null = null
  /** The native failure code of the last `error` (diagnostics only). */
  nativeErrorCode: string | null = null

  private _src = ''
  private bookId: string | null = null
  /** Spec 026: opened by `readmate-audio:{bookId}/{trackId}` (one chapter of a multi-chapter audiobook). */
  private isTrackSource = false
  /** Spec 026: this element's chapter neighbours; per element, never shared with another book's session. */
  private trackNav: NativeTrackNav | null = null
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
    const source = sourceOf(value)
    if (!source || this.opened || this.closed) return
    this.bookId = source.bookId
    this.isTrackSource = source.trackId !== undefined
    this.opened = true
    void this.open(source.bookId, source.trackId)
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

  setTrackNav(nav: NativeTrackNav): void {
    this.trackNav = { hasPrevious: nav.hasPrevious, hasNext: nav.hasNext }
    if (!this.sessionId || this.closed) return
    void this.send('setSessionInfo', { sessionId: this.sessionId, trackNav: this.trackNav }).catch(() => undefined)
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

  private async open(bookId: string, trackId?: string): Promise<void> {
    let client: HostClient
    try {
      client = this.client()
    } catch {
      this.failWith('NOT_AVAILABLE_ON_PLATFORM')
      return
    }
    // Spec 026: the next chapter of the same book takes over the native session (it swaps the file) — the retired
    // element's deferred close is dropped. Anything else closes the previous session first, as before.
    if (pendingClose) {
      if (trackId !== undefined && pendingClose.bookId === bookId) {
        clearTimeout(pendingClose.timer)
        pendingClose = null
      } else {
        flushPendingClose()
      }
    }
    // Spec 026: one chapter of a multi-chapter audiobook is opened by its file name, looked up here (never sent by the UI).
    let trackFile: string | undefined
    if (trackId !== undefined) {
      const resolved = trackFileOf ? await trackFileOf(bookId, trackId).catch(() => null) : null
      if (this.closed) return
      if (!resolved) {
        this.failWith('NOT_FOUND')
        return
      }
      trackFile = resolved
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
        ...(trackFile !== undefined ? { trackFile } : {}),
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
    if (this.trackNav) void this.send('setSessionInfo', { sessionId: this.sessionId, trackNav: this.trackNav }).catch(() => undefined)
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
        // Spec 027: the first metadata fires `loadedmetadata`, whose listener (the store's restore) may seek. The
        // position of THIS event is older than that seek and must not overwrite it (iOS answers `open` with
        // "opening" and sends `ready` later; the seek's own `state` arrives after its `seeked`).
        const firstMetadata = !this.metadataLoaded
        if (firstMetadata) {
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
        if (!firstMetadata) this.setPosition(event.positionSeconds)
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
      case 'trackCommand':
        this.onTrackCommand?.(event.command)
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
    if (!closeNatively || !sessionId || !host) return
    // Spec 026: a chapter of a multi-chapter audiobook closes a little later (see DEFERRED_CLOSE_MS); everything else now.
    if (this.isTrackSource) {
      flushPendingClose()
      const bookId = this.bookId as string
      pendingClose = { sessionId, bookId, timer: setTimeout(flushPendingClose, DEFERRED_CLOSE_MS) }
      return
    }
    void host.call('audio', 'close', { sessionId }).catch(() => undefined)
  }
}
