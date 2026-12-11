/** Spec 025 T012: catalogue (incl. SC-007 parity), plan view, prompt placement, products. */
import { describe, expect, it } from 'vitest'
import { PREMIUM_FEATURES, clampReadAloudRate, featureAllowed } from '../../src/premium/catalogue.js'
import { planView, type PlanOffer } from '../../src/premium/plans.js'
import { AFTER_INTERSTITIAL_COOLDOWN_MS, canShowPrompt, type PromptContext } from '../../src/premium/prompt-placement.js'
import { productsForStore } from '../../src/config/premium-products.js'
import type { PremiumState } from '../../src/premium/types.js'

describe('featureAllowed (SC-007: one table for both hosts)', () => {
  const table: Array<[PremiumState, boolean]> = [['free', false], ['pending', false], ['premium', true], ['grace', true]]
  it.each(table)('%s → %s for every feature', (state, allowed) => {
    for (const f of PREMIUM_FEATURES) expect(featureAllowed(f, state, true)).toBe(allowed)
  })
  it('flag off → nothing gated', () => {
    for (const f of PREMIUM_FEATURES) expect(featureAllowed(f, 'free', false)).toBe(true)
  })
  it('Read Aloud rate clamped to 0.75–1.5 for free only', () => {
    expect(clampReadAloudRate(3, 'free', true)).toBe(1.5)
    expect(clampReadAloudRate(0.5, 'free', true)).toBe(0.75)
    expect(clampReadAloudRate(3, 'premium', true)).toBe(3)
    expect(clampReadAloudRate(3, 'free', false)).toBe(3)
  })
})

describe('planView', () => {
  const m: PlanOffer = { plan: 'monthly', period: 'P1M', formattedPrice: '$2.99', priceMicros: 2_990_000, currency: 'USD' }
  const y: PlanOffer = { plan: 'yearly', period: 'P1Y', formattedPrice: '$19.99', priceMicros: 19_990_000, currency: 'USD' }
  it('yearly first and preselected, saving 44%', () => {
    expect(planView([m, y])).toEqual({ offers: [y, m], preselected: 'yearly', yearlySavingPercent: 44 })
  })
  it('drops offers whose period does not match the plan', () => {
    expect(planView([m, { ...y, period: 'P1M' }]).offers).toEqual([m])
  })
  it('no saving across currencies', () => {
    expect(planView([m, { ...y, currency: 'VND' }]).yearlySavingPercent).toBeNull()
  })
})

describe('canShowPrompt', () => {
  const base: PromptContext = {
    featureOn: true, storeAvailable: true, hasPremium: false, opening: false, reading: false, thresholdPassed: true,
    now: 1_000_000_000_000, lastAfterInterstitialPromptAt: null,
  }
  it('nothing while purchases are off or unavailable', () => {
    expect(canShowPrompt('settings', { ...base, featureOn: false })).toBe(false)
    expect(canShowPrompt('gate', { ...base, storeAvailable: false })).toBe(false)
  })
  it('user entry points always allowed', () => {
    expect(canShowPrompt('gate', { ...base, reading: true, thresholdPassed: false })).toBe(true)
  })
  it('app-offered prompts never while opening / reading / before threshold / for premium', () => {
    for (const patch of [{ opening: true }, { reading: true }, { thresholdPassed: false }, { hasPremium: true }]) {
      expect(canShowPrompt('removeAdsLink', { ...base, ...patch })).toBe(false)
      expect(canShowPrompt('afterInterstitial', { ...base, ...patch })).toBe(false)
    }
  })
  it('after-interstitial line at most once per 7 days', () => {
    expect(canShowPrompt('afterInterstitial', { ...base, lastAfterInterstitialPromptAt: base.now - AFTER_INTERSTITIAL_COOLDOWN_MS + 1 })).toBe(false)
    expect(canShowPrompt('afterInterstitial', { ...base, lastAfterInterstitialPromptAt: base.now - AFTER_INTERSTITIAL_COOLDOWN_MS })).toBe(true)
    expect(canShowPrompt('afterInterstitial', { ...base, lastAfterInterstitialPromptAt: base.now + 1000 })).toBe(false)
  })
})

describe('productsForStore', () => {
  it('a store with a placeholder id has no products', () => {
    expect(productsForStore('microsoft')).toEqual([])
    expect(productsForStore('play').map((p) => p.plan)).toEqual(['monthly', 'yearly'])
  })
})
