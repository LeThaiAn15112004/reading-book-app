import { describe, expect, it } from 'vitest'
import {
  connectivitySnapshot,
  initialConnectivity,
  reduceConnectivity,
  type ConnectivityEffect,
  type ConnectivityEvent,
  type ConnectivityState,
} from '../../src/app-models/connectivity'
import { RECHECK_INTERVAL_MS, STEADY_MS } from '../../src/config/network'

/** Runs events in order, collecting every effect. */
function run(
  start: ConnectivityState,
  steps: ReadonlyArray<readonly [number, ConnectivityEvent]>,
): { state: ConnectivityState; effects: Array<{ at: number; effect: ConnectivityEffect }> } {
  let state = start
  const effects: Array<{ at: number; effect: ConnectivityEffect }> = []
  for (const [at, event] of steps) {
    const out = reduceConnectivity(state, event, at)
    state = out.state
    for (const effect of out.effects) effects.push({ at, effect })
  }
  return { state, effects }
}

const tick = { type: 'tick' } as const
const osOffline = { type: 'os-changed', os: 'offline' } as const
const osOnline = { type: 'os-changed', os: 'online' } as const
const failed = { type: 'operation-failed' } as const

describe('connectivity — start', () => {
  it('starts online and shown online', () => {
    const s = initialConnectivity(0, 'online')
    expect(s.raw).toBe('online')
    expect(s.shown).toBe('online')
    expect(s.reason).toBeNull()
    expect(s.nextCheckAt).toBeNull()
    expect(connectivitySnapshot(s)).toEqual({ state: 'online', reason: null, since: 0 })
  })

  it('starts offline (os-signal) when the OS says offline at launch', () => {
    const s = initialConnectivity(5, 'offline')
    expect(s.shown).toBe('offline')
    expect(s.reason).toBe('os-signal')
    expect(connectivitySnapshot(s)).toEqual({ state: 'offline', reason: 'os-signal', since: 5 })
  })
})

describe('connectivity — OS signal and 2 s steadiness', () => {
  it('os-changed(offline) sets raw at once and shown only after 2 s, broadcasting once', () => {
    const start = initialConnectivity(0, 'online')
    const a = reduceConnectivity(start, osOffline, 1_000)
    expect(a.state.raw).toBe('offline')
    expect(a.state.reason).toBe('os-signal')
    expect(a.state.nextCheckAt).toBeNull()
    expect(a.state.shown).toBe('online')
    expect(a.effects).toEqual([])

    const { state, effects } = run(a.state, [
      [1_500, tick],
      [2_999, tick],
      [3_000, tick],
      [4_000, tick],
    ])
    expect(state.shown).toBe('offline')
    expect(state.shownSince).toBe(3_000)
    expect(effects).toEqual([{ at: 3_000, effect: { type: 'broadcast' } }])
    expect(connectivitySnapshot(state)).toEqual({ state: 'offline', reason: 'os-signal', since: 3_000 })
  })

  it('a change that reverts within 2 s never changes shown and never broadcasts', () => {
    const { state, effects } = run(initialConnectivity(0, 'online'), [
      [1_000, osOffline],
      [1_500, tick],
      [2_500, osOnline],
      [3_000, tick],
      [5_000, tick],
      [9_000, tick],
    ])
    expect(state.shown).toBe('online')
    expect(state.shownSince).toBe(0)
    expect(effects).toEqual([])
  })

  it('shown never changes twice within 2 s', () => {
    const { effects } = run(initialConnectivity(0, 'online'), [
      [0, osOffline],
      [STEADY_MS, tick], // shown offline at 2 000
      [STEADY_MS + 100, osOnline],
      [STEADY_MS + 500, tick],
      [2 * STEADY_MS + 100, tick], // shown online at 4 100
    ])
    expect(effects.map((e) => e.at)).toEqual([STEADY_MS, 2 * STEADY_MS + 100])
  })

  it('os-changed(online) with reason os-signal → raw online, reason null', () => {
    const { state } = run(initialConnectivity(0, 'offline'), [[1_000, osOnline]])
    expect(state.raw).toBe('online')
    expect(state.reason).toBeNull()
    expect(state.nextCheckAt).toBeNull()
  })

  it('a repeated OS signal is not a change', () => {
    const s = initialConnectivity(0, 'online')
    const out = reduceConnectivity(s, osOnline, 1_000)
    expect(out.state).toEqual(s)
    expect(out.effects).toEqual([])
  })
})

