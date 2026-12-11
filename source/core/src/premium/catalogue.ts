/** Spec 025 FR-012: the ONE catalogue of premium-gated features, shared by both hosts. */
import type { PremiumState } from './types.js'

export const PREMIUM_FEATURES = Object.freeze([
  'noAds',
  'translation',
  'transcription',
  'pdfAdvancedTools',
  'readAloudExtras',
  'miniPlayer',
  'readingStats',
] as const)

export type PremiumFeature = (typeof PREMIUM_FEATURES)[number]

export function hasPremium(state: PremiumState): boolean {
  return state === 'premium' || state === 'grace'
}

/** Whether `feature` may be used. While purchases are switched off nothing is gated (research R11). */
export function featureAllowed(_feature: PremiumFeature, state: PremiumState, featureOn: boolean): boolean {
  return !featureOn || hasPremium(state)
}

/** Read Aloud for free users (FR-012a): rates outside this range are a Read Aloud extra. */
export const FREE_READ_ALOUD_RATE = Object.freeze({ min: 0.75, max: 1.5 })

export function clampReadAloudRate(rate: number, state: PremiumState, featureOn: boolean): number {
  if (featureAllowed('readAloudExtras', state, featureOn)) return rate
  return Math.min(FREE_READ_ALOUD_RATE.max, Math.max(FREE_READ_ALOUD_RATE.min, rate))
}
