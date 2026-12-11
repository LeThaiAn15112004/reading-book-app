/**
 * Spec 023 (FR-019, data-model.md "Entitlement"): what a user's plan allows. Spec 025 maps Readmate Premium onto it
 * through `adsEntitlementFor`.
 */
export type Entitlement = 'free' | 'premium' | 'special'

export interface EntitlementAllows {
  banner: boolean
  interstitial: boolean
  /** Whether the consent form / tracking prompt may be asked at all. */
  consent: boolean
}

export const ENTITLEMENT_ALLOWS: Readonly<Record<Entitlement, Readonly<EntitlementAllows>>> = Object.freeze({
  free: Object.freeze({ banner: true, interstitial: true, consent: true }),
  premium: Object.freeze({ banner: false, interstitial: false, consent: true }),
  special: Object.freeze({ banner: false, interstitial: false, consent: false }),
})

/**
 * Spec 025 research R9: the ads plan for a Readmate Premium state — `premium` / `grace` hide every ad, `free` / `pending`
 * keep them. (`special` stays unused.)
 */
export function adsEntitlementFor(premium: 'free' | 'pending' | 'premium' | 'grace'): Entitlement {
  return premium === 'premium' || premium === 'grace' ? 'premium' : 'free'
}

export function entitlementAllows(entitlement: Entitlement): EntitlementAllows {
  return ENTITLEMENT_ALLOWS[entitlement]
}
