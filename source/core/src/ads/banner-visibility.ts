/**
 * Spec 023 (FR-006 – FR-010, data-model.md "BannerPlacement"): whether the 50 dp slot is reserved, and whether a banner
 * may show in it right now. Pure: the UI passes what it knows; the host still enforces its own hard limits.
 */
import { entitlementAllows, type Entitlement } from './entitlement.js'

/** The screens with a slot; every other screen is `other`. */
export type AdScreen = 'libraryHub' | 'collectionsList' | 'collectionPage' | 'other'

export const AD_SLOT_SCREENS: readonly AdScreen[] = ['libraryHub', 'collectionsList', 'collectionPage']

export function isAdSlotScreen(screen: AdScreen): boolean {
  return AD_SLOT_SCREENS.includes(screen)
}

/**
 * The slot takes its 50 dp (whether the ad loads, fails or the phone is offline — FR-007) only when ads are available on
 * this platform, the threshold has passed and the plan allows a banner. Otherwise it has no height in user builds.
 */
export function bannerSlotReserved(input: { available: boolean; thresholdPassed: boolean; entitlement: Entitlement }): boolean {
  return input.available && input.thresholdPassed && entitlementAllows(input.entitlement).banner
}

export interface BannerVisibilityInput {
  reserved: boolean
  canRequestAds: boolean
  screen: AdScreen
  /** Library select mode is on. */
  selecting: boolean
  /** Open back-close layers (sheets, dialogs, pickers…). */
  layersOpen: number
  /** Layers outside back-close (menus, toasts, the expanded import card). */
  blockers: number
  /** A book is opening. */
  opening: boolean
}

/** True only on a slot screen with nothing over it, nothing opening, consent settled and the slot reserved. */
export function bannerVisible(input: BannerVisibilityInput): boolean {
  return (
    input.reserved &&
    input.canRequestAds &&
    isAdSlotScreen(input.screen) &&
    !input.selecting &&
    input.layersOpen === 0 &&
    input.blockers === 0 &&
    !input.opening
  )
}
