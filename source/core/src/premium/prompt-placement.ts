/** Spec 025 FR-016 / FR-017 (research R10): where and when the Premium screen may be offered. */
export type PremiumEntry = 'settings' | 'gate' | 'removeAdsLink' | 'afterInterstitial'

export const AFTER_INTERSTITIAL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000

export interface PromptContext {
  featureOn: boolean
  storeAvailable: boolean
  hasPremium: boolean
  /** A book is opening (spec 017). */
  opening: boolean
  /** The Reader or the audiobook player is the current screen. */
  reading: boolean
  /** Spec 023 usage threshold passed. */
  thresholdPassed: boolean
  now: number
  lastAfterInterstitialPromptAt: number | null
}

/**
 * `settings` and `gate` are the user's own action and always allowed while purchases exist. The two prompts the app
 * offers by itself are never shown while opening / reading, before the threshold, or to a Premium user.
 */
export function canShowPrompt(entry: PremiumEntry, ctx: PromptContext): boolean {
  if (!ctx.featureOn || !ctx.storeAvailable) return false
  if (entry === 'settings' || entry === 'gate') return true
  if (ctx.hasPremium || ctx.opening || ctx.reading || !ctx.thresholdPassed) return false
  if (entry === 'removeAdsLink') return true
  const last = ctx.lastAfterInterstitialPromptAt
  return last === null || ctx.now - last >= AFTER_INTERSTITIAL_COOLDOWN_MS
}