describe('connectivity — network failure and re-checks', () => {
  it('operation-failed while the OS is online → network-failure, next check in 30 s', () => {
    const { state } = run(initialConnectivity(0, 'online'), [[10_000, failed]])
    expect(state.raw).toBe('offline')
    expect(state.reason).toBe('network-failure')
    expect(state.nextCheckAt).toBe(10_000 + RECHECK_INTERVAL_MS)
  })

  it('operation-failed while the OS is already offline changes nothing', () => {
    const start = run(initialConnectivity(0, 'online'), [[0, osOffline]]).state
    const out = reduceConnectivity(start, failed, 100)
    expect(out.state).toEqual(start)
    expect(out.effects).toEqual([])
  })

  it('tick at nextCheckAt emits check; check-failed re-arms +30 s; check-succeeded → online', () => {
    const t0 = 10_000
    const due = t0 + RECHECK_INTERVAL_MS
    const { state, effects } = run(initialConnectivity(0, 'online'), [
      [t0, failed],
      [t0 + STEADY_MS, tick], // shown offline
      [due - 1, tick],
      [due, tick], // check
      [due + 1_000, tick], // no second check while one is in flight
      [due + 5_000, { type: 'check-failed' }],
    ])
    expect(effects).toEqual([
      { at: t0 + STEADY_MS, effect: { type: 'broadcast' } },
      { at: due, effect: { type: 'check' } },
    ])
    expect(state.nextCheckAt).toBe(due + 5_000 + RECHECK_INTERVAL_MS)

    const back = run(state, [
      [due + 6_000, { type: 'check-succeeded' }],
      [due + 6_000 + STEADY_MS, tick],
    ])
    expect(back.state.raw).toBe('online')
    expect(back.state.reason).toBeNull()
    expect(back.state.nextCheckAt).toBeNull()
    expect(back.state.shown).toBe('online')
    expect(back.effects).toEqual([{ at: due + 6_000 + STEADY_MS, effect: { type: 'broadcast' } }])
  })

  it('os-changed(offline) during network-failure clears nextCheckAt (no check while the OS says offline)', () => {
    const { state, effects } = run(initialConnectivity(0, 'online'), [
      [0, failed],
      [1_000, osOffline],
      [RECHECK_INTERVAL_MS, tick],
      [3 * RECHECK_INTERVAL_MS, tick],
    ])
    expect(state.nextCheckAt).toBeNull()
    expect(state.reason).toBe('os-signal')
    expect(effects.filter((e) => e.effect.type === 'check')).toEqual([])
  })

  it('os-changed(online) with reason network-failure emits an immediate check and stays offline', () => {
    // The OS reported offline once in between, so the OS signal really changes back to online.
    const failedState = run(initialConnectivity(0, 'online'), [[0, failed]]).state
    const viaOsOff: ConnectivityState = { ...failedState, os: 'offline', nextCheckAt: null }
    const out = reduceConnectivity(viaOsOff, osOnline, 5_000)
    expect(out.effects).toEqual([{ type: 'check' }])
    expect(out.state.raw).toBe('offline')
    expect(out.state.reason).toBe('network-failure')
    expect(out.state.os).toBe('online')
  })

  it('a late check-succeeded while the OS says offline is ignored', () => {
    const start = run(initialConnectivity(0, 'online'), [[0, osOffline]]).state
    const out = reduceConnectivity(start, { type: 'check-succeeded' }, 100)
    expect(out.state.raw).toBe('offline')
  })
})
