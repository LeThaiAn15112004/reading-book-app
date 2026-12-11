/**
 * Spec 025 (contracts/store-products.md): the products Readmate Premium is sold as. One tier, two auto-renewing plans.
 * A `storeProductId` of `"xxx"` (or empty) is a placeholder: that store reports purchases `unavailable`.
 */
export type PremiumPlan = 'monthly' | 'yearly'
export type PremiumStore = 'play' | 'microsoft' | 'apple'

export interface PremiumProduct {
  readonly store: PremiumStore
  readonly plan: PremiumPlan
  /** Play: the subscription id; the plan is the base plan id. Microsoft: add-on Store ID. Apple: product id. */
  readonly storeProductId: string
  /** Play only: the base plan id inside `storeProductId`. */
  readonly basePlanId?: string
  readonly period: 'P1M' | 'P1Y'
}

export const PREMIUM_PRODUCTS: readonly PremiumProduct[] = Object.freeze([
  { store: 'play', plan: 'monthly', storeProductId: 'readmate.android.premium', basePlanId: 'monthly', period: 'P1M' },
  { store: 'play', plan: 'yearly', storeProductId: 'readmate.android.premium', basePlanId: 'yearly', period: 'P1Y' },
  { store: 'microsoft', plan: 'monthly', storeProductId: 'xxx' /* readmate_windows_premium_monthly once created */, period: 'P1M' },
  { store: 'microsoft', plan: 'yearly', storeProductId: 'xxx' /* readmate_windows_premium_yearly once created */, period: 'P1Y' },
  { store: 'apple', plan: 'monthly', storeProductId: 'readmate.apple.monthly.ios', period: 'P1M' },
  { store: 'apple', plan: 'yearly', storeProductId: 'readmate.apple.yearly.ios', period: 'P1Y' },
] as const)

export function isPlaceholderProductId(id: string): boolean {
  const v = id.trim()
  return v === '' || v === 'xxx'
}

/** The store's products, or `[]` when any of them is still a placeholder (the store is then unavailable). */
export function productsForStore(store: PremiumStore): readonly PremiumProduct[] {
  const list = PREMIUM_PRODUCTS.filter((p) => p.store === store)
  return list.some((p) => isPlaceholderProductId(p.storeProductId)) ? [] : list
}
