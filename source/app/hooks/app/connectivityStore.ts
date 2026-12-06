import { create } from 'zustand'
import { connectivityApi, type Connectivity } from '../../bridge'

/**
 * Spec 021 (contracts/connectivity-ipc.md): the renderer's MIRROR of the connectivity state Main owns. It never decides
 * by itself: it is seeded once from `connectivity:get` and follows `connectivity:changed`. The phone has no
 * connectivity group, so there it stays online (research R13).
 *
 * Module-level (outside React) so stores such as the import queue can read it with `getIsOnline()`.
 */
type ConnectivityStoreState = {
  state: Connectivity['state']
  reason: Connectivity['reason']
  since: number
  /** True once Main answered (or the host has no connectivity group). */
  known: boolean
}

export const useConnectivityStore = create<ConnectivityStoreState>()(() => ({
  state: 'online',
  reason: null,
  since: 0,
  known: false,
}))

function apply(dto: Connectivity): void {
  useConnectivityStore.setState({ state: dto.state, reason: dto.reason, since: dto.since, known: true })
}

let started = false
let stopListening: (() => void) | null = null

/** Seeds the mirror and follows Main's changes for the whole app session. Safe to call more than once. */
export async function startConnectivity(): Promise<void> {
  if (started) return
  started = true
  // Subscribe first, so a change that happens while `get` is in flight is not lost.
  let changedMeanwhile = false
  stopListening = connectivityApi.onChanged((dto) => {
    changedMeanwhile = true
    apply(dto)
  })
  try {
    const now = await connectivityApi.get()
    if (!changedMeanwhile) apply(now)
  } catch {
    // Main could not answer: stay online (nothing is refused because of a state we do not know).
    useConnectivityStore.setState({ known: true })
  }
}

/** Test / spike seam: forget the subscription so `startConnectivity()` can run again. */
export function resetConnectivityForTests(): void {
  stopListening?.()
  stopListening = null
  started = false
  useConnectivityStore.setState({ state: 'online', reason: null, since: 0, known: false })
}

export function useIsOnline(): boolean {
  return useConnectivityStore((s) => s.state === 'online')
}

export function getIsOnline(): boolean {
  return useConnectivityStore.getState().state === 'online'
}
