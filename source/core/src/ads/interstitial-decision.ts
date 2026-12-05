/**
 * Spec 023 (FR-012 – FR-018, data-model.md "InterstitialDecision"): whether leaving a book is a moment for a full-screen
 * ad. The reasons are checked in a fixed order, so the first one that applies is the one reported. Nothing about the
 * book is an input: only times, counts and states.
 */
import type { AdPolicy } from '../config/ads.js'
import { entitlementAllows, type Entitlement } from './entitlement.js'
import { daysBetween, effectiveToday, interstitialsOn, thresholdPassed, type AdUsageRecord } from './usage-record.js'

export interface BreakContext {
  /** Foreground time spent in the book / player that was just left. */
  foregroundMsInBook: number
  /** How the reader left: the Back way, because the book was removed, or after an opening that never showed a page. */
  leftBy: 'back' | 'removed' | 'failed'
  /** `top-level`: the Library (hub, collections, a collection's page). */
  destination: 'top-level' | 'other'
  audioPlaying: boolean
  readAloudSpeaking: boolean
  /** A sheet, dialog or menu is open. */
  layerOpen: boolean
}

export type InterstitialSkipReason =
  | 'entitlement'
  | 'no_consent'
  | 'threshold'
  | 'wait_days'
  | 'not_a_break'
  | 'busy'
  | 'gap'
  | 'daily_cap'

export type InterstitialDecision = { show: true } | { show: false; reason: InterstitialSkipReason }

const skip = (reason: InterstitialSkipReason): InterstitialDecision => ({ show: false, reason })

/** FR-018: banners must have started at least `interstitialWaitDays` days ago (0 = no wait). */
function waitDaysOver(record: AdUsageRecord, policy: AdPolicy, today: string): boolean {
  if (policy.interstitialWaitDays === 0) return true
  if (record.bannersStartedDay === null) return false
  return daysBetween(record.bannersStartedDay, effectiveToday(record, today)) >= policy.interstitialWaitDays
}

function gapOver(record: AdUsageRecord, policy: AdPolicy): boolean {
  if (record.lastInterstitialAtForegroundMs === null) return true
  return record.foregroundMs - record.lastInterstitialAtForegroundMs >= policy.interstitialMinGapForegroundMs
}

export function interstitialDecision(
  record: AdUsageRecord,
  policy: AdPolicy,
  _now: number,
  today: string,
  entitlement: Entitlement,
  canRequestAds: boolean,
  ctx: BreakContext,
): InterstitialDecision {
  if (!entitlementAllows(entitlement).interstitial) return skip('entitlement')
  if (!canRequestAds) return skip('no_consent')
  if (!thresholdPassed(record, policy, today)) return skip('threshold')
  if (!waitDaysOver(record, policy, today)) return skip('wait_days')
  if (ctx.leftBy !== 'back' || ctx.destination !== 'top-level' || !(ctx.foregroundMsInBook >= policy.naturalBreakMinForegroundMs)) {
    return skip('not_a_break')
  }
  if (ctx.audioPlaying || ctx.readAloudSpeaking || ctx.layerOpen) return skip('busy')
  if (!gapOver(record, policy)) return skip('gap')
  if (interstitialsOn(record, today) >= policy.interstitialMaxPerDay) return skip('daily_cap')
  return { show: true }
}

/**
 * Preload only when nothing but the break itself and the 20-minute gap could still block (both pass with time), so a
 * loaded ad is ready at the next break and the request stays rare.
 */
export function shouldPreload(
  record: AdUsageRecord,
  policy: AdPolicy,
  today: string,
  entitlement: Entitlement,
  canRequestAds: boolean,
): boolean {
  if (!entitlementAllows(entitlement).interstitial || !canRequestAds) return false
  if (!thresholdPassed(record, policy, today) || !waitDaysOver(record, policy, today)) return false
  return interstitialsOn(record, today) < policy.interstitialMaxPerDay
}
