import { describe, expect, it } from 'vitest'
import { NativeAudioElement, bookIdFromNativeSource } from '../bridge/native-audio-element'
import { createFakeHost, testUuid } from './fake-host'

/** Spec 022 T021: the phone's media element against the REAL host `audio` service over the fake native player. */
async function setup() {
  const host = await createFakeHost()
  const bookId = testUuid()
  host.audio.addFile(bookId, 3600)
  const el = new NativeAudioElement(host.ctx.client)
  const events: string[] = []
  for (const type of ['loadedmetadata', 'durationchange', 'canplay', 'playing', 'pause', 'timeupdate', 'seeking', 'seeked', 'waiting', 'ratechange', 'ended', 'error']) {
    el.addEventListener(type, () => events.push(type))
  }
  const settle = () => host.settle()
  return { host, bookId, el, events, settle }
}

describe('NativeAudioElement — opening', () => {
  it('src opens a native session; loadedmetadata, durationchange, canplay in that order', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    expect(events).toEqual(['loadedmetadata', 'durationchange', 'canplay'])
    expect(el.duration).toBe(3600)
    expect(el.paused).toBe(true)
    expect(host.audio.session?.bookId).toBe(bookId)
  })

  it('waits for a deferred prepare before loadedmetadata', async () => {
    const { el, events, bookId, settle, host } = await setup()
    host.audio.prepareOnOpen = false
    el.src = `readmate-audio:${bookId}`
    await settle()
    expect(events).toEqual([])
    expect(Number.isNaN(el.duration)).toBe(true)
    host.audio.finishPrepare()
    await settle()
    expect(events).toEqual(['loadedmetadata', 'durationchange', 'canplay'])
  })

  it('a missing file or a source that is not a book token dispatches error', async () => {
    const { host, settle } = await setup()
    const missing = new NativeAudioElement(host.ctx.client)
    const seen: string[] = []
    missing.addEventListener('error', () => seen.push('missing'))
    missing.src = `readmate-audio:${testUuid()}`
    const bad = new NativeAudioElement(host.ctx.client)
    bad.addEventListener('error', () => seen.push('bad'))
    bad.src = 'rb-audio://local/x'
    await settle()
    expect(seen.sort()).toEqual(['bad', 'missing'])
  })

  it('parses only UUID tokens', () => {
    expect(bookIdFromNativeSource('readmate-audio:3F1C2B7A-9D2E-4B8F-A1C3-5E6D7F8A9B0C')).toBe('3f1c2b7a-9d2e-4b8f-a1c3-5e6d7f8a9b0c')
    expect(bookIdFromNativeSource('readmate-audio:../books/x/file')).toBeUndefined()
    expect(bookIdFromNativeSource('file:///x')).toBeUndefined()
  })
})

describe('NativeAudioElement — playback', () => {
  it('play() resolves on playing; pause() dispatches pause at once', async () => {
    const { el, events, bookId, settle } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    events.length = 0
    await el.play()
    expect(events).toEqual(['playing'])
    expect(el.paused).toBe(false)
    el.pause()
    expect(events).toEqual(['playing', 'pause'])
    await settle()
    expect(events).toEqual(['playing', 'pause']) // the native "paused" state that follows is not a second pause
  })

  it('currentTime = x → seeking, then timeupdate + seeked once the native seek is done', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    events.length = 0
    el.currentTime = 1234.5
    expect(events).toEqual(['seeking'])
    await settle()
    expect(events).toEqual(['seeking', 'timeupdate', 'seeked'])
    expect(host.audio.session?.positionSeconds).toBe(1234.5)
    el.currentTime = 99_999
    await settle()
    expect(el.currentTime).toBe(3600) // clamped to the duration
  })

  it('native time events become timeupdate; rate changes dispatch ratechange', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    events.length = 0
    host.audio.advance(2)
    await settle()
    expect(events).toEqual(['timeupdate'])
    expect(el.currentTime).toBe(2)
    el.playbackRate = 1.5
    await settle()
    expect(events).toContain('ratechange')
    expect(host.audio.session?.playbackRate).toBe(1.5)
  })

  it('a pause the store did not ask for (focus loss, headphones, notification) dispatches pause', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    events.length = 0
    host.audio.systemPause()
    await settle()
    expect(events).toEqual(['pause'])
    expect(el.paused).toBe(true)
    host.audio.systemPlay()
    await settle()
    expect(events).toEqual(['pause', 'playing'])
  })

  it('the end of the file: timeupdate, pause, ended — once', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    events.length = 0
    host.audio.reachEnd()
    await settle()
    expect(events).toEqual(['timeupdate', 'pause', 'ended'])
    expect(el.ended).toBe(true)
    expect(el.currentTime).toBe(3600)
  })

  it('the native sleep timer: onSleepFired + pause', async () => {
    const { el, events, bookId, settle, host } = await setup()
    const fired: number[] = []
    el.onSleepFired = (s) => fired.push(s)
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    host.audio.advance(30)
    await settle()
    events.length = 0
    host.audio.fireSleep()
    await settle()
    expect(events).toEqual(['pause'])
    expect(fired).toEqual([30])
  })

  it('a playback failure rejects play() and dispatches error', async () => {
    const { el, events, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    host.audio.failPlayback()
    await settle()
    expect(events).toContain('error')
    await expect(el.play()).rejects.toThrow()
  })
})

