/**
 * The WebView side of the host service `purchases` (spec 025, contracts/purchase-port.md): typed calls and the host
 * event `purchases`. Every call answers a value, never throws: without a host channel purchases are unavailable.
 */
import type { HostBuyResult, HostOffer, HostPurchaseEvidence, PurchasesEvent } from '../host/purchases-types'
import type { HostClient } from './host-client'

let client: HostClient | null = null
let store: 'apple' | 'play' | null = null
const listeners = new Set<() => void>()
let unsubscribe: (() => void) | null = null

export function setPurchasesHost(next: HostClient | null, nextStore: 'apple' | 'play' | null = null): void {
  unsubscribe?.()
  unsubscribe = null
  client = next
  store = next ? nextStore : null
  if (next) {
    unsubscribe = next.onEvent('purchases', (payload) => {
      if ((payload as PurchasesEvent | null)?.kind !== 'changed') return
      for (const listener of [...listeners]) listener()
    })
  }
}

async function call<T>(method: string, args: unknown, fallback: T, timeoutMs?: number): Promise<T> {
  if (!client) return fallback
  try {
    return await client.call<T>('purchases', method, args, timeoutMs === undefined ? undefined : { timeoutMs })
  } catch {
    return fallback
  }
}

const UNAVAILABLE: HostPurchaseEvidence = { kind: 'unavailable' }

export const purchasesBridge = {
  store: () => store,
  status: (productIds: string[]) => call<HostPurchaseEvidence>('status', { productIds }, { kind: 'error' }, 30_000),
  offers: (productIds: string[]) =>
    call<{ ok: true; offers: HostOffer[] } | { ok: false; code: 'UNAVAILABLE' | 'STORE_ERROR' }>('offers', { productIds }, { ok: false, code: 'UNAVAILABLE' }, 30_000),
  // The store sheet waits for the buyer: no timeout.
  buy: (productIds: string[], productId: string) =>
    call<HostBuyResult>('buy', { productIds, productId }, { outcome: 'error', code: 'UNAVAILABLE', evidence: UNAVAILABLE }, 0),
  restore: (productIds: string[]) =>
    call<HostBuyResult>('restore', { productIds }, { outcome: 'error', code: 'UNAVAILABLE', evidence: UNAVAILABLE }, 0),
  manage: () => call<{ ok: boolean }>('manage', {}, { ok: false }, 0),
  onChanged(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
