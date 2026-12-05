/**
 * Platform adapter `ads` (spec 023, `specs/023-mobile-ads/contracts/ad-placement-ui.md`): how the shared UI reaches the
 * phone's ads. Mobile: the host service `ads.*` (`native/bridge/ads.ts`). Desktop: nothing — every method answers
 * "not available" and the Desktop bundle holds no ad code (FR-002, SC-007).
 */
import type {
  AdsEvent,
  AdsReason,
  AdsStatus,
  BannerPlacement,
  ConsentState,
  PreloadState,
  Rect,
  ShowResult,
} from './native/host/ads-types'

export type { AdsEvent, AdsReason, AdsStatus, BannerPlacement, ConsentState, PreloadState, Rect, ShowResult }

export interface AdsAdapter {
  status(): Promise<AdsStatus>
  prepare(): Promise<ConsentState>
  /** Fire-and-forget: the host owns what is actually mounted. */
  setBanner(placement: BannerPlacement): void
  preloadInterstitial(): Promise<PreloadState>
  showInterstitial(): Promise<ShowResult>
  showPrivacyOptions(): Promise<ConsentState>
  onEvent(listener: (event: AdsEvent) => void): () => void
}

/** The consent state before anything is known (also Desktop's). */
export const NO_CONSENT: ConsentState = Object.freeze({
  status: 'unknown',
  canRequestAds: false,
  personalised: null,
  privacyOptionsRequired: false,
  tracking: 'not_applicable',
}) as ConsentState
