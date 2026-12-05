/**
 * Spec 023 T039: `interstitialDecision` (reasons in their fixed order), `shouldPreload`, and the SC-005 simulation:
 * 2 hours of foreground time in 30 s ticks with a natural break every 5 min and a local-day change in the middle.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_AD_POLICY, type AdPolicy } from '../../src/config/ads.js'
import { interstitialDecision, shouldPreload, type BreakContext } from '../../src/ads/interstitial-decision.js'
import {
  addForegroundTime,
  interstitialsOn,
  onInterstitialShown,
  type AdUsageRecord,
} from '../../src/ads/usage-record.js'

const MIN = 60_000
const TODAY = '2026-12-20'
const NOW = Date.UTC(2026, 11, 20, 10)

/** A record past the threshold, banners started 10 days ago, never an interstitial. */
const ready = (over: Partial<AdUsageRecord> = {}): AdUsageRecord => ({
  v: 1,
  firstLaunchDay: '2026-12-01',
  usedDayCount: 10,
  lastUsedDay: TODAY,
  maxSeenAt: NOW,
  bannersStartedDay: '2026-12-10',
  foregroundMs: 60 * MIN,
  lastInterstitialAtForegroundMs: null,
  interstitialDay: null,
  interstitialsToday: 0,
  slotReservedHint: true,
  ...over,
})

const brk = (over: Partial<BreakContext> = {}): BreakContext => ({
  foregroundMsInBook: 6 * MIN,
  leftBy: 'back',
  destination: 'top-level',
  audioPlaying: false,
  readAloudSpeaking: false,
  layerOpen: false,
  ...over,
})

const decide = (record = ready(), ctx = brk(), policy: AdPolicy = DEFAULT_AD_POLICY, consent = true, entitlement: 'free' | 'premium' | 'special' = 'free', today = TODAY) =>
  interstitialDecision(record, policy, NOW, today, entitlement, consent, ctx)

describe('interstitialDecision', () => {
  it('shows at a natural break when everything allows it', () => {
    expect(decide()).toEqual({ show: true })
  })

  it('checks the reasons in order', () => {
    // Every reason applies at once → the first one wins, and removing it reveals the next.
    const all = ready({
      usedDayCount: 1,
      bannersStartedDay: null,
      lastInterstitialAtForegroundMs: 60 * MIN - 1,
      interstitialDay: TODAY,
      interstitialsToday: 9,
    })
    const busyBreak = brk({ leftBy: 'failed', audioPlaying: true })
    expect(decide(all, busyBreak, DEFAULT_AD_POLICY, false, 'premium')).toEqual({ show: false, reason: 'entitlement' })
    expect(decide(all, busyBreak, DEFAULT_AD_POLICY, false)).toEqual({ show: false, reason: 'no_consent' })
    expect(decide(all, busyBreak)).toEqual({ show: false, reason: 'threshold' })
    const passed = { ...all, usedDayCount: 10 }
    expect(decide(passed, busyBreak)).toEqual({ show: false, reason: 'wait_days' })
    const waited = { ...passed, bannersStartedDay: '2026-12-01' }
    expect(decide(waited, busyBreak)).toEqual({ show: false, reason: 'not_a_break' })
    expect(decide(waited, brk({ audioPlaying: true }))).toEqual({ show: false, reason: 'busy' })
    expect(decide(waited, brk())).toEqual({ show: false, reason: 'gap' })
    expect(decide({ ...waited, lastInterstitialAtForegroundMs: 0 }, brk())).toEqual({ show: false, reason: 'daily_cap' })
  })

  it('wait_days: fewer than 7 days since banners started', () => {
    expect(decide(ready({ bannersStartedDay: '2026-12-14' }))).toEqual({ show: false, reason: 'wait_days' })
    expect(decide(ready({ bannersStartedDay: '2026-12-13' }))).toEqual({ show: true })
    expect(decide(ready({ bannersStartedDay: null }))).toEqual({ show: false, reason: 'wait_days' })
    expect(decide(ready({ bannersStartedDay: null }), brk(), { ...DEFAULT_AD_POLICY, interstitialWaitDays: 0 })).toEqual({ show: true })
  })

  it('not_a_break: removed, failed, another destination, or too short', () => {
    for (const ctx of [brk({ leftBy: 'removed' }), brk({ leftBy: 'failed' }), brk({ destination: 'other' }), brk({ foregroundMsInBook: 5 * MIN - 1 })]) {
      expect(decide(ready(), ctx)).toEqual({ show: false, reason: 'not_a_break' })
    }
    expect(decide(ready(), brk({ foregroundMsInBook: 5 * MIN }))).toEqual({ show: true })
  })

  it('busy: audio, Read Aloud or an open layer', () => {
    for (const ctx of [brk({ audioPlaying: true }), brk({ readAloudSpeaking: true }), brk({ layerOpen: true })]) {
      expect(decide(ready(), ctx)).toEqual({ show: false, reason: 'busy' })
    }
  })

  it('gap: 20 min of foreground time since the last one', () => {
    expect(decide(ready({ lastInterstitialAtForegroundMs: 41 * MIN }))).toEqual({ show: false, reason: 'gap' })
    expect(decide(ready({ lastInterstitialAtForegroundMs: 40 * MIN }))).toEqual({ show: true })
  })

  it('daily_cap: 4 per local day, reset on a new day', () => {
    expect(decide(ready({ interstitialDay: TODAY, interstitialsToday: 4 }))).toEqual({ show: false, reason: 'daily_cap' })
    expect(decide(ready({ interstitialDay: TODAY, interstitialsToday: 3 }))).toEqual({ show: true })
    expect(decide(ready({ interstitialDay: '2026-12-19', interstitialsToday: 4 }))).toEqual({ show: true })
    expect(decide(ready(), brk(), { ...DEFAULT_AD_POLICY, interstitialMaxPerDay: 0 })).toEqual({ show: false, reason: 'daily_cap' })
  })
})

