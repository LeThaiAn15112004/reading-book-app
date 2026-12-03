import { describe, expect, it } from 'vitest'
import { createAudioService, unavailableAudioPort } from '../host/audio-service'
import { createRpcDispatcher } from '../host/rpc'
import type { AudioEventPayload, RpcResponse } from '../host/protocol'
import { FakeAudioPlayer } from './fake-audio-player'

/** Spec 022 T018: the host `audio` service on a fake player port (contract host-audio-service.md). */
const ORIGIN = 'http://127.0.0.1:47821'
const BOOK = '3f1c2b7a-9d2e-4b8f-a1c3-5e6d7f8a9b0c'
const OTHER = '8a7b6c5d-4e3f-4a2b-9c1d-0e1f2a3b4c5d'

function setup() {
  const player = new FakeAudioPlayer().addFile(BOOK, 51200.2).addFile(OTHER, null)
  const events: AudioEventPayload[] = []
  const service = createAudioService({ port: player, emit: (p) => events.push(p), now: () => 1_000_000 })
  const dispatcher = createRpcDispatcher({ services: { audio: service.methods }, allowedOrigin: ORIGIN })
  let n = 0
  const call = async (method: string, args: unknown = {}) => {
    n += 1
    const res = (await dispatcher.handle(JSON.stringify({ v: 1, id: `r${n}`, service: 'audio', method, args }), `${ORIGIN}/index.html`)) as RpcResponse
    if (res.ok) return { ok: true as const, result: res.result as any }
    return { ok: false as const, code: res.error.code }
  }
  const open = async () =>
    (await call('open', { bookId: BOOK, startSeconds: 12, playbackRate: 1.25, volume: 0.8, muted: false })).result as {
      sessionId: string
    }
  return { player, events, service, call, open }
}

