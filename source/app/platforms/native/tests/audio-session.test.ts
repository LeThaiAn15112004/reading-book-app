/**
 * Spec 022 T066: ONE listening session across the app (FR-018) — the REAL shared `audioPlayerStore` on the phone's
 * `NativeAudioElement`, the REAL phone bridge (`library`, `overlay`, `audio` groups) and the fake host's scriptable native
 * player: another audiobook takes over, removing the playing book ends the session first and then removes everything,
 * the notification swiped away ends the store session without a second close, and a WebView reload re-attaches
 * (research R11) without restarting playback.
 */
import { Book, DocumentFormat } from '@core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopApi } from '../bridge'
import { bookFilePath } from '../stores/library-store'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

const holder = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('../../api', () => ({
  get api() {
    return holder.api
  },
}))

type StoreModule = typeof import('../../../screens/AudioBook/logic/audioPlayerStore')

async function freshModules(host: FakeHost): Promise<StoreModule> {
  const element = await import('../bridge/native-audio-element')
  element.resetNativeAudioForTests()
  element.setNativeAudioHost(host.ctx.client)
  return import('../../../screens/AudioBook/logic/audioPlayerStore')
}

async function addAudioBook(host: FakeHost, title: string, duration = 3600): Promise<string> {
  const id = testUuid()
  await host.ctx.library.save(
    new Book({
      id,
      title,
      filePath: bookFilePath(id),
      format: DocumentFormat.M4b,
      sha256: id.replaceAll('-', '').padEnd(64, '0'),
      addedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
  )
  host.fs.files.set(`books/${id}/file`, new Uint8Array(64))
  host.fs.files.set(`covers/${id}.png`, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]))
  host.audio.addBook(id, duration)
  return id
}

async function until(check: () => boolean, host: FakeHost, tries = 60) {
  for (let i = 0; i < tries && !check(); i++) await host.settle()
  expect(check()).toBe(true)
}

function stored(host: FakeHost, bookId: string) {
  const row = host.sql.db.prepare('SELECT reading_state_json AS j FROM books WHERE id = ?').get(bookId) as { j: string } | undefined
  return row ? (JSON.parse(row.j) as { audioProgress?: { positionSeconds: number }; audioBookmarks?: unknown[] }) : undefined
}

describe('one listening session on the phone (spec 022 T066)', () => {
  let host: FakeHost
  let mod: StoreModule

  beforeEach(async () => {
    vi.resetModules()
    host = await createFakeHost()
    holder.api = host.api as DesktopApi
    mod = await freshModules(host)
  })
  afterEach(async () => {
    await mod.endAudioSession()
    host.sql.db.close()
  })

  const store = () => mod.useAudioPlayerStore.getState()

  it('opening another audiobook saves the first position and replaces the native session', async () => {
    const a = await addAudioBook(host, 'First')
    const b = await addAudioBook(host, 'Second')
    await store().load(a)
    await until(() => store().status === 'ready', host)
    store().play()
    await until(() => store().playing, host)
    host.audio.advance(125)
    await host.settle()

    await store().load(b)
    await until(() => store().status === 'ready' && store().bookId === b, host)
    expect(stored(host, a)?.audioProgress?.positionSeconds).toBeCloseTo(125, 0)
    expect(host.audio.session?.bookId).toBe(b)
    // Exactly one native session at a time: A was closed before B opened.
    const opens = host.audio.calls.filter((c) => c.startsWith('open ') || c === 'close')
    expect(opens).toEqual([`open ${a}`, 'close', `open ${b}`])
  })

  it('a native open that replaces another session ends the old element’s session (sessionEnded replaced)', async () => {
    const a = await addAudioBook(host, 'First')
    const b = await addAudioBook(host, 'Second')
    await store().load(a)
    await until(() => store().status === 'ready', host)
    // Another element (not the store's) opens B natively: the store's session for A is replaced.
    const { NativeAudioElement, nativeAudioSource } = await import('../bridge/native-audio-element')
    const other = new NativeAudioElement()
    other.src = nativeAudioSource(b)
    await until(() => store().status === 'idle', host)
    expect(host.audio.session?.bookId).toBe(b)
    expect(host.audio.calls.filter((c) => c === 'close')).toHaveLength(0)
    other.removeAttribute('src')
    other.load()
  })

  it('removing the playing book ends the session first, then removes copy, cover, progress, Notes and checkpoint', async () => {
    const a = await addAudioBook(host, 'Doomed')
    await store().load(a)
    await until(() => store().status === 'ready', host)
    store().play()
    await until(() => store().playing, host)
    host.audio.advance(30)
    store().addNote('keep?')
    await host.settle()
    store().pause()
    await until(() => !store().playing, host)
    expect(host.audio.checkpoints.has(a)).toBe(true)

    // The bridge alone (the Library screen also calls endAudioSession() first; the host must not rely on it).
    expect(await host.api.library.removeBook(a)).toEqual({ ok: true })
    await until(() => store().status === 'idle', host)
    expect(host.audio.session).toBeNull()
    expect(host.audio.calls).toContain(`closeIfBook ${a}`)
    expect(host.audio.checkpoints.has(a)).toBe(false)
    expect(host.fs.paths().filter((p) => p.includes(a))).toEqual([])
    expect(stored(host, a)).toBeUndefined()
  })

  it('the notification swiped away ends the store session without calling audio.close again', async () => {
    const a = await addAudioBook(host, 'Dismissed')
    await store().load(a)
    await until(() => store().status === 'ready', host)
    host.audio.dismiss()
    await until(() => store().status === 'idle', host)
    expect(host.audio.calls.filter((c) => c === 'close')).toHaveLength(0)
  })

  it('after a WebView reload, audio.state reports the session and the boot attach adopts it with no restart', async () => {
    const a = await addAudioBook(host, 'Survivor', 7200)
    await store().load(a)
    await until(() => store().status === 'ready', host)
    store().play()
    await until(() => store().playing, host)
    host.audio.advance(600)
    await host.settle()
    const sessionId = host.audio.session?.sessionId

    // "Reload": every WebView module starts again; the native session keeps playing.
    vi.resetModules()
    mod = await freshModules(host)
    expect(store().status).toBe('idle')
    host.audio.calls.length = 0
    const { attachNativeSession } = await import('../../../screens/AudioBook/phone/logic/attachNativeSession')
    expect(await attachNativeSession()).toBe(true)
    await until(() => store().status === 'ready' && store().playing, host)
    // The position arrives with the adopted session's next state event (never a seek from the WebView).
    host.audio.advance(1)
    await until(() => store().positionSeconds >= 600, host)
    expect(host.audio.session?.sessionId).toBe(sessionId)
    expect(host.audio.calls.filter((c) => c === 'close' || c.startsWith('seek') || c === 'play')).toEqual([])
    expect(store().bookId).toBe(a)
  })
})
