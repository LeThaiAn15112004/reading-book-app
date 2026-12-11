/** Spec 023 T007: the plan and what it allows (data-model.md "Entitlement"). */
import { describe, expect, it } from 'vitest'
import { ENTITLEMENT_ALLOWS, adsEntitlementFor, entitlementAllows } from '../../src/ads/entitlement.js'

describe('entitlement', () => {
  it('is free in this release', () => {
    expect(adsEntitlementFor('free')).toBe('free')
    expect(adsEntitlementFor('pending')).toBe('free')
    expect(adsEntitlementFor('premium')).toBe('premium')
    expect(adsEntitlementFor('grace')).toBe('premium')
  })

  it('matches the table of data-model.md', () => {
    expect(ENTITLEMENT_ALLOWS).toEqual({
      free: { banner: true, interstitial: true, consent: true },
      premium: { banner: false, interstitial: false, consent: true },
      special: { banner: false, interstitial: false, consent: false },
    })
    expect(entitlementAllows('premium').banner).toBe(false)
  })
})
