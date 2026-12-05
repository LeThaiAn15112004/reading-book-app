/**
 * Spec 023 T006 + T046: the usage record — days used, the clock-backwards guard, foreground time, the threshold
 * (FR-017), banners started (FR-018), the slot hint, parsing (only ever delays ads) and whole-scenario tables.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_AD_POLICY } from '../../src/config/ads.js'
import {
  addForegroundTime,
  createUsageRecord,
  daysBetween,
  markBannersStarted,
  onForeground,
  onInterstitialShown,
  parseUsageRecord,
  serializeUsageRecord,
  setSlotReservedHint,
  thresholdPassed,
  type AdUsageRecord,
} from '../../src/ads/usage-record.js'

const DAY = 86_400_000
const T0 = Date.UTC(2026, 11, 1, 9) // 2026-12-01 09:00 (the tests pass local days explicitly)
const day = (n: number) => {
  const d = new Date(Date.UTC(2026, 11, 1 + n))
  return d.toISOString().slice(0, 10)
}
const at = (n: number, hours = 0) => T0 + n * DAY + hours * 3_600_000

/** Foreground on day `n` at hour offset `hours`. */
const fg = (r: AdUsageRecord, n: number, hours = 0) => onForeground(r, at(n, hours), day(n))

describe('days', () => {
  it('daysBetween counts whole calendar days', () => {
    expect(daysBetween('2026-12-01', '2026-12-04')).toBe(3)
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2026-12-04', '2026-12-01')).toBe(-3)
  })
})

describe('createUsageRecord / onForeground', () => {
  it('starts with one used day', () => {
    const r = createUsageRecord(at(0), day(0))
    expect(r).toMatchObject({ v: 1, firstLaunchDay: day(0), usedDayCount: 1, lastUsedDay: day(0), maxSeenAt: at(0) })
    expect(r.bannersStartedDay).toBeNull()
    expect(r.slotReservedHint).toBe(false)
  })

  it('counts one day per distinct local day', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 0, 2)
    r = fg(r, 0, 5)
    expect(r.usedDayCount).toBe(1)
    r = fg(r, 1)
    r = fg(r, 1, 3)
    expect(r.usedDayCount).toBe(2)
    r = fg(r, 5)
    expect(r.usedDayCount).toBe(3)
    expect(r.lastUsedDay).toBe(day(5))
    expect(r.maxSeenAt).toBe(at(5))
  })

  it('a clock moved back changes nothing', () => {
    const r = fg(fg(createUsageRecord(at(0), day(0)), 1), 2)
    const back = onForeground(r, at(-10), day(-10))
    expect(back).toBe(r)
    // Even a "new" day reported with an older clock is not counted.
    const sameInstantBack = onForeground(r, at(2) - 1, day(3))
    expect(sameInstantBack).toBe(r)
  })

  it('returns the same object when nothing changed', () => {
    const r = createUsageRecord(at(0), day(0))
    expect(onForeground(r, at(0), day(0))).toBe(r)
  })
})

describe('addForegroundTime', () => {
  it('adds, clamped to 0 … 60 s per tick', () => {
    let r = createUsageRecord(at(0), day(0))
    r = addForegroundTime(r, 30_000)
    expect(r.foregroundMs).toBe(30_000)
    r = addForegroundTime(r, 10 * 60_000)
    expect(r.foregroundMs).toBe(90_000)
    const same = addForegroundTime(r, -5)
    expect(same).toBe(r)
    expect(addForegroundTime(r, Number.NaN)).toBe(r)
  })
})

describe('thresholdPassed', () => {
  const p = DEFAULT_AD_POLICY

  it('3 used days AND 3 elapsed days', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    r = fg(r, 2)
    expect(r.usedDayCount).toBe(3)
    expect(thresholdPassed(r, p, day(2))).toBe(false)
    expect(thresholdPassed(r, p, day(3))).toBe(true)
  })

  it('a clock moved back does not shorten the elapsed days', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    r = onForeground(r, at(-5), day(-5))
    expect(thresholdPassed(r, p, day(-5))).toBe(false) // only 2 used days, nothing counted on the way back
    r = fg(r, 4)
    expect(r.usedDayCount).toBe(3)
    // Measured to the latest day seen, not to the (earlier) reported today.
    expect(thresholdPassed(r, p, day(-2))).toBe(true)
  })

  it('a clock moved back then forward counts only real new days', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    r = onForeground(r, at(-3), day(-3))
    r = onForeground(r, at(-2), day(-2))
    expect(r.usedDayCount).toBe(2)
    r = fg(r, 1, 5)
    expect(r.usedDayCount).toBe(2)
    r = fg(r, 2)
    expect(r.usedDayCount).toBe(3)
  })
})

