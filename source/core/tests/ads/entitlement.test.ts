/** Spec 023 T007: the plan and what it allows (data-model.md "Entitlement"). */
import { describe, expect, it } from 'vitest'
import { ENTITLEMENT_ALLOWS, currentEntitlement, entitlementAllows } from '../../src/ads/entitlement.js'

describe('entitlement', () => {
  it('is free in this release', () => {
    expect(currentEntitlement()).toBe('free')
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
