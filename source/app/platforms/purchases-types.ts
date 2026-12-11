/**
 * Platform adapter `purchases` (spec 025, contracts/purchase-port.md): how the shared UI reaches the store. Phone: the
 * host service `purchases.*` (StoreKit 2 / Play Billing). Desktop: Main's `purchases:*` IPC (Mac App Store helper,
 * later Microsoft Store). Both answer the same plain shapes; the entitlement is derived in the renderer by core rules.
 */
import type { HostBuyResult, HostOffer, HostPurchaseEvidence, PurchaseErrorCode, PurchaseStoreName } from './native/host/purchases-types'

export type PurchaseEvidence = HostPurchaseEvidence
export type PurchaseOffer = HostOffer
export type PurchaseResult = HostBuyResult
export type { PurchaseErrorCode, PurchaseStoreName }

export interface PurchasesAdapter {
  /** The store this build sells through, or null when it sells nowhere (dev / direct-download / Expo Go). */
  store(): 'apple' | 'play' | 'microsoft' | null
  status(productIds: string[]): Promise<PurchaseEvidence>
  offers(productIds: string[]): Promise<{ ok: true; offers: PurchaseOffer[] } | { ok: false; code: 'UNAVAILABLE' | 'STORE_ERROR' }>
  buy(productIds: string[], productId: string): Promise<PurchaseResult>
  restore(productIds: string[]): Promise<PurchaseResult>
  manage(): Promise<{ ok: boolean }>
  onChanged(listener: () => void): () => void
}
