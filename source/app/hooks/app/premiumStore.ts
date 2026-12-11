import { create } from 'zustand'
import {
  adsEntitlementFor,
  deriveEntitlement,
  featureAllowed,
  parseEntitlementRecord,
  planView,
  productsForStore,
  type Entitlement,
  type EntitlementRecord,
  type EntitlementState,
  type PlanView,
  type PremiumFeature,
  type PremiumPlan,
  type PremiumProduct,
  type StoreEvidence,
} from '@core'
import { features } from '@core/config'
import { purchases, type PurchaseEvidence, type PurchaseResult } from '../../platforms/purchases'

/**
 * Readmate Premium in the renderer (spec 025, `specs/025-in-app-purchases/plan.md`). The adapter
 * (`@app/platforms/purchases`) asks the store — StoreKit 2 / Play Billing on the phone, Main's store helper on the
 * computer — and answers plain evidence; THIS store derives the entitlement with the core rules
 * (`deriveEntitlement`), keeps the last verified record (30-day offline window) and is what every gate and the ads
 * read.
 *
 * The record lives in `readmate.premiumEntitlement.v1`: not an app setting (Reset App Settings never touches it,
 * FR-010) and never anything about books. While `features.inAppPurchasesEnabled` is `false` the state is `free` /
 * `feature_off` and `featureAllowed` gates nothing.
 */
export const PREMIUM_RECORD_KEY = 'readmate.premiumEntitlement.v1'
const FOREGROUND_EVENT = 'readmate:foreground'

export type PremiumActivity = 'idle' | 'checking' | 'buying' | 'restoring'

export type PremiumNotice =
  | { kind: 'purchased' }
  | { kind: 'pending' }
  | { kind: 'restored' }
  | { kind: 'nothing_to_restore' }
  | { kind: 'error'; code: string }
  | null

export interface PremiumStoreState {
  entitlement: EntitlementState
  /** Whether this build can sell at all (a store exists and its products are configured). */
  available: boolean
  plans: PlanView | null
  offersError: boolean
  activity: PremiumActivity
  notice: PremiumNotice
  start: () => void
  refresh: () => Promise<void>
  loadOffers: () => Promise<void>
  buy: (plan: PremiumPlan) => Promise<void>
  restore: () => Promise<void>
  manage: () => Promise<void>
  clearNotice: () => void
  /** Test / host hook: replace the derived state directly. */
  setEntitlement: (next: EntitlementState) => void
}

