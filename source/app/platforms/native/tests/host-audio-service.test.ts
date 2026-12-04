/**
 * Spec 022 T019: the host `audio.*` dispatcher on a fake native player — argument validation, forwarding, stale sessions,
 * and native events relayed as the host event `audio` (contract `host-audio-service.md`).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createAudioService } from '../host/audio-service'
import { RPC_VERSION, type HostEvent } from '../host/protocol'
import { createRpcDispatcher } from '../host/rpc'
import { FakeAudioPort } from './fake-audio-port'

const ORIGIN = 'http://127.0.0.1:47821'
const BOOK = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

const openArgs = (overrides: Record<string, unknown> = {}) => ({
  bookId: BOOK,
  startSeconds: 12,
  playbackRate: 1.25,
  volume: 0.8,
  muted: false,
  skipBackSeconds: 15,
  skipForwardSeconds: 30,
  metadata: { title: 'Book', author: 'Someone', hasCover: true },
  chapters: [{ startSeconds: 0, title: 'One' }],
  ...overrides,
})

describe('host audio service', () => {
  let port: FakeAudioPort
  let events: HostEvent[]
  let call: (method: string, args?: unknown) => Promise<{ ok: boolean; result?: unknown; error?: { code: string } }>

  beforeEach(() => {
    port = new FakeAudioPort()
    port.addBook(BOOK, 3600)
    port.addBook(OTHER, null)
    events = []
    const audio = createAudioService({ port, emit: (payload) => events.push({ v: RPC_VERSION, event: 'audio', payload }) })
    const dispatcher = createRpcDispatcher({ allowedOrigin: ORIGIN, services: { audio } })
    let n = 0
    call = async (method, args = {}) => {
      const response = await dispatcher.handle(JSON.stringify({ v: 1, id: `r${++n}`, service: 'audio', method, args }), `${ORIGIN}/index.html`)
      return response as { ok: boolean; result?: unknown; error?: { code: string } }
    }
  })

  it('probe answers { ok, durationSeconds } only; a file that does not play is NOT_PLAYABLE; no file NOT_FOUND', async () => {
    expect(await call('probe', { bookId: BOOK })).toMatchObject({ ok: true, result: { ok: true, durationSeconds: 3600 } })
    expect(await call('probe', { bookId: OTHER })).toMatchObject({ ok: false, error: { code: 'NOT_PLAYABLE' } })
    expect(await call('probe', { bookId: '33333333-3333-4333-8333-333333333333' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  })

  it.each([
    ['a path', { bookId: '../books/x/file' }],
    ['no id', {}],
    ['a number', { bookId: 7 }],
  ])('probe refuses %s as bookId (INVALID_ARGUMENT)', async (_name, args) => {
    expect(await call('probe', args)).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(port.calls).toEqual([])
  })

  it('open forwards validated arguments and returns the session; the same book again attaches', async () => {
    const first = await call('open', openArgs())
    expect(first).toMatchObject({ ok: true, result: { durationSeconds: 3600, attached: false, snapshot: { bookId: BOOK, positionSeconds: 12, playbackRate: 1.25 } } })
    const second = await call('open', openArgs({ startSeconds: 0 }))
    expect((second.result as { sessionId: string }).sessionId).toBe((first.result as { sessionId: string }).sessionId)
    expect(second.result).toMatchObject({ attached: true })
  })

  it.each([
    ['startSeconds NaN', { startSeconds: Number.NaN }],
    ['startSeconds negative', { startSeconds: -1 }],
    ['rate too low', { playbackRate: 0.1 }],
    ['rate too high', { playbackRate: 5 }],
    ['volume above 1', { volume: 1.5 }],
    ['muted not a boolean', { muted: 'no' }],
    ['skip 0', { skipBackSeconds: 0 }],
    ['metadata missing', { metadata: undefined }],
    ['hasCover missing', { metadata: { title: 'x' } }],
    ['chapters not a list', { chapters: 'one' }],
    ['a chapter without start', { chapters: [{ title: 'x' }] }],
  ])('open refuses %s', async (_name, overrides) => {
    // JSON drops NaN to null, which must be refused too.
    expect(await call('open', openArgs(overrides))).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(port.session).toBeNull()
  })

  it('play / pause / seek / setRate / setVolume / close are forwarded for the running session', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    expect(await call('play', { sessionId })).toMatchObject({ ok: true })
    expect(await call('seek', { sessionId, seconds: 100 })).toMatchObject({ ok: true })
    expect(await call('setRate', { sessionId, rate: 2 })).toMatchObject({ ok: true })
    expect(await call('setVolume', { sessionId, volume: 0.5, muted: true })).toMatchObject({ ok: true })
    expect(await call('pause', { sessionId })).toMatchObject({ ok: true })
    expect(await call('close', { sessionId })).toMatchObject({ ok: true })
    expect(port.calls).toEqual(['open ' + BOOK, 'play', 'seek 100', 'rate 2', 'volume 0.5 true', 'pause', 'close'])
  })

  it('a stale sessionId answers NO_SESSION; a non-UUID one INVALID_ARGUMENT', async () => {
    await call('open', openArgs())
    expect(await call('play', { sessionId: '44444444-4444-4444-8444-444444444444' })).toMatchObject({ ok: false, error: { code: 'NO_SESSION' } })
    expect(await call('play', { sessionId: 'abc' })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('setRate / seek / setVolume validate numbers', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    expect(await call('setRate', { sessionId, rate: 9 })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(await call('seek', { sessionId, seconds: -3 })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(await call('setVolume', { sessionId, volume: -0.1, muted: false })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('setSessionInfo checks labels (non-empty, ≤ 80 chars) and chapters', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    const labels = { play: 'Phát', pause: 'Tạm dừng', skipBack: 'Lùi 15 giây', skipForward: 'Tiến 30 giây' }
    expect(await call('setSessionInfo', { sessionId, labels, skipBackSeconds: 10 })).toMatchObject({ ok: true })
    expect(port.session?.info).toMatchObject({ labels, skipBackSeconds: 10, skipForwardSeconds: 30 })
    expect(await call('setSessionInfo', { sessionId, labels: { ...labels, play: '' } })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(await call('setSessionInfo', { sessionId, labels: { ...labels, pause: 'x'.repeat(81) } })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(await call('setSessionInfo', { sessionId, chapters: Array.from({ length: 2001 }, () => ({ startSeconds: 0, title: '' })) })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    })
  })

  it('setSleep takes off / at / position only', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    expect(await call('setSleep', { sessionId, sleep: { kind: 'at', atEpochMs: Date.now() + 60_000 } })).toMatchObject({ ok: true })
    expect(await call('setSleep', { sessionId, sleep: { kind: 'position', seconds: 600 } })).toMatchObject({ ok: true })
    expect(await call('setSleep', { sessionId, sleep: { kind: 'off' } })).toMatchObject({ ok: true })
    expect(await call('setSleep', { sessionId, sleep: { kind: 'minutes', minutes: 5 } })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('state reports the session or null, and notificationsEnabled', async () => {
    port.notificationsEnabled = false
    expect(await call('state')).toMatchObject({ ok: true, result: { session: null, notificationsEnabled: false } })
    await call('open', openArgs())
    expect(await call('state')).toMatchObject({ ok: true, result: { session: { bookId: BOOK, state: 'ready', positionSeconds: 12 }, notificationsEnabled: false } })
  })

  it('takeCheckpoints is read only; ackCheckpoint removes only a matching entry', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    await call('seek', { sessionId, seconds: 50 })
    const taken = (await call('takeCheckpoints')).result as { entries: { bookId: string; updatedAt: string }[] }
    expect(taken.entries).toHaveLength(1)
    expect(((await call('takeCheckpoints')).result as { entries: unknown[] }).entries).toHaveLength(1)
    expect(await call('ackCheckpoint', { bookId: BOOK, updatedAt: '2000-01-01T00:00:00.000Z' })).toMatchObject({ ok: true })
    expect(port.checkpoints.size).toBe(1)
    await call('ackCheckpoint', { bookId: BOOK, updatedAt: taken.entries[0]!.updatedAt })
    expect(port.checkpoints.size).toBe(0)
    expect(await call('ackCheckpoint', { bookId: 'x', updatedAt: 'y' })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('native events are relayed as host event audio with their sessionId', async () => {
    const { sessionId } = (await call('open', openArgs())).result as { sessionId: string }
    await call('play', { sessionId })
    port.advance(1)
    port.finish()
    expect(events.map((e) => (e.payload as { type: string }).type)).toEqual(['state', 'time', 'state', 'ended'])
    for (const e of events) {
      expect(e).toMatchObject({ v: 1, event: 'audio' })
      expect((e.payload as { sessionId: string }).sessionId).toBe(sessionId)
    }
  })

  it('a port failure without a known code is INTERNAL', async () => {
    port.probe = async () => {
      throw new Error('boom')
    }
    expect(await call('probe', { bookId: BOOK })).toMatchObject({ ok: false, error: { code: 'INTERNAL' } })
  })
})
