/** Platform adapter `purchases`, Mobile WebView (spec 025): the host service `purchases.*`. */
import { purchasesBridge } from './native/bridge/purchases'
import type { PurchasesAdapter } from './purchases-types'

export type { PurchaseErrorCode, PurchaseEvidence, PurchaseOffer, PurchaseResult, PurchasesAdapter } from './purchases-types'

export const purchases: PurchasesAdapter = purchasesBridge