function readRecord(): EntitlementRecord | null {
  try {
    const raw = globalThis.localStorage?.getItem(PREMIUM_RECORD_KEY)
    return raw ? parseEntitlementRecord(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function saveRecord(record: EntitlementRecord): void {
  try {
    globalThis.localStorage?.setItem(PREMIUM_RECORD_KEY, JSON.stringify(record))
  } catch {
    // storage unavailable: the store is asked again next time
  }
}

function products(): readonly PremiumProduct[] {
  const store = purchases.store()
  if (!features.inAppPurchasesEnabled || store === null) return []
  return productsForStore(store)
}

function toCoreEvidence(e: PurchaseEvidence, list: readonly PremiumProduct[]): StoreEvidence {
  const planOf = (productId: string) => list.find((p) => p.storeProductId === productId)?.plan ?? null
  switch (e.kind) {
    case 'owned':
      return { kind: 'owned', store: e.store, plan: planOf(e.productId), inGrace: e.inGrace, expiresAt: e.expiresAt, acknowledged: e.acknowledged }
    case 'pending':
      return { kind: 'pending', store: e.store, plan: planOf(e.productId) }
    case 'none':
      return { kind: 'none', store: e.store }
    default:
      return e
  }
}

/** Initial state from the stored record alone, before the store answers (no store call on the start path). */
function initialEntitlement(): EntitlementState {
  return deriveEntitlement({ kind: 'error' }, readRecord(), Date.now(), features.inAppPurchasesEnabled).state
}

let started = false

export const usePremiumStore = create<PremiumStoreState>((set, get) => {
  function apply(evidence: PurchaseEvidence): void {
    const list = products()
    const derived = deriveEntitlement(toCoreEvidence(evidence, list), readRecord(), Date.now(), features.inAppPurchasesEnabled)
    saveRecord(derived.record)
    set({ entitlement: derived.state })
  }

  function ids(): string[] {
    return [...new Set(products().map((p) => p.storeProductId))]
  }

  function afterResult(result: PurchaseResult, mode: 'buy' | 'restore'): void {
    apply(result.evidence)
    let notice: PremiumNotice = null
    if (result.outcome === 'purchased') notice = { kind: 'purchased' }
    else if (result.outcome === 'pending') notice = { kind: 'pending' }
    else if (result.outcome === 'already_owned') notice = { kind: mode === 'restore' ? 'restored' : 'purchased' }
    else if (result.outcome === 'error') notice = { kind: 'error', code: result.code ?? 'STORE_ERROR' }
    else if (mode === 'restore') notice = { kind: 'nothing_to_restore' }
    set({ notice })
  }

  return {
    entitlement: initialEntitlement(),
    available: false,
    plans: null,
    offersError: false,
    activity: 'idle',
    notice: null,

    start() {
      if (started) return
      started = true
      if (!features.inAppPurchasesEnabled) return
      purchases.onChanged(() => void get().refresh())
      globalThis.addEventListener?.(FOREGROUND_EVENT, () => void get().refresh())
      globalThis.addEventListener?.('online', () => void get().refresh())
      // After the first paint: the entitlement is already known from the record.
      setTimeout(() => void get().refresh(), 0)
    },

    async refresh() {
      const list = ids()
      if (list.length === 0) {
        set({ available: false })
        apply({ kind: 'unavailable' })
        return
      }
      if (get().activity === 'idle') set({ activity: 'checking' })
      try {
        const evidence = await purchases.status(list)
        set({ available: evidence.kind !== 'unavailable' })
        apply(evidence)
      } finally {
        if (get().activity === 'checking') set({ activity: 'idle' })
      }
    },

    async loadOffers() {
      const list = products()
      if (list.length === 0) {
        set({ plans: null, offersError: true })
        return
      }
      const answer = await purchases.offers(ids())
      if (!answer.ok) {
        set({ plans: null, offersError: true })
        return
      }
      const offers = answer.offers.flatMap((o) => {
        const product = list.find((p) => p.storeProductId === o.productId)
        if (!product || o.period === 'other') return []
        return [{ plan: product.plan, period: o.period, formattedPrice: o.formattedPrice, priceMicros: o.priceMicros, currency: o.currency }]
      })
      const view = planView(offers)
      set({ plans: view.offers.length > 0 ? view : null, offersError: view.offers.length === 0 })
    },

    async buy(plan) {
      if (get().activity === 'buying' || get().activity === 'restoring') return
      const product = products().find((p) => p.plan === plan)
      if (!product) return
      set({ activity: 'buying', notice: null })
      try {
        afterResult(await purchases.buy(ids(), product.storeProductId), 'buy')
      } finally {
        set({ activity: 'idle' })
      }
    },

    async restore() {
      if (get().activity === 'buying' || get().activity === 'restoring') return
      set({ activity: 'restoring', notice: null })
      try {
        afterResult(await purchases.restore(ids()), 'restore')
      } finally {
        set({ activity: 'idle' })
      }
    },

    async manage() {
      await purchases.manage()
    },

    clearNotice: () => set({ notice: null }),
    setEntitlement: (next) => set({ entitlement: next }),
  }
})

/** Whether a premium feature may be used now (FR-012; nothing is gated while purchases are off). */
export function isPremiumFeatureAllowed(feature: PremiumFeature): boolean {
  return featureAllowed(feature, usePremiumStore.getState().entitlement.state, features.inAppPurchasesEnabled)
}

/** The ads plan for the current Premium state (spec 025 research R9). */
export function currentAdsEntitlement(): Entitlement {
  return adsEntitlementFor(usePremiumStore.getState().entitlement.state)
}