describe('shouldPreload', () => {
  it('only when the break and the gap are all that could still block', () => {
    expect(shouldPreload(ready(), DEFAULT_AD_POLICY, TODAY, 'free', true)).toBe(true)
    expect(shouldPreload(ready({ lastInterstitialAtForegroundMs: 60 * MIN }), DEFAULT_AD_POLICY, TODAY, 'free', true)).toBe(true)
    expect(shouldPreload(ready(), DEFAULT_AD_POLICY, TODAY, 'premium', true)).toBe(false)
    expect(shouldPreload(ready(), DEFAULT_AD_POLICY, TODAY, 'free', false)).toBe(false)
    expect(shouldPreload(ready({ usedDayCount: 1 }), DEFAULT_AD_POLICY, TODAY, 'free', true)).toBe(false)
    expect(shouldPreload(ready({ bannersStartedDay: '2026-12-18' }), DEFAULT_AD_POLICY, TODAY, 'free', true)).toBe(false)
    expect(shouldPreload(ready({ interstitialDay: TODAY, interstitialsToday: 4 }), DEFAULT_AD_POLICY, TODAY, 'free', true)).toBe(false)
  })
})

describe('SC-005 simulation', () => {
  it('2 h of foreground in 30 s ticks, a break every 5 min, a day change in the middle', () => {
    const policy = DEFAULT_AD_POLICY
    let record = ready({ foregroundMs: 0 })
    const shows: { at: number; day: string }[] = []
    let sinceBreak = 0
    const ticks = (2 * 60 * MIN) / 30_000
    for (let i = 1; i <= ticks; i++) {
      record = addForegroundTime(record, 30_000)
      sinceBreak += 30_000
      const today = i <= ticks / 2 ? '2026-12-20' : '2026-12-21'
      if (sinceBreak < 5 * MIN) continue
      const n = i / 10 // break number
      const ctx = brk({
        foregroundMsInBook: sinceBreak,
        audioPlaying: n % 4 === 1,
        leftBy: n % 7 === 3 ? 'removed' : 'back',
      })
      sinceBreak = 0
      const d = interstitialDecision(record, policy, NOW, today, 'free', true, ctx)
      if (d.show) {
        expect(ctx.audioPlaying).toBe(false)
        expect(ctx.leftBy).toBe('back')
        record = onInterstitialShown(record, today)
        shows.push({ at: record.foregroundMs, day: today })
      }
    }
    expect(shows.length).toBeGreaterThan(0)
    for (let k = 1; k < shows.length; k++) {
      expect(shows[k]!.at - shows[k - 1]!.at).toBeGreaterThanOrEqual(policy.interstitialMinGapForegroundMs)
    }
    for (const d of ['2026-12-20', '2026-12-21']) {
      expect(shows.filter((s) => s.day === d).length).toBeLessThanOrEqual(policy.interstitialMaxPerDay)
    }
    expect(interstitialsOn(record, '2026-12-21')).toBeLessThanOrEqual(4)
  })
})
