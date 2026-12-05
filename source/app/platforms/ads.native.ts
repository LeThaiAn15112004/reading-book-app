/** Platform adapter `ads`, Mobile WebView (spec 023): the host service `ads.*` through `native/bridge/ads.ts`. */
import { adsBridge } from './native/bridge/ads'
import type { AdsAdapter } from './ads-types'

export type { AdsAdapter, AdsEvent, AdsReason, AdsStatus, BannerPlacement, ConsentState, PreloadState, Rect, ShowResult } from './ads-types'
export { NO_CONSENT } from './ads-types'

export const ads: AdsAdapter = adsBridge
