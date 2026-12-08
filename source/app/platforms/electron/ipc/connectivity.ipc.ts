/**
 * Spec 021 (contracts/connectivity-ipc.md): `connectivity:*`. Main owns the state; the renderer reads it and reports
 * the failures of its own network operations (the cloud file list). A report never flips the state by itself: it only
 * starts the reachability check, and at most one check is started every 5 s — a report inside that window gets the
 * verdict of the check already started. The answer carries the verdict, so the caller can tell "offline" (the app
 * shows it) from "only this server is not answering" (the caller says it, FR-005).
 */
import { ipcMain } from 'electron'
import type { NetworkVerdict } from '@core'
import { getConnectivity, resolveFailure } from '../network/connectivity-monitor'
import type { ConnectivityDto, ConnectivityFailureKindDto, ConnectivityReportResultDto } from './api-types'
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
  let lastVerdict: Promise<ConnectivityReportResultDto['verdict']> = Promise.resolve(undefined)

  ipcMain.handle(ConnectivityChannels.get, (): ConnectivityDto => getConnectivity())

  ipcMain.handle(
    ConnectivityChannels.reportFailure,
    async (_event, input: unknown): Promise<ConnectivityReportResultDto> => {
      const kind = reportKindFrom(input)
      if (!kind) return { ok: false }
      const at = now()
      if (at - lastReportAt >= REPORT_MIN_INTERVAL_MS) {
        lastReportAt = at
        lastVerdict = resolveFailure({ kind, started: false }).then(reportVerdictOf, () => undefined)
      }
      const verdict = await lastVerdict
      return verdict ? { ok: true, verdict } : { ok: true }
    },
  )
}

/** The part of a verdict the renderer needs: offline, or this server only. */
export function reportVerdictOf(verdict: NetworkVerdict): ConnectivityReportResultDto['verdict'] {
  if (verdict.kind === 'offline') return 'offline'
  if (verdict.kind === 'refused') return 'server_unreachable'
  return undefined
}
