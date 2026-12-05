/** Spec 023 T005: `resolveAdPolicy` — defaults, ranges, wrong types, fixed fields, never throws (data-model.md). */
import { describe, expect, it } from 'vitest'
import { DEFAULT_AD_POLICY } from '../../src/config/ads.js'
import { resolveAdPolicy } from '../../src/ads/ad-policy.js'

const MIN = 60_000

describe('resolveAdPolicy', () => {
  it('empty or missing input → the defaults', () => {
    expect(resolveAdPolicy()).toEqual(DEFAULT_AD_POLICY)
    expect(resolveAdPolicy(undefined)).toEqual(DEFAULT_AD_POLICY)
    expect(resolveAdPolicy(null)).toEqual(DEFAULT_AD_POLICY)
    expect(resolveAdPolicy({})).toEqual(DEFAULT_AD_POLICY)
    expect(resolveAdPolicy([])).toEqual(DEFAULT_AD_POLICY)
    expect(resolveAdPolicy('x')).toEqual(DEFAULT_AD_POLICY)
  })

  it('has the documented defaults', () => {
    expect(DEFAULT_AD_POLICY).toEqual({
      thresholdUsedDays: 3,
      thresholdElapsedDays: 3,
      interstitialWaitDays: 7,
      interstitialMinGapForegroundMs: 20 * MIN,
      interstitialMaxPerDay: 4,
      naturalBreakMinForegroundMs: 5 * MIN,
      retryFirstMs: 60_000,
      retryMaxMs: 30 * MIN,
      bannerWidthDp: 320,
      bannerHeightDp: 50,
      slotGapDp: 8,
    })
  })

  const cases: [string, number, number, number, number][] = [
    // field, min, max, below, above
    ['thresholdUsedDays', 1, 30, 0, 31],
    ['thresholdElapsedDays', 0, 30, -1, 31],
    ['interstitialWaitDays', 0, 60, -1, 61],
    ['interstitialMinGapForegroundMs', 5 * MIN, 240 * MIN, 5 * MIN - 1, 240 * MIN + 1],
    ['interstitialMaxPerDay', 0, 20, -1, 21],
    ['naturalBreakMinForegroundMs', 1 * MIN, 60 * MIN, MIN - 1, 60 * MIN + 1],
    ['retryFirstMs', 30_000, 10 * MIN, 29_999, 10 * MIN + 1],
    ['retryMaxMs', 1 * MIN, 120 * MIN, MIN - 1, 120 * MIN + 1],
  ]

  for (const [field, min, max, below, above] of cases) {
    it(`${field}: accepted inside [${min}, ${max}], default outside`, () => {
      const def = (DEFAULT_AD_POLICY as unknown as Record<string, number>)[field]
      expect((resolveAdPolicy({ [field]: min }) as unknown as Record<string, number>)[field]).toBe(min)
      expect((resolveAdPolicy({ [field]: max }) as unknown as Record<string, number>)[field]).toBe(max)
      expect((resolveAdPolicy({ [field]: below }) as unknown as Record<string, number>)[field]).toBe(def)
      expect((resolveAdPolicy({ [field]: above }) as unknown as Record<string, number>)[field]).toBe(def)
      for (const wrong of [String(min), null, true, Number.NaN, Number.POSITIVE_INFINITY, {}]) {
        expect((resolveAdPolicy({ [field]: wrong }) as unknown as Record<string, number>)[field]).toBe(def)
      }
    })
  }

  it('days and counts must be whole numbers', () => {
    expect(resolveAdPolicy({ thresholdUsedDays: 1.5 }).thresholdUsedDays).toBe(3)
    expect(resolveAdPolicy({ interstitialMaxPerDay: 2.5 }).interstitialMaxPerDay).toBe(4)
  })

  it('keeps valid fields when others are invalid', () => {
    const p = resolveAdPolicy({ thresholdUsedDays: 1, thresholdElapsedDays: 99, interstitialWaitDays: 0 })
    expect(p.thresholdUsedDays).toBe(1)
    expect(p.thresholdElapsedDays).toBe(3)
    expect(p.interstitialWaitDays).toBe(0)
  })

  it('the banner size and the slot gap are never overridable', () => {
    const p = resolveAdPolicy({ bannerWidthDp: 300, bannerHeightDp: 90, slotGapDp: 0 })
    expect(p.bannerWidthDp).toBe(320)
    expect(p.bannerHeightDp).toBe(50)
    expect(p.slotGapDp).toBe(8)
  })

  it('never throws, and never returns the frozen default object itself', () => {
    const hostile = Object.defineProperty({}, 'thresholdUsedDays', {
      get() {
        return 2
      },
      enumerable: true,
    })
    expect(() => resolveAdPolicy(hostile)).not.toThrow()
    const p = resolveAdPolicy()
    expect(p).not.toBe(DEFAULT_AD_POLICY)
    p.thresholdUsedDays = 9
    expect(DEFAULT_AD_POLICY.thresholdUsedDays).toBe(3)
  })
})