describe('host audio service — validation', () => {
  it('refuses a bookId that is not a UUID (no path can be named)', async () => {
    const { call } = setup()
    for (const bookId of ['../books/x', 'books/abc/file', '', 42, undefined]) {
      expect(await call('probe', { bookId })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    }
  })

  it('refuses bad numbers on open', async () => {
    const { call } = setup()
    const base = { bookId: BOOK, startSeconds: 0, playbackRate: 1, volume: 1, muted: false }
    for (const bad of [
      { startSeconds: -1 },
      { startSeconds: Number.NaN },
      { playbackRate: 0.1 },
      { playbackRate: 5 },
      { volume: 1.5 },
      { muted: 'yes' },
    ]) {
      expect(await call('open', { ...base, ...bad })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    }
  })

  it('validates session info: labels non-empty and ≤ 80 characters, skip lengths 1–600 s', async () => {
    const { call, open } = setup()
    const { sessionId } = await open()
    const labels = { play: 'Play', pause: 'Pause', skipBack: 'Back 15 s', skipForward: 'Forward 30 s' }
    expect((await call('setSessionInfo', { sessionId, info: { labels } })).ok).toBe(true)
    expect(await call('setSessionInfo', { sessionId, info: { labels: { ...labels, play: '' } } })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(await call('setSessionInfo', { sessionId, info: { labels: { ...labels, pause: 'x'.repeat(81) } } })).toEqual({
      ok: false,
      code: 'INVALID_ARGUMENT',
    })
    expect(await call('setSessionInfo', { sessionId, info: { skipBackSeconds: 0 } })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(await call('setSessionInfo', { sessionId, info: { skipForwardSeconds: 30, metadata: { title: 'Book', hasCover: true } } })).toMatchObject({
      ok: true,
    })
  })

  it('validates the sleep option', async () => {
    const { call, open, player } = setup()
    const { sessionId } = await open()
    expect((await call('setSleep', { sessionId, sleep: { kind: 'at', atEpochMs: 1_000_000 + 15 * 60_000 } })).ok).toBe(true)
    expect(player.session?.sleep).toEqual({ kind: 'at', atEpochMs: 1_900_000 })
    expect(await call('setSleep', { sessionId, sleep: { kind: 'at', atEpochMs: 999_999 } })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(await call('setSleep', { sessionId, sleep: { kind: 'soon' } })).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    expect((await call('setSleep', { sessionId, sleep: { kind: 'position', seconds: 600 } })).ok).toBe(true)
  })

  it('has no dispose method reachable over RPC', async () => {
    const { call } = setup()
    expect(await call('dispose')).toEqual({ ok: false, code: 'UNKNOWN_METHOD' })
  })
})

describe('host audio service — forwarding', () => {
  it('probe answers the duration, or NOT_PLAYABLE / NOT_FOUND', async () => {
    const { call } = setup()
    expect(await call('probe', { bookId: BOOK })).toEqual({ ok: true, result: { durationSeconds: 51200.2 } })
    expect(await call('probe', { bookId: OTHER })).toEqual({ ok: false, code: 'NOT_PLAYABLE' })
    expect(await call('probe', { bookId: '11111111-2222-4333-8444-555555555555' })).toEqual({ ok: false, code: 'NOT_FOUND' })
  })

  it('open → play / pause / seek / rate / volume / close reach the player', async () => {
    const { call, open, player } = setup()
    const { sessionId } = await open()
    expect(player.session).toMatchObject({ bookId: BOOK, positionSeconds: 12, playbackRate: 1.25, volume: 0.8 })
    await call('play', { sessionId })
    await call('seek', { sessionId, seconds: 600 })
    await call('setRate', { sessionId, rate: 1.5 })
    await call('setVolume', { sessionId, volume: 0.5, muted: true })
    await call('pause', { sessionId })
    expect(player.calls).toEqual(['open ' + BOOK, 'play', 'seek 600', 'rate 1.5', 'volume 0.5 true', 'pause'])
    expect(await call('close', { sessionId })).toEqual({ ok: true, result: null })
    expect(player.session).toBeNull()
  })

  it('a stale sessionId answers NO_SESSION', async () => {
    const { call, open } = setup()
    const { sessionId } = await open()
    await call('close', { sessionId })
    expect(await call('play', { sessionId })).toEqual({ ok: false, code: 'NO_SESSION' })
  })

  it('opening the book already held attaches (same session, nothing restarts)', async () => {
    const { call, open } = setup()
    const first = await open()
    const again = await call('open', { bookId: BOOK, startSeconds: 0, playbackRate: 1, volume: 1, muted: false })
    expect(again.result).toMatchObject({ sessionId: first.sessionId, attached: true, positionSeconds: 12 })
  })

  it('state, takeCheckpoints and ackCheckpoint', async () => {
    const { call, open, player } = setup()
    expect(await call('state')).toEqual({ ok: true, result: { session: null, notificationsEnabled: true } })
    const { sessionId } = await open()
    await call('play', { sessionId })
    await call('pause', { sessionId })
    const state = await call('state')
    expect(state.result.session).toMatchObject({ sessionId, bookId: BOOK, state: 'paused' })
    const taken = (await call('takeCheckpoints')).result.entries
    expect(taken).toHaveLength(1)
    await call('ackCheckpoint', { bookId: BOOK, updatedAt: 'not the stamp' })
    expect(player.checkpoints.size).toBe(1)
    await call('ackCheckpoint', { bookId: BOOK, updatedAt: taken[0].updatedAt })
    expect(player.checkpoints.size).toBe(0)
  })

  it('relays native events as they come, and stops after dispose', async () => {
    const { open, player, events, service } = setup()
    const { sessionId } = await open()
    player.advance(1)
    player.fireSleep()
    expect(events.map((e) => e.type)).toEqual(['time', 'state', 'sleepFired'])
    expect(events.every((e) => e.sessionId === sessionId)).toBe(true)
    service.dispose()
    player.advance(1)
    expect(events).toHaveLength(3)
  })
})

describe('unavailable platform', () => {
  it('answers NOT_AVAILABLE_ON_PLATFORM, and an empty state', async () => {
    const service = createAudioService({ port: unavailableAudioPort(), emit: () => undefined })
    const dispatcher = createRpcDispatcher({ services: { audio: service.methods }, allowedOrigin: ORIGIN })
    const ask = async (method: string, args: unknown) =>
      (await dispatcher.handle(JSON.stringify({ v: 1, id: 'x', service: 'audio', method, args }), ORIGIN)) as RpcResponse
    expect(await ask('probe', { bookId: BOOK })).toMatchObject({ ok: false, error: { code: 'NOT_AVAILABLE_ON_PLATFORM' } })
    expect(await ask('state', {})).toMatchObject({ ok: true, result: { session: null } })
  })
})
