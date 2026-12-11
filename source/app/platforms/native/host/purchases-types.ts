/**
 * Spec 025 (contracts/purchase-port.md): the shapes of the host service `purchases` and its event. Plain data, no
 * React Native import (the vitest suite and the WebView side both import it). Never carries a token or a receipt.
 */
export type PurchaseStoreName = 'apple' | 'play'

/** What one check of the store found for the requested products (mapped to core `StoreEvidence` by the WebView). */
export type HostPurchaseEvidence =
  | { kind: 'owned'; store: PurchaseStoreName; productId: string; inGrace: boolean; expiresAt: string | null; acknowledged: boolean }
  | { kind: 'pending'; store: PurchaseStoreName; productId: string }
  | { kind: 'none'; store: PurchaseStoreName }
  | { kind: 'unavailable' }
  | { kind: 'error' }

export interface HostOffer {
  productId: string
  formattedPrice: string
  priceMicros: number
  currency: string
  period: 'P1M' | 'P1Y' | 'other'
}

export type HostBuyOutcome = 'purchased' | 'pending' | 'cancelled' | 'already_owned' | 'error'

export type PurchaseErrorCode = 'UNAVAILABLE' | 'STORE_ERROR' | 'NOT_ALLOWED' | 'BUSY' | 'NETWORK'

export interface HostBuyResult {
  outcome: HostBuyOutcome
  code?: PurchaseErrorCode
  evidence: HostPurchaseEvidence
}

/** Host event `purchases`: something changed in the store; the WebView asks `status` again. */
export interface PurchasesEvent {
  kind: 'changed'
}
