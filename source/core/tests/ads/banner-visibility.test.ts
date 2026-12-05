/** Spec 023 T008: whether the slot is reserved and whether a banner may show now (FR-006 – FR-010). */
import { describe, expect, it } from 'vitest'
import { bannerSlotReserved, bannerVisible, type BannerVisibilityInput } from '../../src/ads/banner-visibility.js'

describe('bannerSlotReserved', () => {
  it('needs availability, the threshold and a plan that allows a banner', () => {
    expect(bannerSlotReserved({ available: true, thresholdPassed: true, entitlement: 'free' })).toBe(true)
    expect(bannerSlotReserved({ available: false, thresholdPassed: true, entitlement: 'free' })).toBe(false)
    expect(bannerSlotReserved({ available: true, thresholdPassed: false, entitlement: 'free' })).toBe(false)
    expect(bannerSlotReserved({ available: true, thresholdPassed: true, entitlement: 'premium' })).toBe(false)
    expect(bannerSlotReserved({ available: true, thresholdPassed: true, entitlement: 'special' })).toBe(false)
  })
})

describe('bannerVisible', () => {
  const ok: BannerVisibilityInput = {
    reserved: true,
    canRequestAds: true,
    screen: 'libraryHub',
    selecting: false,
    layersOpen: 0,
    blockers: 0,
    opening: false,
  }

  it('is true on the three slot screens with nothing over them', () => {
    for (const screen of ['libraryHub', 'collectionsList', 'collectionPage'] as const) {
      expect(bannerVisible({ ...ok, screen })).toBe(true)
    }
  })

  it('is false on any other screen', () => {
    expect(bannerVisible({ ...ok, screen: 'other' })).toBe(false)
  })

  it('is false for each blocking flag', () => {
    expect(bannerVisible({ ...ok, reserved: false })).toBe(false)
    expect(bannerVisible({ ...ok, canRequestAds: false })).toBe(false)
    expect(bannerVisible({ ...ok, selecting: true })).toBe(false)
    expect(bannerVisible({ ...ok, layersOpen: 1 })).toBe(false)
    expect(bannerVisible({ ...ok, blockers: 2 })).toBe(false)
    expect(bannerVisible({ ...ok, opening: true })).toBe(false)
  })
})