describe('NativeAudioElement — sessions', () => {
  it('removeAttribute(src) + load() closes the native session (no sessionEnded callback for our own close)', async () => {
    const { el, bookId, settle, host } = await setup()
    const ended: string[] = []
    el.onSessionEnded = (r) => ended.push(r)
    el.src = `readmate-audio:${bookId}`
    await settle()
    el.pause()
    el.removeAttribute('src')
    el.load()
    await settle()
    expect(host.audio.session).toBeNull()
    expect(ended).toEqual([])
  })

  it('events of an older session are dropped', async () => {
    const { el, bookId, settle, host, events } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    events.length = 0
    host.emit('audio', { sessionId: 'aaaaaaaa-0000-4000-8000-0000000000ff', type: 'time', positionSeconds: 77 })
    await settle()
    expect(events).toEqual([])
    expect(el.currentTime).toBe(0)
  })

  it('the session ending outside the store (notification dismissed) calls onSessionEnded and pauses', async () => {
    const { el, bookId, settle, host, events } = await setup()
    const ended: string[] = []
    el.onSessionEnded = (r) => ended.push(r)
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    host.audio.systemPause()
    await settle()
    host.audio.dismiss()
    await settle()
    expect(ended).toEqual(['dismissed'])
    expect(events.at(-1)).toBe('pause')
  })

  it('a new element on the book already playing attaches: same session, live position, playing — nothing restarts', async () => {
    const { el, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    host.audio.advance(500)
    await settle()
    const sessionId = host.audio.session?.sessionId
    // The WebView reloads: a brand-new element for the same book.
    const again = new NativeAudioElement(host.ctx.client)
    const seen: string[] = []
    for (const t of ['loadedmetadata', 'playing']) again.addEventListener(t, () => seen.push(t))
    again.src = `readmate-audio:${bookId}`
    await settle()
    expect(host.audio.session?.sessionId).toBe(sessionId)
    expect(again.attachedToRunningSession).toBe(true)
    expect(again.currentTime).toBe(500)
    expect(seen).toEqual(['loadedmetadata', 'playing'])
    expect(host.audio.calls.filter((c) => c.startsWith('open'))).toHaveLength(2)
  })

  it('on a foreground lifecycle event it resyncs from audio.state (events missed while suspended)', async () => {
    const { el, bookId, settle, host, events } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    await el.play()
    // While the WebView was suspended the player moved on and was paused by the system; the events were lost.
    const s = host.audio.session!
    s.positionSeconds = 900
    s.state = 'paused'
    events.length = 0
    host.emit('lifecycle', { state: 'active' })
    await settle()
    await settle()
    expect(el.currentTime).toBe(900)
    expect(events).toEqual(['timeupdate', 'pause'])
  })

  it('resync finds the session gone: onSessionEnded', async () => {
    const { el, bookId, settle, host } = await setup()
    const ended: string[] = []
    el.onSessionEnded = (r) => ended.push(r)
    el.src = `readmate-audio:${bookId}`
    await settle()
    host.audio.session = null // ended while the WebView was away; the event was lost
    host.emit('lifecycle', { state: 'active' })
    await settle()
    await settle()
    expect(ended).toEqual(['closed'])
  })

  it('setSleep and setSessionInfo reach the native player', async () => {
    const { el, bookId, settle, host } = await setup()
    el.src = `readmate-audio:${bookId}`
    await settle()
    el.setSleep({ kind: 'position', seconds: 600 })
    el.setSessionInfo({ skipBackSeconds: 15, skipForwardSeconds: 30, metadata: { title: 'Book', hasCover: false } })
    await settle()
    expect(host.audio.session?.sleep).toEqual({ kind: 'position', seconds: 600 })
    expect(host.audio.session?.info).toMatchObject({ skipBackSeconds: 15, skipForwardSeconds: 30 })
  })
})
