/**
 * Platform adapter `ads`, Desktop renderer (spec 023, FR-002): no ads on the computer. Every method answers "not
 * available" and does nothing; this file imports nothing ad-related, and the build checks refuse any ad reference in
 * the Desktop bundle (`check:build-split`, `check:desktop-package`).
 */
import { NO_CONSENT, type AdsAdapter, type AdsStatus } from './ads-types'

export type { AdsAdapter, AdsEvent, AdsReason, AdsStatus, BannerPlacement, ConsentState, PreloadState, Rect, ShowResult } from './ads-types'
export { NO_CONSENT } from './ads-types'

const STATUS: AdsStatus = {
  available: { banner: false, interstitial: false },
  reason: 'platform',
  development: false,
  policy: {},
  consent: NO_CONSENT,
}

export const ads: AdsAdapter = {
  status: async () => ({ ...STATUS, consent: { ...NO_CONSENT } }),
  prepare: async () => ({ ...NO_CONSENT }),
  setBanner: () => {},
  preloadInterstitial: async () => 'unavailable',
  showInterstitial: async () => ({ shown: false, reason: 'unavailable' }),
  showPrivacyOptions: async () => ({ ...NO_CONSENT }),
  onEvent: () => () => {},
}
