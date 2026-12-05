/**
 * Spec 023 (data-model.md "AdPolicy"): the default numbers of the phone's ad rules. No provider name and no id here —
 * those live only in the phone host's `ads.config.json`. A build may override the configurable fields through that
 * file's `policy` object; `resolveAdPolicy` (core `ads/ad-policy.ts`) validates each one against its range.
 */
export interface AdPolicy {
  /** FR-017: distinct local days with the app in the foreground before any ad. */
  thresholdUsedDays: number
  /** FR-017: local days since the first launch before any ad. */
  thresholdElapsedDays: number
  /** FR-018: days after banners started before the first interstitial. */
  interstitialWaitDays: number
  /** FR-014: foreground time between two interstitials. */
  interstitialMinGapForegroundMs: number
  /** FR-014: interstitials per local day (0 = none). */
  interstitialMaxPerDay: number
  /** FR-012: foreground time in a book or the player before leaving it counts as a natural break. */
  naturalBreakMinForegroundMs: number
  /** FR-016: first wait after a failed request (applied by the host). */
  retryFirstMs: number
  /** FR-016: longest wait after repeated failures (applied by the host). */
  retryMaxMs: number
  /** FR-006a: the banner's fixed size (never configurable). */
  bannerWidthDp: number
  bannerHeightDp: number
  /** FR-009: the gap above and below the slot (never configurable). */
  slotGapDp: number
}

export const DEFAULT_AD_POLICY: Readonly<AdPolicy> = Object.freeze({
  thresholdUsedDays: 3,
  thresholdElapsedDays: 3,
  interstitialWaitDays: 7,
  interstitialMinGapForegroundMs: 20 * 60_000,
  interstitialMaxPerDay: 4,
  naturalBreakMinForegroundMs: 5 * 60_000,
  retryFirstMs: 60_000,
  retryMaxMs: 30 * 60_000,
  bannerWidthDp: 320,
  bannerHeightDp: 50,
  slotGapDp: 8,
})
