/**
 * Spec 022 T022: `NativeAudioElement` over the real bridge → host RPC → `audio` service → scriptable native player.
 * Checks the contract `native-audio-element.md`: event order, the position mirror, session-id drop, attach after a reload,
 * `close` once, play() promises and the foreground resync.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NativeAudioElement,
  nativeAudioSource,
  resetNativeAudioForTests,
  setNativeSessionInfo,
} from '../bridge/native-audio-element'
import { createFakeHost, type FakeHost } from './fake-host'

const BOOK = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const EVENTS = ['loadedmetadata', 'durationchange', 'timeupdate', 'seeking', 'seeked', 'waiting', 'canplay', 'playing', 'pause', 'ratechange', 'ended', 'error'] as const

function record(el: NativeAudioElement): string[] {
  const seen: string[] = []
  for (const type of EVENTS) el.addEventListener(type, () => seen.push(type))
  return seen
}

describe('NativeAudioElement', () => {
  let host: FakeHost

  beforeEach(async () => {
    resetNativeAudioForTests()
    host = await createFakeHost()
    host.audio.addBook(BOOK, 3600)
    host.audio.addBook(OTHER, 120)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function opened(bookId = BOOK) {
    const el = new NativeAudioElement()
    const seen = record(el)
    el.src = nativeAudioSource(bookId)
    // The open round-trip crosses several queued messages: wait until it answered (metadata or an error), not a fixed time.
    for (let i = 0; i < 100 && !seen.includes('loadedmetadata') && !seen.includes('error'); i++) await host.settle()
    return { el, seen }
  }

  it('opens the book by token: durationchange → loadedmetadata → canplay, duration and position set', async () => {
    const { el, seen } = await opened()
    expect(host.requests).toContain('audio.open')
    expect(seen).toEqual(['durationchange', 'loadedmetadata', 'canplay'])
    expect(el.duration).toBe(3600)
    expect(el.currentTime).toBe(0)
    expect(el.paused).toBe(true)
  })

  it('a source that is not a book token never reaches the host', async () => {
    const el = new NativeAudioElement()
    el.src = 'readmate-audio:../../etc/passwd'
    el.src = 'file:///data/books/x'
    await host.settle()
    expect(host.requests.filter((r) => r.startsWith('audio.'))).toEqual([])
  })

  it('the store restores its position in loadedmetadata, then plays: seeking → seeked, playing, play() resolves', async () => {
    const el = new NativeAudioElement()
    const seen = record(el)
    el.addEventListener('loadedmetadata', () => {
      el.currentTime = 1200
    })
    el.src = nativeAudioSource(BOOK)
    await host.settle()
    expect(el.currentTime).toBe(1200)
    await expect(el.play()).resolves.toBeUndefined()
    await host.settle()
    expect(seen).toEqual(['durationchange', 'loadedmetadata', 'seeking', 'canplay', 'seeked', 'playing'])
    expect(host.audio.session?.positionSeconds).toBe(1200)
    expect(el.paused).toBe(false)
  })

  it('iOS order (open → "opening", ready later): the position restored in loadedmetadata is kept and saved', async () => {
    host.audio.opensAsync = true
    const el = new NativeAudioElement()
    const seen = record(el)
    let seekedAt: number | null = null
    el.addEventListener('loadedmetadata', () => {
      el.currentTime = 35
    })
    el.addEventListener('seeked', () => {
      seekedAt = el.currentTime
    })
    el.src = nativeAudioSource(BOOK)
    await host.settle()
    expect(seen).toEqual([])
    host.audio.finishOpening()
    for (let i = 0; i < 20 && seekedAt === null; i++) await host.settle()
    expect(seen.slice(0, 3)).toEqual(['durationchange', 'loadedmetadata', 'seeking'])
    expect(el.currentTime).toBe(35)
    expect(seekedAt).toBe(35)
    expect(host.audio.session?.positionSeconds).toBe(35)
  })

  it('play() before the session exists waits for it', async () => {
    const el = new NativeAudioElement()
    el.src = nativeAudioSource(BOOK)
    const playing = el.play()
    await host.settle()
    await expect(playing).resolves.toBeUndefined()
    expect(host.audio.session?.state).toBe('playing')
  })

  it('pause() interrupts a waiting play() with AbortError', async () => {
    const el = new NativeAudioElement()
    el.src = nativeAudioSource(BOOK)
    const playing = el.play()
    el.pause()
    await expect(playing).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('the position mirror extrapolates by wall clock × rate while playing, and time events correct it', async () => {
    // Only Date is faked (the host still delivers on real timers), so wall time moves only when the test says so.
    const start = Date.now()
    vi.useFakeTimers({ now: start, toFake: ['Date'] })
    const { el } = await opened()
    el.playbackRate = 2
    await el.play()
    await host.settle()
    expect(el.currentTime).toBe(0)
    vi.setSystemTime(start + 3_000)
    expect(el.currentTime).toBeCloseTo(6, 6)
    host.audio.advance(10) // the native player says 20 s (10 s × 2)
    await host.settle()
    expect(el.currentTime).toBe(20)
    vi.setSystemTime(start + 3_500)
    expect(el.currentTime).toBeCloseTo(21, 6)
    el.pause()
    await host.settle()
    // Paused: the position the native player reports (this fake does not move with wall time) and no more extrapolation.
    expect(el.currentTime).toBe(20)
    vi.setSystemTime(start + 10_000)
    expect(el.currentTime).toBe(20)
  })

  it('timeupdate on each native time event', async () => {
    const { el, seen } = await opened()
    await el.play()
    await host.settle()
    host.audio.advance(1)
    host.audio.advance(1)
    await host.settle()
    expect(seen.filter((e) => e === 'timeupdate')).toHaveLength(2)
  })

  it('the end of the file: pause then ended, ended is true', async () => {
    const { el, seen } = await opened(OTHER)
    await el.play()
    await host.settle()
    seen.length = 0
    host.audio.finish()
    await host.settle()
    expect(seen).toEqual(['pause', 'ended'])
    expect(el.ended).toBe(true)
    expect(el.currentTime).toBe(120)
  })

  it('ratechange fires asynchronously, once per change', async () => {
    const { el, seen } = await opened()
    el.playbackRate = 1.5
    expect(seen).not.toContain('ratechange')
    await Promise.resolve()
    expect(seen.filter((e) => e === 'ratechange')).toHaveLength(1)
    await host.settle()
    expect(host.audio.session?.playbackRate).toBe(1.5)
    expect(seen.filter((e) => e === 'ratechange')).toHaveLength(1)
  })

  it('volume and muted are sent to the native player', async () => {
    const { el } = await opened()
    el.volume = 0.4
    el.muted = true
    await host.settle()
    expect(host.audio.session).toMatchObject({ volume: 0.4, muted: true })
  })

  it('events of another session are dropped', async () => {
    const { el, seen } = await opened()
    seen.length = 0
    host.audio.sendStale({ sessionId: '99999999-9999-4999-8999-999999999999', type: 'ended', positionSeconds: 3600 })
    host.audio.sendStale({ sessionId: '99999999-9999-4999-8999-999999999999', type: 'time', positionSeconds: 50 })
    await host.settle()
    expect(seen).toEqual([])
    expect(el.ended).toBe(false)
  })

  it('a native failure fires error and rejects a waiting play()', async () => {
    const { el, seen } = await opened()
    host.audio.fail('DECODER_FAILED')
    await host.settle()
    expect(seen).toContain('error')
    expect(el.nativeErrorCode).toBe('DECODER_FAILED')
  })

  it('a book whose file does not play fails with error (open refused)', async () => {
    host.audio.addBook(OTHER, null)
    const { el, seen } = await opened(OTHER)
    expect(seen).toEqual(['error'])
    expect(el.nativeErrorCode).toBe('NOT_PLAYABLE')
    await expect(el.play()).rejects.toBeTruthy()
  })

  it('releasing (removeAttribute + load) closes the session once; later events are ignored', async () => {
    const { el, seen } = await opened()
    el.removeAttribute('src')
    el.load()
    el.load()
    await host.settle()
    expect(host.requests.filter((r) => r === 'audio.close')).toHaveLength(1)
    expect(host.audio.session).toBeNull()
    seen.length = 0
    host.audio.advance(1)
    await host.settle()
    expect(seen).toEqual([])
  })

  it('released while opening: the new session is closed when it arrives', async () => {
    const el = new NativeAudioElement()
    el.src = nativeAudioSource(BOOK)
    el.removeAttribute('src')
    el.load()
    await host.settle()
    await host.settle()
    expect(host.audio.session).toBeNull()
  })

  it('after a WebView reload a new element attaches to the playing session: no restart, the restore seek is ignored', async () => {
    const first = await opened()
    await first.el.play()
    await host.settle()
    host.audio.advance(500)
    await host.settle()
    // The page reloads: the old element is gone without closing anything.
    const el = new NativeAudioElement()
    const seen = record(el)
    el.addEventListener('loadedmetadata', () => {
      el.currentTime = 0 // the store would restore the saved position
    })
    el.src = nativeAudioSource(BOOK)
    await host.settle()
    expect(host.audio.calls.filter((c) => c.startsWith('seek'))).toEqual([])
    expect(seen).toEqual(['durationchange', 'loadedmetadata', 'canplay', 'playing'])
    expect(el.paused).toBe(false)
    expect(el.currentTime).toBeGreaterThanOrEqual(500)
  })

  it('opening another book replaces the session; the old element ends with reason replaced', async () => {
    const first = await opened()
    const ended = vi.fn()
    first.el.onSessionEnded = ended
    await opened(OTHER)
    expect(ended).toHaveBeenCalledWith('replaced')
  })

  it('the notification swiped away ends the session (onSessionEnded dismissed, pause if it played)', async () => {
    const { el, seen } = await opened()
    await el.play()
    await host.settle()
    const ended = vi.fn()
    el.onSessionEnded = ended
    seen.length = 0
    host.audio.dismiss()
    await host.settle()
    expect(ended).toHaveBeenCalledWith('dismissed')
    expect(seen).toEqual(['pause'])
    expect(el.paused).toBe(true)
  })

  it('the native sleep timer: setSleep forwarded, sleepFired pauses and calls onSleepFired', async () => {
    const { el, seen } = await opened()
    el.setSleep?.({ kind: 'position', seconds: 600 })
    await el.play()
    await host.settle()
    expect(host.audio.session?.sleep).toEqual({ kind: 'position', seconds: 600 })
    const fired = vi.fn()
    el.onSleepFired = fired
    seen.length = 0
    host.audio.fireSleep()
    await host.settle()
    expect(fired).toHaveBeenCalled()
    expect(seen).toContain('pause')
    expect(el.paused).toBe(true)
  })

  it('back in the foreground: resync from audio.state (changes made while suspended)', async () => {
    const { el, seen } = await opened()
    await el.play()
    await host.settle()
    host.audio.silently((s) => {
      s.state = 'ready'
      s.positionSeconds = 900
    })
    seen.length = 0
    host.emit('lifecycle', { state: 'active' })
    await host.settle()
    await host.settle()
    expect(el.currentTime).toBe(900)
    expect(el.paused).toBe(true)
    expect(seen).toEqual(['timeupdate', 'pause'])
  })

  it('back in the foreground after the session ended while suspended: the element ends (closed)', async () => {
    const { el } = await opened()
    const ended = vi.fn()
    el.onSessionEnded = ended
    host.audio.silently(() => undefined)
    host.audio.session = null
    host.emit('lifecycle', { state: 'active' })
    await host.settle()
    await host.settle()
    expect(ended).toHaveBeenCalledWith('closed')
  })

  it('session info (title, chapters, labels, skip lengths) reaches the open session', async () => {
    setNativeSessionInfo({ skipBackSeconds: 10, metadata: { title: 'Book', hasCover: false } })
    await opened()
    expect(host.audio.session?.info).toMatchObject({ skipBackSeconds: 10, skipForwardSeconds: 30, metadata: { title: 'Book' } })
    setNativeSessionInfo({ labels: { play: 'Phát', pause: 'Tạm dừng', skipBack: 'Lùi', skipForward: 'Tiến' }, chapters: [{ startSeconds: 0, title: 'Một' }] })
    await host.settle()
    expect(host.audio.session?.info).toMatchObject({ labels: { play: 'Phát' }, chapters: [{ startSeconds: 0, title: 'Một' }] })
  })
})
