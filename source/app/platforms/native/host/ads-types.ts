/**
 * Spec 023 (contracts/host-ads-service.md, data-model.md): the shapes of the host service `ads` and its event. Plain
 * TypeScript with no React Native import, so the WebView bridge and the shared UI's adapter import these types too.
 */

export type AdsReason = 'ok' | 'switch_off' | 'no_ids' | 'platform'

/** UMP's consent state, read through `ads.status` / `ads.prepare` (data-model.md "ConsentState"). */
export interface ConsentState {
  status: 'unknown' | 'required' | 'not_required' | 'obtained'
  /** The only gate for any ad request (FR-005, FR-020). */
  canRequestAds: boolean
  /** false → every request is non-personalised; null = not known yet → treated as false. */
  personalised: boolean | null
  /** Shows "Privacy & ad choices" in More (FR-022). */
  privacyOptionsRequired: boolean
  /** The iPhone tracking prompt (FR-021); `not_applicable` on Android. */
  tracking: 'not_applicable' | 'not_determined' | 'granted' | 'denied'
}

export interface AdsStatus {
  available: { banner: boolean; interstitial: boolean }
  reason: AdsReason
  /** Test ids in use (a development build). */
  development: boolean
  /** Raw overrides from `ads.config.json`; the page resolves them (core `resolveAdPolicy`). */
  policy: Record<string, unknown>
  consent: ConsentState
}

/** A rectangle in CSS px (= dp), relative to the WebView. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface BannerPlacement {
  /** Increasing per page load; the host ignores anything at or below its last hide. */
  seq: number
  visible: boolean
  rect?: Rect
}

export type PreloadState = 'ready' | 'loading' | 'waiting' | 'offline' | 'unavailable'

export interface ShowResult {
  shown: boolean
  reason?: 'not_loaded' | 'audio' | 'background' | 'unavailable'
}

/** Host event `ads` (informational: the page never retries on `failed`, the host owns the wait). */
export type AdsEvent =
  | { kind: 'banner'; state: 'loaded' | 'failed' | 'hidden' }
  | { kind: 'interstitial'; state: 'ready' | 'failed' | 'closed' }
  | { kind: 'consent'; consent: ConsentState }

/** The ids of one platform, already validated by `app.config.js` (an invalid id is ''). */
export interface AdsPlatformIds {
  appId: string
  bannerId: string
  interstitialId: string
}

/** The raw `extra.ads` written by `app.config.js`. */
export interface AdsExtra {
  enabled: boolean
  android: AdsPlatformIds
  ios: AdsPlatformIds
  policy: Record<string, unknown>
  debug: { geography?: 'eea' | 'not_eea' }
  appIdIsSample: { android: boolean; ios: boolean }
}

/** What the banner overlay renders now (`subscribeBanner`). */
export interface BannerOverlayState {
  mounted: boolean
  unitId: string
  rect: Rect | null
  nonPersonalised: boolean
}

/** The consent state before `prepare` ran in this app start. */
export const UNKNOWN_CONSENT: ConsentState = Object.freeze({
  status: 'unknown',
  canRequestAds: false,
  personalised: null,
  privacyOptionsRequired: false,
  tracking: 'not_applicable',
}) as ConsentState
