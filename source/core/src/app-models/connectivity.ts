/**
 * Spec 021 (research R1, R2, R10; data-model "Connectivity state"): the ONE connectivity state of the Desktop app, as a
 * pure reducer. Main's `network/connectivity-monitor.ts` runs it and owns the timers; the renderer only mirrors the
 * shown state.
 *
 * Inputs: the OS signal (`net.isOnline()`: `offline` is certain, `online` only a hint), real failures of network
 * operations that a reachability check confirmed (`operation-failed`), and the results of the re-checks.
 *
 * - `raw` follows the inputs at once; `shown` (what the app acts on) takes `raw` once it has held for `STEADY_MS`.
 * - While offline because of a failure and the OS says online, a check is due every `RECHECK_INTERVAL_MS`.
 * - The OS saying offline stops the checks until it says online again.
 *
 * Pure: no timers, no Node / DOM globals; time comes in as `now` (ms).
 */
import { RECHECK_INTERVAL_MS, STEADY_MS } from '../config/network.js'

export type OnlineState = 'online' | 'offline'

export type ConnectivityReason = 'os-signal' | 'network-failure'

export type ConnectivityState = {
  /** Latest verdict from the inputs. */
  readonly raw: OnlineState
  /** When `raw` last changed. */
  readonly rawSince: number
  /** What the app shows and acts on: `raw` once it has held for `STEADY_MS`. */
  readonly shown: OnlineState
  /** When `shown` last changed. */
  readonly shownSince: number
  /** Why `raw` is offline (`null` while `raw` is online). */
  readonly reason: ConnectivityReason | null
  /** The last OS signal. */
  readonly os: OnlineState
  /** When the next reachability check is due: only while `reason = 'network-failure'` and `os = 'online'`. */
  readonly nextCheckAt: number | null
}

export type ConnectivityEvent =
  | { readonly type: 'os-changed'; readonly os: OnlineState }
  | { readonly type: 'operation-failed' }
  | { readonly type: 'check-succeeded' }
  | { readonly type: 'check-failed' }
  | { readonly type: 'tick' }

export type ConnectivityEffect =
  /** `shown` changed: tell every window. */
  | { readonly type: 'broadcast' }
  /** Run one reachability check now and report `check-succeeded` / `check-failed`. */
  | { readonly type: 'check' }

/** The plain object sent to the renderer (`connectivity:get` / `connectivity:changed`). */
export type ConnectivitySnapshot = {
  readonly state: OnlineState
  readonly reason: ConnectivityReason | null
  readonly since: number
}

export type ConnectivityStep = { readonly state: ConnectivityState; readonly effects: readonly ConnectivityEffect[] }

export function initialConnectivity(now: number, os: OnlineState): ConnectivityState {
  return {
    raw: os,
    rawSince: now,
    shown: os,
    shownSince: now,
    reason: os === 'offline' ? 'os-signal' : null,
    os,
    nextCheckAt: null,
  }
}

/** `raw` becomes `next`, keeping `rawSince` when it does not actually change. */
function withRaw(state: ConnectivityState, next: OnlineState, now: number): ConnectivityState {
  return next === state.raw ? state : { ...state, raw: next, rawSince: now }
}

const none: readonly ConnectivityEffect[] = []

export function reduceConnectivity(state: ConnectivityState, event: ConnectivityEvent, now: number): ConnectivityStep {
  switch (event.type) {
    case 'os-changed': {
      if (event.os === state.os) return { state, effects: none }
      if (event.os === 'offline') {
        return {
          state: { ...withRaw(state, 'offline', now), os: 'offline', reason: 'os-signal', nextCheckAt: null },
          effects: none,
        }
      }
      // The OS says online again.
      if (state.reason === 'network-failure') {
        // Only a hint: confirm with a check before going back online.
        return { state: { ...state, os: 'online', nextCheckAt: null }, effects: [{ type: 'check' }] }
      }
      return { state: { ...withRaw(state, 'online', now), os: 'online', reason: null, nextCheckAt: null }, effects: none }
    }

    case 'operation-failed': {
      // The OS already says offline: nothing more to learn, and no check may run.
      if (state.os === 'offline') return { state, effects: none }
      return {
        state: {
          ...withRaw(state, 'offline', now),
          reason: 'network-failure',
          nextCheckAt: now + RECHECK_INTERVAL_MS,
        },
        effects: none,
      }
    }

    case 'check-succeeded': {
      // A late answer after the OS went offline is ignored.
      if (state.os === 'offline') return { state, effects: none }
      return { state: { ...withRaw(state, 'online', now), reason: null, nextCheckAt: null }, effects: none }
    }

    case 'check-failed': {
      if (state.reason !== 'network-failure' || state.os === 'offline') return { state, effects: none }
      return { state: { ...state, nextCheckAt: now + RECHECK_INTERVAL_MS }, effects: none }
    }

    case 'tick': {
      let next = state
      const effects: ConnectivityEffect[] = []
      if (next.raw !== next.shown && now - next.rawSince >= STEADY_MS) {
        next = { ...next, shown: next.raw, shownSince: now }
        effects.push({ type: 'broadcast' })
      }
      if (next.nextCheckAt !== null && next.nextCheckAt <= now) {
        // Cleared until the check answers: `check-failed` re-arms it, so one check is in flight at a time.
        next = { ...next, nextCheckAt: null }
        effects.push({ type: 'check' })
      }
      return { state: next, effects: effects.length > 0 ? effects : none }
    }
  }
}

/** True while the monitor needs a 1 s tick: a change is settling or a check is due. */
export function connectivityNeedsTick(state: ConnectivityState): boolean {
  return state.raw !== state.shown || state.nextCheckAt !== null
}

/** The shown state as the renderer sees it; `reason` is set only while shown offline. */
export function connectivitySnapshot(state: ConnectivityState): ConnectivitySnapshot {
  return {
    state: state.shown,
    reason: state.shown === 'offline' ? (state.reason ?? 'os-signal') : null,
    since: state.shownSince,
  }
}
