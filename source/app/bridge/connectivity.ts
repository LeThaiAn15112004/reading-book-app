/**
 * Spec 021 (contracts/connectivity-ipc.md): typed wrappers for `connectivity:*` via `api`.
 *
 * The group is optional: the phone has none (research R13), so without it the app is treated as online and nothing
 * changes on that host.
 */
import { api } from '../platforms/api'
import type {
  ConnectivityDto,
  ConnectivityFailureKindDto,
  ConnectivityReportResultDto,
} from '../platforms/electron/ipc/api-types'

export type Connectivity = ConnectivityDto
export type ConnectivityFailureKind = ConnectivityFailureKindDto
export type ConnectivityReportResult = ConnectivityReportResultDto

const ALWAYS_ONLINE: Connectivity = { state: 'online', reason: null, since: 0 }

export const connectivityApi = {
  get: async (): Promise<Connectivity> => {
    const group = api.connectivity
    if (!group) return ALWAYS_ONLINE
    return group.get()
  },
  onChanged: (handler: (dto: Connectivity) => void): (() => void) => {
    const group = api.connectivity
    if (!group) return () => {}
    return group.onChanged(handler)
  },
  reportFailure: async (kind: ConnectivityFailureKind): Promise<ConnectivityReportResult> => {
    const group = api.connectivity
    if (!group) return { ok: false }
    return group.reportFailure(kind)
  },
}
