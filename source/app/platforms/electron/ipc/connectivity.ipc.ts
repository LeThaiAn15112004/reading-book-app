/**
 * Spec 021 (contracts/connectivity-ipc.md): `connectivity:*`. Main owns the state; the renderer reads it and reports
 * the failures of its own network operations (the cloud file list). A report never flips the state by itself: it only
 * starts the reachability check, and at most one report is accepted every 5 s.
 */
import { ipcMain } from 'electron'
import { getConnectivity, resolveFailure } from '../network/connectivity-monitor'
import type { ConnectivityDto, ConnectivityFailureKindDto } from './api-types'
import { ConnectivityChannels } from './channels'

const REPORT_KINDS: ReadonlySet<string> = new Set<ConnectivityFailureKindDto>([
  'no-response',
  'connection-lost',
  'unreachable',
])

/** At most one accepted report per this many ms. */
export const REPORT_MIN_INTERVAL_MS = 5_000

/** The kind of an untrusted `{ kind }` input, or null. */
export function reportKindFrom(input: unknown): ConnectivityFailureKindDto | null {
  if (typeof input !== 'object' || input === null) return null
  const kind = (input as { kind?: unknown }).kind
  return typeof kind === 'string' && REPORT_KINDS.has(kind) ? (kind as ConnectivityFailureKindDto) : null
}

export function registerConnectivityIpc(now: () => number = Date.now): void {
  ipcMain.removeHandler(ConnectivityChannels.get)
  ipcMain.removeHandler(ConnectivityChannels.reportFailure)

  let lastReportAt = Number.NEGATIVE_INFINITY

  ipcMain.handle(ConnectivityChannels.get, (): ConnectivityDto => getConnectivity())

  ipcMain.handle(ConnectivityChannels.reportFailure, (_event, input: unknown): { ok: boolean } => {
    const kind = reportKindFrom(input)
    if (!kind) return { ok: false }
    const at = now()
    if (at - lastReportAt < REPORT_MIN_INTERVAL_MS) return { ok: true }
    lastReportAt = at
    void resolveFailure({ kind, started: false }).catch(() => {})
    return { ok: true }
  })
}