describe('markBannersStarted / setSlotReservedHint / onInterstitialShown', () => {
  it('sets the banner start day once', () => {
    const r = createUsageRecord(at(0), day(0))
    const a = markBannersStarted(r, day(4))
    expect(a.bannersStartedDay).toBe(day(4))
    expect(markBannersStarted(a, day(6))).toBe(a)
  })

  it('stores the slot hint', () => {
    const r = createUsageRecord(at(0), day(0))
    const a = setSlotReservedHint(r, true)
    expect(a.slotReservedHint).toBe(true)
    expect(setSlotReservedHint(a, true)).toBe(a)
    expect(setSlotReservedHint(a, false).slotReservedHint).toBe(false)
  })

  it('counts interstitials per local day and restarts the gap', () => {
    let r = addForegroundTime(createUsageRecord(at(0), day(0)), 40_000)
    r = onInterstitialShown(r, day(0))
    expect(r).toMatchObject({ interstitialDay: day(0), interstitialsToday: 1, lastInterstitialAtForegroundMs: 40_000 })
    r = onInterstitialShown(r, day(0))
    expect(r.interstitialsToday).toBe(2)
    r = onInterstitialShown(r, day(1))
    expect(r).toMatchObject({ interstitialDay: day(1), interstitialsToday: 1 })
  })
})

describe('parseUsageRecord / serializeUsageRecord', () => {
  it('round-trips', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    r = markBannersStarted(addForegroundTime(r, 50_000), day(1))
    r = setSlotReservedHint(onInterstitialShown(r, day(1)), true)
    expect(parseUsageRecord(serializeUsageRecord(r), at(2), day(2))).toEqual(r)
    expect(parseUsageRecord(JSON.parse(serializeUsageRecord(r)), at(2), day(2))).toEqual(r)
  })

  it('missing, unreadable or unknown version → a fresh record created now', () => {
    for (const raw of [null, undefined, '', '{', '[]', 42, { v: 2, usedDayCount: 30 }]) {
      expect(parseUsageRecord(raw, at(3), day(3))).toEqual(createUsageRecord(at(3), day(3)))
    }
  })

  it('slotReservedHint defaults to false', () => {
    const r = parseUsageRecord({ v: 1, firstLaunchDay: day(0), usedDayCount: 2, lastUsedDay: day(1), maxSeenAt: at(1) }, at(2), day(2))
    expect(r.slotReservedHint).toBe(false)
    expect(r.usedDayCount).toBe(2)
  })

  it('damaged fields fall back to the value that only delays ads', () => {
    const r = parseUsageRecord(
      {
        v: 1,
        firstLaunchDay: 'yesterday',
        usedDayCount: -4,
        lastUsedDay: 12,
        maxSeenAt: -1,
        bannersStartedDay: '2026-02-30',
        foregroundMs: 'lots',
        lastInterstitialAtForegroundMs: -9,
        interstitialDay: day(3),
        interstitialsToday: 'x',
        slotReservedHint: 'yes',
      },
      at(3),
      day(3),
    )
    expect(r.firstLaunchDay).toBe(day(3)) // today: the elapsed days restart
    expect(r.usedDayCount).toBe(1)
    expect(r.lastUsedDay).toBe(day(3)) // today's foreground is not counted again
    expect(r.maxSeenAt).toBe(at(3))
    expect(r.bannersStartedDay).toBeNull() // the FR-018 wait has not started
    expect(r.foregroundMs).toBe(0)
    expect(r.lastInterstitialAtForegroundMs).toBe(0) // as if one had just closed
    expect(r.interstitialsToday).toBeGreaterThanOrEqual(20) // today's cap is reached
    expect(r.slotReservedHint).toBe(false)
    expect(thresholdPassed(r, DEFAULT_AD_POLICY, day(3))).toBe(false)
  })

  it('a last interstitial after the total foreground time → the gap starts again', () => {
    const r = parseUsageRecord(
      { v: 1, firstLaunchDay: day(0), usedDayCount: 4, lastUsedDay: day(3), maxSeenAt: at(3), foregroundMs: 1_000, lastInterstitialAtForegroundMs: 5_000 },
      at(3),
      day(3),
    )
    expect(r.lastInterstitialAtForegroundMs).toBe(1_000)
  })
})

describe('T046 whole scenarios (real policy 3 / 3)', () => {
  const p = DEFAULT_AD_POLICY

  it('fresh install, 2 days used, 5 days elapsed → not passed', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 5)
    expect(r.usedDayCount).toBe(2)
    expect(thresholdPassed(r, p, day(5))).toBe(false)
  })

  it('3 days used on 3 consecutive days → passes on day 4 local, not on day 3', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    r = fg(r, 2)
    expect(thresholdPassed(r, p, day(2))).toBe(false)
    r = fg(r, 3)
    expect(thresholdPassed(r, p, day(3))).toBe(true)
  })

  it('clock moved back by 10 days after day 2 → used days unchanged and still not passed', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    const before = r.usedDayCount
    r = onForeground(r, at(-9), day(-9))
    r = onForeground(r, at(-8), day(-8))
    expect(r.usedDayCount).toBe(before)
    expect(thresholdPassed(r, p, day(-8))).toBe(false)
  })

  it('clock moved forward then back → nothing is shortened afterwards', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(r, 1)
    const forward = fg(r, 1, 1)
    const back = onForeground(forward, at(0, 1), day(0))
    expect(back).toBe(forward)
    expect(back.usedDayCount).toBe(2)
    expect(thresholdPassed(back, p, day(0))).toBe(false)
  })

  it('storage cleared → starts again (only delays)', () => {
    let r = createUsageRecord(at(0), day(0))
    r = fg(fg(fg(r, 1), 2), 3)
    expect(thresholdPassed(r, p, day(3))).toBe(true)
    const restarted = parseUsageRecord(null, at(3), day(3))
    expect(thresholdPassed(restarted, p, day(3))).toBe(false)
  })
})
