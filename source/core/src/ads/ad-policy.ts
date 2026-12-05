/**
 * Spec 023 (data-model.md "AdPolicy"): the policy numbers a build actually uses. `ads.config.json` may override the
 * configurable fields (FR-014 "without code changes"); each one is accepted only inside its range and of the right type,
 * otherwise its default is kept. The banner size and the slot gap are fixed (FR-006a, FR-009). It never throws.
 */
import { DEFAULT_AD_POLICY, type AdPolicy } from '../config/ads.js'

const MINUTE = 60_000
const SECOND = 1_000

type ConfigurableKey = Exclude<keyof AdPolicy, 'bannerWidthDp' | 'bannerHeightDp' | 'slotGapDp'>

/** Inclusive ranges; `integer` fields must be whole numbers (days and counts). */
const RANGES: Readonly<Record<ConfigurableKey, { min: number; max: number; integer: boolean }>> = {
  thresholdUsedDays: { min: 1, max: 30, integer: true },
  thresholdElapsedDays: { min: 0, max: 30, integer: true },
  interstitialWaitDays: { min: 0, max: 60, integer: true },
  interstitialMinGapForegroundMs: { min: 5 * MINUTE, max: 240 * MINUTE, integer: false },
  interstitialMaxPerDay: { min: 0, max: 20, integer: true },
  naturalBreakMinForegroundMs: { min: 1 * MINUTE, max: 60 * MINUTE, integer: false },
  retryFirstMs: { min: 30 * SECOND, max: 10 * MINUTE, integer: false },
  retryMaxMs: { min: 1 * MINUTE, max: 120 * MINUTE, integer: false },
}

export const AD_POLICY_RANGES = RANGES

function accepted(value: unknown, range: { min: number; max: number; integer: boolean }): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  if (range.integer && !Number.isInteger(value)) return false
  return value >= range.min && value <= range.max
}

/** The policy from optional overrides: each invalid field falls back to its default. */
export function resolveAdPolicy(overrides?: unknown): AdPolicy {
  const policy: AdPolicy = { ...DEFAULT_AD_POLICY }
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return policy
  const raw = overrides as Record<string, unknown>
  for (const key of Object.keys(RANGES) as ConfigurableKey[]) {
    const value = raw[key]
    if (accepted(value, RANGES[key])) policy[key] = value
  }
  return policy
}
