/**
 * Spec 023 (FR-019, data-model.md "Entitlement"): what a user's plan allows. Only `free` exists in this release; the
 * other two are here so the rules already read the plan and a later paid plan needs no change to them.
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

/** The current user's plan: `free` in this release. */
export function currentEntitlement(): Entitlement {
  return 'free'
}

export function entitlementAllows(entitlement: Entitlement): EntitlementAllows {
  return ENTITLEMENT_ALLOWS[entitlement]
}
