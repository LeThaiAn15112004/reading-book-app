/**
 * Spec 021 (research R1, R2, R10; contracts/connectivity-ipc.md): the Desktop app's ONE connectivity state. It runs
 * core's pure `reduceConnectivity` and owns the timers:
 *
 * - reads the OS signal (`net.isOnline()`, a local call, no traffic) every `OS_POLL_MS`, dispatching only changes;
 * - ticks every second only while a change is settling or a re-check is due (no timer otherwise);
 * - runs the reachability check for the effect `check`, at most one in flight;
 * - broadcasts `connectivity:changed` to every live window when the SHOWN state changes.
 *
 * Callers with a failed network operation ask `resolveFailure(failure)` for the final verdict: a connection-kind
 * failure runs (or joins) a check; nothing reachable → the app goes offline and the verdict is `offline`; reachable →
 * `refused` (`server_unreachable`), and the app stays online. Nothing waits for the network at launch.
 */
import {
  connectivityNeedsTick,
  connectivitySnapshot,
  initialConnectivity,
  isConnectionFailureKind,
  reduceConnectivity,
  verdictOf,
  type ConnectivityEvent,
  type ConnectivityState,
  type NetworkFailure,
  type NetworkVerdict,
  type OnlineState,
} from '@core'
import { OS_POLL_MS } from '@core/config'
import { BrowserWindow, net } from 'electron'
import type { ConnectivityDto } from '../ipc/api-types'
import { ConnectivityChannels } from '../ipc/channels'
import { checkReachable } from './reachability-check'

export type { ConnectivityDto }

type TimerHandle = { cancel(): void }

export type ConnectivityMonitorDeps = {
  now: () => number
  /** The OS signal. */
  isOnlineFn: () => boolean
  /** One reachability check (true = the internet is reachable). */
  checkFn: () => Promise<boolean>
  /** Repeating timer factory. */
  every: (ms: number, fn: () => void) => TimerHandle
  /** Sends the shown state to every window. */
  broadcast: (dto: ConnectivityDto) => void
}

export type ConnectivityMonitor = {
  start(): void
  stop(): void
  get(): ConnectivityDto
  /** The shown state is online. */
  isOnline(): boolean
  /** The full reducer state (spike / diagnostics). */
  state(): ConnectivityState
  resolveFailure(failure: NetworkFailure): Promise<NetworkVerdict>
  /** A request still without headers after 10 s: start the check now so its answer is ready at 15 s (R2). */
  startEarlyCheck(): void
}

const TICK_MS = 1_000

export function createConnectivityMonitor(deps: ConnectivityMonitorDeps): ConnectivityMonitor {
  let state = initialConnectivity(deps.now(), deps.isOnlineFn() ? 'online' : 'offline')
  let pollTimer: TimerHandle | null = null
  let tickTimer: TimerHandle | null = null
  let started = false
  /** The check in flight, shared by every caller and by the scheduled re-checks. */
  let inFlight: Promise<boolean> | null = null

  const dispatch = (event: ConnectivityEvent): void => {
    const out = reduceConnectivity(state, event, deps.now())
    state = out.state
    for (const effect of out.effects) {
      if (effect.type === 'broadcast') {
        try {
          deps.broadcast(connectivitySnapshot(state))
        } catch {
          // A window that went away must not stop the monitor.
        }
      } else {
        void runScheduledCheck()
      }
    }
    syncTicker()
  }

  const syncTicker = (): void => {
    if (!started) return
    const needs = connectivityNeedsTick(state)
    if (needs && !tickTimer) tickTimer = deps.every(TICK_MS, () => dispatch({ type: 'tick' }))
    else if (!needs && tickTimer) {
      tickTimer.cancel()
      tickTimer = null
    }
  }

  /** Runs one check, or joins the one in flight. */
  const check = (): Promise<boolean> => {
    if (inFlight) return inFlight
    // Never check while the OS itself says offline (FR-002).
    if (state.os === 'offline') return Promise.resolve(false)
    const p = deps
      .checkFn()
      .catch(() => false)
      .finally(() => {
        inFlight = null
      })
    inFlight = p
    return p
  }

  const runScheduledCheck = async (): Promise<void> => {
    const reachable = await check()
    dispatch({ type: reachable ? 'check-succeeded' : 'check-failed' })
  }

  const pollOs = (): void => {
    const os: OnlineState = deps.isOnlineFn() ? 'online' : 'offline'
    if (os !== state.os) dispatch({ type: 'os-changed', os })
  }

  return {
    start() {
      if (started) return
      started = true
      pollTimer = deps.every(OS_POLL_MS, pollOs)
      syncTicker()
    },
    stop() {
      started = false
      pollTimer?.cancel()
      pollTimer = null
      tickTimer?.cancel()
      tickTimer = null
    },
    get: () => connectivitySnapshot(state),
    isOnline: () => state.shown === 'online',
    state: () => state,
    async resolveFailure(failure) {
      if (!isConnectionFailureKind(failure.kind)) return verdictOf(failure, true)
      // The OS already says offline: no check needed (and none may run).
      if (state.os === 'offline' || !deps.isOnlineFn()) {
        pollOs()
        return verdictOf(failure, false)
      }
      const reachable = await check()
      if (reachable) {
        dispatch({ type: 'check-succeeded' })
        return verdictOf(failure, true)
      }
      dispatch({ type: 'operation-failed' })
      return verdictOf(failure, false)
    },
    startEarlyCheck() {
      void check()
    },
  }
}

// ---- the app's monitor ------------------------------------------------------------------------------------------

function broadcastToWindows(dto: ConnectivityDto): void {
  for (const win of BrowserWindow.getAllWindows()) {
    const wc = win.webContents
    if (!wc || wc.isDestroyed()) continue
    wc.send(ConnectivityChannels.changed, dto)
  }
}

function realDeps(): ConnectivityMonitorDeps {
  return {
    now: () => Date.now(),
    isOnlineFn: () => net.isOnline(),
    checkFn: () => checkReachable(),
    every: (ms, fn) => {
      const handle = setInterval(fn, ms)
      return { cancel: () => clearInterval(handle) }
    },
    broadcast: broadcastToWindows,
  }
}

let monitor: ConnectivityMonitor | null = null

function appMonitor(): ConnectivityMonitor {
  if (!monitor) monitor = createConnectivityMonitor(realDeps())
  return monitor
}

export function startConnectivityMonitor(): void {
  appMonitor().start()
}

export function stopConnectivityMonitor(): void {
  monitor?.stop()
}

export function getConnectivity(): ConnectivityDto {
  return appMonitor().get()
}

/** The SHOWN state is online. */
export function isOnline(): boolean {
  return appMonitor().isOnline()
}

export function resolveFailure(failure: NetworkFailure): Promise<NetworkVerdict> {
  return appMonitor().resolveFailure(failure)
}

export function startEarlyCheck(): void {
  appMonitor().startEarlyCheck()
}
