/**
 * Spec 022 T024: the seam end-to-end — the REAL shared `audioPlayerStore`, resolved with `audioElement.native` (vitest
 * picks `.native.ts` first, like the WebView build), playing through `NativeAudioElement` → bridge → host RPC → `audio`
 * service → the scriptable native player of the fake host. The library / overlay / audio bridge groups the store reads are
 * stand-ins here (the phone's own arrive with US1: T029, T032, T033); only the element path is under test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { timelineView } from '@core/audio'
import { endAudioSession, useAudioPlayerStore } from '../../../screens/AudioBook/logic/audioPlayerStore'
import { resetNativeAudioForTests } from '../bridge/native-audio-element'
import { createFakeHost, type FakeHost } from './fake-host'

const stub = vi.hoisted(() => ({
  progress: null as Record<string, unknown> | null,
  saves: [] as Record<string, unknown>[],
  markAsReading: [] as string[],
  chapters: [] as Record<string, unknown>[],
}))

vi.mock('../../api', () => ({
  api: {
    library: {
      getBook: async (id: string) => ({ id, title: 'Long book', author: 'Someone', format: 'm4b' }),
      openBookContent: async () => ({ ok: true, data: new ArrayBuffer(0) }),
      markAsReading: async (id: string) => {
        stub.markAsReading.push(id)
        return { ok: true }
      },
    },
    overlay: {
      getAudioProgress: async () => stub.progress,
      saveAudioProgress: async (input: Record<string, unknown>) => {
        stub.saves.push(structuredClone(input))
        return { ok: true }
      },
    },
    audio: {
      getTracks: async () => ({ ok: true, tracks: [] }),
      getChapters: async () => ({ ok: true, chapters: stub.chapters }),
      getBookmarks: async () => [],
      saveBookmarks: async () => ({ ok: true }),
    },
  },
}))

const BOOK = '11111111-1111-4111-8111-111111111111'
/** 26 h 03 min (spec edge case: a book longer than 24 h). */
const LONG = 26 * 3600 + 3 * 60

const store = () => useAudioPlayerStore.getState()

async function until(check: () => boolean, host: FakeHost, tries = 40) {
  for (let i = 0; i < tries && !check(); i++) await host.settle()
  expect(check()).toBe(true)
}

