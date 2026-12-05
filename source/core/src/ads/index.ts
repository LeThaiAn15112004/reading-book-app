/** Spec 023: the phone's ad rules (pure; no provider name, no id, no timer, no storage). */
export { DEFAULT_AD_POLICY } from '../config/ads.js'
export type { AdPolicy } from '../config/ads.js'
export { AD_POLICY_RANGES, resolveAdPolicy } from './ad-policy.js'
export {
  AD_USAGE_STORAGE_KEY,
  MAX_FOREGROUND_TICK_MS,
  addForegroundTime,
  createUsageRecord,
  daysBetween,
  effectiveToday,
  interstitialsOn,
  isAdDay,
  laterDay,
  markBannersStarted,
  onForeground,
  onInterstitialShown,
  parseUsageRecord,
  serializeUsageRecord,
  setSlotReservedHint,
  thresholdPassed,
} from './usage-record.js'
export type { AdUsageRecord } from './usage-record.js'
export { ENTITLEMENT_ALLOWS, currentEntitlement, entitlementAllows } from './entitlement.js'
export type { Entitlement, EntitlementAllows } from './entitlement.js'
export { AD_SLOT_SCREENS, bannerSlotReserved, bannerVisible, isAdSlotScreen } from './banner-visibility.js'
export type { AdScreen, BannerVisibilityInput } from './banner-visibility.js'
export { interstitialDecision, shouldPreload } from './interstitial-decision.js'
export type { BreakContext, InterstitialDecision, InterstitialSkipReason } from './interstitial-decision.js'
