import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Spec 022 T023: the REAL shared player store (`audioPlayerStore.ts`) with the phone's `audioElement` adapter
 * (`NativeAudioElement` → the REAL host `audio` service → the fake native player). The library / overlay / audio API
 * groups are small fakes here: the seam under test is the element, not the bridge (covered by its own suites).
 */
const holder = vi.hoisted(() => ({ api: null as Record<string, unknown> | null }))
vi.mock('../../api', () => ({
  api: new Proxy({}, { get: (_target, key: string) => (holder.api as Record<string, unknown>)[key] }),
}))

const { createFakeHost, testUuid } = await import('./fake-host')
const { setAudioHostClient } = await import('../bridge/audio-host')
const { useAudioPlayerStore, endAudioSession } = await import('../../../screens/AudioBook/logic/audioPlayerStore')

type Saved = { bookId: string; positionSeconds: number; playbackRate: number; durationSeconds?: number }

async function setup(options: { durationSeconds?: number; progress?: Partial<Saved> | null } = {}) {
  const host = await createFakeHost()
  setAudioHostClient(host.ctx.client)
  const bookId = testUuid()
  const duration = options.durationSeconds ?? 3600
  host.audio.addFile(bookId, duration)
  const saves: Saved[] = []
  holder.api = {
    library: {
      getBook: async (id: string) => ({ id, title: 'A long book', author: 'Someone', format: 'mp3' }),
      openBookContent: async () => ({ ok: true, data: new ArrayBuffer(0) }),
      markAsReading: async () => ({ ok: true }),
    },
    overlay: {
      getAudioProgress: async () => (options.progress === undefined ? null : options.progress),
      saveAudioProgress: async (input: Saved) => {
        saves.push(input)
        return { ok: true }
      },
    },
    audio: {
      getTracks: async () => ({ ok: true, tracks: [] }),
      getChapters: async () => ({ ok: true, chapters: [] }),
      getBookmarks: async () => [],
      saveBookmarks: async () => ({ ok: true }),
    },
  }
  const S = () => useAudioPlayerStore.getState()
  const settle = async () => {
    await host.settle()
    await host.settle()
  }
  return { host, bookId, S, saves, settle }
}

beforeEach(async () => {
  await endAudioSession()
})

describe('shared player store on the phone element', () => {
  it('load → ready at the restored position (native seek), then play / seek / rate / end', async () => {
    const { host, bookId, S, saves, settle } = await setup({ progress: { positionSeconds: 4320, playbackRate: 1.25 } })
    await S().load(bookId)
    await settle()
    expect(S().status).toBe('ready')
    expect(S().durationSeconds).toBe(3600 * 1)
    // 4320 s is past the end of a 3600 s file: the restore rule restarts a finished book.
    expect(S().positionSeconds).toBe(0)
    expect(host.audio.session).toMatchObject({ bookId, playbackRate: 1.25 })

    S().play()
    await settle()
    expect(S().playing).toBe(true)
    expect(host.audio.session?.state).toBe('playing')

    S().seekTo(1800)
    await settle()
    expect(host.audio.session?.positionSeconds).toBe(1800)
    expect(saves.at(-1)).toMatchObject({ bookId, positionSeconds: 1800 })

    S().setRate(1.5)
    await settle()
    expect(host.audio.session?.playbackRate).toBe(1.5)
    expect(S().playbackRate).toBe(1.5)

    host.audio.reachEnd()
    await settle()
    expect(S().ended).toBe(true)
    expect(S().playing).toBe(false)
    expect(saves.at(-1)).toMatchObject({ positionSeconds: 3600 })
  })

  it('restores a saved position inside the book', async () => {
    const { host, bookId, S, settle } = await setup({ progress: { positionSeconds: 1234, playbackRate: 1 } })
    await S().load(bookId)
    await settle()
    expect(S().positionSeconds).toBe(1234)
    expect(host.audio.session?.positionSeconds).toBe(1234)
  })

  it('a pause from the system (call, headphones, notification) is mirrored and saved', async () => {
    const { host, bookId, S, saves, settle } = await setup()
    await S().load(bookId)
    await settle()
    S().play()
    await settle()
    host.audio.advance(42)
    await settle()
    host.audio.systemPause()
    await settle()
    expect(S().playing).toBe(false)
    expect(saves.at(-1)).toMatchObject({ positionSeconds: 42 })
  })

  it('a book longer than 24 h keeps its times (26 h 03 min)', async () => {
    const long = 26 * 3600 + 3 * 60
    const { host, bookId, S, saves, settle } = await setup({ durationSeconds: long, progress: { positionSeconds: 25 * 3600, playbackRate: 1 } })
    await S().load(bookId)
    await settle()
    expect(S().durationSeconds).toBe(long)
    expect(S().positionSeconds).toBe(25 * 3600)
    S().seekTo(long - 60)
    await settle()
    expect(host.audio.session?.positionSeconds).toBe(long - 60)
    expect(saves.at(-1)).toMatchObject({ positionSeconds: long - 60, durationSeconds: long })
  })

  it('endAudioSession() saves and closes the native session', async () => {
    const { host, bookId, S, saves, settle } = await setup()
    await S().load(bookId)
    await settle()
    S().seekTo(10)
    await settle()
    const before = saves.length
    await endAudioSession()
    await settle()
    expect(host.audio.session).toBeNull()
    expect(S().status).toBe('idle')
    expect(saves.length).toBeGreaterThanOrEqual(before)
  })

  it('after a WebView reload, loading the playing book attaches: live position, playing, no restart', async () => {
    const { host, bookId, S, settle } = await setup({ progress: { positionSeconds: 100, playbackRate: 1 } })
    await S().load(bookId)
    await settle()
    S().play()
    await settle()
    host.audio.advance(400) // now at 500 s
    await settle()
    const sessionId = host.audio.session?.sessionId
    // A WebView reload: brand-new modules (store, element adapter); the native session goes on untouched.
    const callsBefore = host.audio.calls.length
    vi.resetModules()
    const fresh = await import('../bridge/audio-host')
    fresh.setAudioHostClient(host.ctx.client)
    const reloaded = (await import('../../../screens/AudioBook/logic/audioPlayerStore')).useAudioPlayerStore
    await reloaded.getState().load(bookId)
    await settle()
    expect(host.audio.session?.sessionId).toBe(sessionId)
    expect(reloaded.getState().positionSeconds).toBe(500)
    expect(reloaded.getState().playing).toBe(true)
    expect(host.audio.calls.slice(callsBefore).filter((c) => c.startsWith('seek'))).toEqual([]) // no seek back to the saved 100 s
  })
})