describe('audioPlayerStore on the native element (spec 022 T024)', () => {
  let host: FakeHost

  beforeEach(async () => {
    resetNativeAudioForTests()
    stub.progress = null
    stub.saves.length = 0
    stub.markAsReading.length = 0
    stub.chapters = []
    host = await createFakeHost()
    host.audio.addBook(BOOK, LONG)
  })
  afterEach(async () => {
    await endAudioSession()
  })

  it('load → ready at the restored position; play, seek, rate, end of book; endAudioSession closes the native session', async () => {
    stub.progress = { positionSeconds: 25 * 3600 + 30 * 60, playbackRate: 1.5, scope: 'book', updatedAt: '2026-01-01T00:00:00.000Z' }
    await store().load(BOOK)
    await until(() => store().status === 'ready', host)
    await host.settle()
    expect(store().durationSeconds).toBe(LONG)
    expect(store().positionSeconds).toBe(25 * 3600 + 30 * 60)
    expect(host.audio.session).toMatchObject({ bookId: BOOK, positionSeconds: 25 * 3600 + 30 * 60, playbackRate: 1.5 })

    store().play()
    await until(() => store().playing, host)
    expect(stub.markAsReading).toEqual([BOOK])
    expect(host.audio.session?.state).toBe('playing')

    store().seekTo(LONG - 10)
    await until(() => !store().buffering, host)
    expect(host.audio.session?.positionSeconds).toBe(LONG - 10)
    // Playing: the saved position is the mirror's, a few ms of playback after the seek target (as with `<audio>`).
    await until(() => stub.saves.some((s) => Math.abs((s.positionSeconds as number) - (LONG - 10)) < 0.5), host)

    store().setRate(2)
    await until(() => host.audio.session?.playbackRate === 2, host)
    expect(store().playbackRate).toBe(2)

    host.audio.finish()
    await until(() => store().ended, host)
    expect(store().playing).toBe(false)
    expect(store().positionSeconds).toBe(LONG)
    await until(() => stub.saves.at(-1)?.positionSeconds === LONG, host)

    const sessionId = host.audio.session?.sessionId
    expect(sessionId).toBeTruthy()
    await endAudioSession()
    await host.settle()
    expect(host.audio.session).toBeNull()
    expect(host.audio.calls.filter((c) => c === 'close')).toHaveLength(1)
    expect(store().status).toBe('idle')
  })

  it('a book longer than 24 h: times, timeline fraction and the saved position stay exact', async () => {
    stub.progress = { positionSeconds: 0, playbackRate: 1, scope: 'book', updatedAt: '2026-01-01T00:00:00.000Z' }
    await store().load(BOOK)
    await until(() => store().status === 'ready', host)
    const at = 25 * 3600 + 59 * 60 + 59 // 25:59:59
    store().seekTo(at)
    await until(() => stub.saves.some((s) => s.positionSeconds === at), host)
    expect(store().positionSeconds).toBe(at)
    const saved = stub.saves.find((s) => s.positionSeconds === at)
    expect(saved).toMatchObject({ bookId: BOOK, positionSeconds: at, durationSeconds: LONG })
    // The timeline the player draws, from the store's own position and duration.
    const view = timelineView('book', store().positionSeconds, store().durationSeconds, [])
    expect(view).toMatchObject({ startSeconds: 0, endSeconds: LONG, positionSeconds: at, remainingSeconds: LONG - at })
    expect(view?.fraction).toBeCloseTo(at / LONG, 12)
    expect(at / LONG).toBeGreaterThan(0.99)
  })

  it('a book whose file does not play on this phone fails as media_error, not a hang', async () => {
    host.audio.addBook(BOOK, null)
    await store().load(BOOK)
    await until(() => store().status === 'error', host)
    expect(store().errorCode).toBe('media_error')
  })
  it('T054: the sleep timer runs natively — minutes → at, end of chapter → position, off; sleepFired clears it and saves', async () => {
    stub.chapters = [
      { id: 'c1', title: 'One', startSeconds: 0, endSeconds: 600 },
      { id: 'c2', title: 'Two', startSeconds: 600, endSeconds: LONG },
    ]
    await store().load(BOOK)
    await until(() => store().status === 'ready', host)
    expect(store().chapterStatus).toBe('ok')

    const before = Date.now()
    store().setSleep({ kind: 'minutes', minutes: 15 })
    await host.settle()
    const at = host.audio.session?.sleep
    expect(at?.kind).toBe('at')
    expect((at as { atEpochMs: number }).atEpochMs).toBeGreaterThanOrEqual(before + 15 * 60_000)
    expect(store().sleep).toEqual({ kind: 'minutes', minutes: 15 })
    expect(store().sleepEndsAt).toBe((at as { atEpochMs: number }).atEpochMs)

    store().setSleep({ kind: 'chapter' })
    await host.settle()
    expect(host.audio.session?.sleep).toEqual({ kind: 'position', seconds: 600 })
    expect(store().sleep).toEqual({ kind: 'chapter' })

    store().setSleep({ kind: 'off' })
    await host.settle()
    expect(host.audio.session?.sleep).toEqual({ kind: 'off' })
    expect(store().sleep).toEqual({ kind: 'off' })

    store().setSleep({ kind: 'minutes', minutes: 30 })
    store().play()
    await until(() => store().playing, host)
    host.audio.advance(42)
    await host.settle()
    stub.saves.length = 0
    host.audio.fireSleep()
    await until(() => !store().playing, host)
    expect(store().sleep).toEqual({ kind: 'off' })
    expect(store().sleepEndsAt).toBeNull()
    await until(() => stub.saves.some((s) => Math.abs((s.positionSeconds as number) - 42) < 0.5), host)
  })

  it('T067: a native sessionEnded (notification swiped away) ends the store session without closing natively again', async () => {
    await store().load(BOOK)
    await until(() => store().status === 'ready', host)
    host.audio.dismiss()
    await until(() => store().status === 'idle', host)
    expect(store().bookId).toBeNull()
    expect(host.audio.calls.filter((c) => c === 'close')).toHaveLength(0)
  })
})
