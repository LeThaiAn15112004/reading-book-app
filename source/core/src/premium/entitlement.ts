/** Spec 025 data-model.md "Transitions": ONE derivation used by Desktop Main, the phone host and the renderer. */
import { EMPTY_ENTITLEMENT_RECORD, type EntitlementRecord, type EntitlementState, type StoreEvidence } from './types.js'
import { effectiveNow, nextMaxSeen, offlineValidUntilFrom, withinOfflineWindow } from './offline-window.js'

export interface Derivation {
  state: EntitlementState
  record: EntitlementRecord
}

function freeState(reason: EntitlementState['reason'], offline = false): EntitlementState {
  return { state: 'free', reason, store: null, plan: null, renewsOrExpiresAt: null, offline }
}

export function deriveEntitlement(
  evidence: StoreEvidence,
  previous: EntitlementRecord | null,
  now: number,
  featureOn: boolean,
): Derivation {
  const record = previous ?? EMPTY_ENTITLEMENT_RECORD
  const maxSeenAt = nextMaxSeen(now, record.maxSeenAt)
  if (!featureOn) return { state: freeState('feature_off'), record: { ...record, maxSeenAt } }

  switch (evidence.kind) {
    case 'owned': {
      // A purchase is only Premium once it is acknowledged / finished (research R8).
      if (!evidence.acknowledged) {
        return {
          state: { state: 'pending', reason: 'pending', store: evidence.store, plan: evidence.plan, renewsOrExpiresAt: null, offline: false },
          record: { ...record, maxSeenAt },
        }
      }
      const state = evidence.inGrace ? 'grace' : 'premium'
      const wasOwned = record.state === 'premium' || record.state === 'grace'
      const next: EntitlementRecord = {
        version: 1,
        state,
        store: evidence.store,
        plan: evidence.plan,
        lastVerifiedAt: new Date(now).toISOString(),
        offlineValidUntil: offlineValidUntilFrom(now),
        maxSeenAt,
        renewsOrExpiresAt: evidence.expiresAt,
      }
      return {
        state: {
          state,
          reason: evidence.inGrace ? 'grace' : wasOwned ? 'restored' : 'purchased',
          store: evidence.store,
          plan: evidence.plan,
          renewsOrExpiresAt: evidence.expiresAt,
          offline: false,
        },
        record: next,
      }
    }
    case 'pending':
      return {
        state: { state: 'pending', reason: 'pending', store: evidence.store, plan: evidence.plan, renewsOrExpiresAt: null, offline: false },
        record: { ...record, state: record.state === 'free' ? 'pending' : record.state, maxSeenAt },
      }
    case 'none': {
      const wasOwned = record.state === 'premium' || record.state === 'grace'
      return {
        state: freeState(wasOwned ? 'expired' : 'never_bought'),
        record: { ...EMPTY_ENTITLEMENT_RECORD, lastVerifiedAt: new Date(now).toISOString(), maxSeenAt },
      }
    }
    case 'unavailable':
      return { state: freeState('unavailable'), record: { ...record, maxSeenAt } }
    case 'error': {
      // The store could not answer: keep what the record says while its window lasts.
      const owned = record.state === 'premium' || record.state === 'grace'
      if (!owned) return { state: freeState(record.state === 'pending' ? 'pending' : 'offline', true), record: { ...record, maxSeenAt } }
      const effective = effectiveNow(now, record.maxSeenAt)
      if (!withinOfflineWindow(effective, record.offlineValidUntil)) {
        return { state: freeState('offline_expired', true), record: { ...record, maxSeenAt } }
      }
      return {
        state: {
          state: record.state,
          reason: record.state === 'grace' ? 'grace' : 'restored',
          store: record.store,
          plan: record.plan,
          renewsOrExpiresAt: record.renewsOrExpiresAt,
          offline: true,
        },
        record: { ...record, maxSeenAt },
      }
    }
  }
}

/** Parse a stored record; anything malformed is treated as no record (a tampered file proves nothing). */
export function parseEntitlementRecord(raw: unknown): EntitlementRecord | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const states = ['free', 'pending', 'premium', 'grace']
  const iso = (v: unknown): v is string | null => v === null || (typeof v === 'string' && Number.isFinite(Date.parse(v)))
  if (r.version !== 1 || typeof r.state !== 'string' || !states.includes(r.state)) return null
  if (!iso(r.lastVerifiedAt) || !iso(r.offlineValidUntil) || !iso(r.maxSeenAt) || !iso(r.renewsOrExpiresAt ?? null)) return null
  const stores = ['play', 'microsoft', 'apple', null]
  const plans = ['monthly', 'yearly', null]
  if (!stores.includes(r.store as never) || !plans.includes(r.plan as never)) return null
  return {
    version: 1,
    state: r.state as EntitlementRecord['state'],
    store: r.store as EntitlementRecord['store'],
    plan: r.plan as EntitlementRecord['plan'],
    lastVerifiedAt: r.lastVerifiedAt,
    offlineValidUntil: r.offlineValidUntil,
    maxSeenAt: r.maxSeenAt,
    renewsOrExpiresAt: (r.renewsOrExpiresAt ?? null) as string | null,
  }
}
