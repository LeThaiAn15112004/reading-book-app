/**
 * Platform adapter `purchases`, Desktop renderer (spec 025): Main's `purchases:*` IPC through `api.purchases`. A build
 * without the group (direct download, dev, mini-player window) sells nowhere: every call answers "unavailable".
 */
import { api } from './api'
import type { PurchasesAdapter } from './purchases-types'

export type { PurchaseErrorCode, PurchaseEvidence, PurchaseOffer, PurchaseResult, PurchasesAdapter } from './purchases-types'

let store: 'apple' | 'microsoft' | null = null
void api.purchases?.store().then(
  (s) => {
    store = s
  },
  () => {},
)

export const purchases: PurchasesAdapter = {
  store: () => store,
  status: async (ids) => (api.purchases ? api.purchases.status(ids) : { kind: 'unavailable' }),
  offers: async (ids) => (api.purchases ? api.purchases.offers(ids) : { ok: false, code: 'UNAVAILABLE' }),
  buy: async (ids, id) =>
    api.purchases ? api.purchases.buy(ids, id) : { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } },
  restore: async (ids) =>
    api.purchases ? api.purchases.restore(ids) : { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } },
  manage: async () => (api.purchases ? api.purchases.manage() : { ok: false }),
  onChanged: (listener) => api.purchases?.onChanged(listener) ?? (() => {}),
}
