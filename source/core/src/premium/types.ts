/** Spec 025 data-model.md: the shapes of Readmate Premium's entitlement. Pure data, no I/O. */
import type { PremiumPlan, PremiumStore } from '../config/premium-products.js'

export type PremiumState = 'free' | 'pending' | 'premium' | 'grace'

export type PremiumReason =
  | 'purchased'
  | 'restored'
  | 'pending'
  | 'grace'
  | 'expired'
  | 'offline_expired'
  | 'unavailable'
  | 'feature_off'
  | 'never_bought'
  | 'offline'

/** What one check of the store found (hosts never put tokens or receipts here). */
export type StoreEvidence =
  | { kind: 'owned'; store: PremiumStore; plan: PremiumPlan | null; inGrace: boolean; expiresAt: string | null; acknowledged: boolean }
  | { kind: 'pending'; store: PremiumStore; plan: PremiumPlan | null }
  | { kind: 'none'; store: PremiumStore }
  | { kind: 'unavailable' }
  | { kind: 'error' }

/** The persisted record (Desktop `premium-entitlement.json`, phone host file). Not an app setting. */
export interface EntitlementRecord {
  version: 1
  state: PremiumState
  store: PremiumStore | null
  plan: PremiumPlan | null
  /** ISO time of the last store answer. */
  lastVerifiedAt: string | null
  /** ISO; `lastVerifiedAt + 30 d`. Only a store answer extends it. */
  offlineValidUntil: string | null
  /** ISO; the latest time ever seen (clock-rollback guard). */
  maxSeenAt: string | null
  renewsOrExpiresAt: string | null
}

export interface EntitlementState {
  state: PremiumState
  reason: PremiumReason
  store: PremiumStore | null
  plan: PremiumPlan | null
  renewsOrExpiresAt: string | null
  /** The answer came from the record, not the store. */
  offline: boolean
}

export const EMPTY_ENTITLEMENT_RECORD: EntitlementRecord = Object.freeze({
  version: 1,
  state: 'free',
  store: null,
  plan: null,
  lastVerifiedAt: null,
  offlineValidUntil: null,
  maxSeenAt: null,
  renewsOrExpiresAt: null,
}) as EntitlementRecord
