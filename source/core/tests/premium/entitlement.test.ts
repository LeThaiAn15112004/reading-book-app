/** Spec 025 T012: deriveEntitlement transitions, offline window and clock rollback (SC-005), record parsing. */
import { describe, expect, it } from 'vitest'
import { deriveEntitlement, parseEntitlementRecord } from '../../src/premium/entitlement.js'
import { OFFLINE_WINDOW_MS } from '../../src/premium/offline-window.js'
import type { EntitlementRecord, StoreEvidence } from '../../src/premium/types.js'

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.parse('2026-12-10T00:00:00Z')
const owned: StoreEvidence = { kind: 'owned', store: 'play', plan: 'yearly', inGrace: false, expiresAt: null, acknowledged: true }

function buy(): EntitlementRecord {
  return deriveEntitlement(owned, null, T0, true).record
}

describe('deriveEntitlement', () => {
  it('flag off → free / feature_off whatever the store says', () => {
    expect(deriveEntitlement(owned, null, T0, false).state).toMatchObject({ state: 'free', reason: 'feature_off' })
  })

  it('owned + acknowledged → premium, record with a 30-day window', () => {
    const d = deriveEntitlement(owned, null, T0, true)
    expect(d.state).toMatchObject({ state: 'premium', reason: 'purchased', store: 'play', plan: 'yearly', offline: false })
    expect(Date.parse(d.record.offlineValidUntil!)).toBe(T0 + OFFLINE_WINDOW_MS)
  })

  it('owned but not acknowledged → pending (never premium before acknowledgement)', () => {
    expect(deriveEntitlement({ ...owned, acknowledged: false }, null, T0, true).state.state).toBe('pending')
  })

  it('pending → pending; then owned → premium', () => {
    const p = deriveEntitlement({ kind: 'pending', store: 'play', plan: 'monthly' }, null, T0, true)
    expect(p.state.state).toBe('pending')
    expect(deriveEntitlement(owned, p.record, T0 + 1000, true).state.state).toBe('premium')
  })

  it('in grace → grace (still premium for gating)', () => {
    expect(deriveEntitlement({ ...owned, inGrace: true }, null, T0, true).state).toMatchObject({ state: 'grace', reason: 'grace' })
  })

  it('store says none after owning → free / expired, record cleared', () => {
    const d = deriveEntitlement({ kind: 'none', store: 'play' }, buy(), T0 + DAY, true)
    expect(d.state).toMatchObject({ state: 'free', reason: 'expired' })
    expect(d.record.state).toBe('free')
    expect(d.record.offlineValidUntil).toBeNull()
  })

  it('second owned answer → reason restored', () => {
    expect(deriveEntitlement(owned, buy(), T0 + DAY, true).state.reason).toBe('restored')
  })

  it('no store on this device → free / unavailable', () => {
    expect(deriveEntitlement({ kind: 'unavailable' }, buy(), T0, true).state).toMatchObject({ state: 'free', reason: 'unavailable' })
  })

  describe('offline (store error) — SC-005', () => {
    it('29 days → still premium, marked offline', () => {
      expect(deriveEntitlement({ kind: 'error' }, buy(), T0 + 29 * DAY, true).state).toMatchObject({ state: 'premium', offline: true })
    })
    it('31 days → free / offline_expired', () => {
      expect(deriveEntitlement({ kind: 'error' }, buy(), T0 + 31 * DAY, true).state).toMatchObject({ state: 'free', reason: 'offline_expired' })
    })
    it('a clock rolled back after the window passed cannot revive it', () => {
      let rec = buy()
      rec = deriveEntitlement({ kind: 'error' }, rec, T0 + 31 * DAY, true).record // seen day 31
      expect(deriveEntitlement({ kind: 'error' }, rec, T0 + 5 * DAY, true).state.state).toBe('free')
    })
    it('a clock moved back by less than a day is tolerated', () => {
      let rec = buy()
      rec = deriveEntitlement({ kind: 'error' }, rec, T0 + 10 * DAY, true).record
      expect(deriveEntitlement({ kind: 'error' }, rec, T0 + 10 * DAY - 12 * 60 * 60 * 1000, true).state.state).toBe('premium')
    })
    it('an error never extends the window', () => {
      const rec = deriveEntitlement({ kind: 'error' }, buy(), T0 + 20 * DAY, true).record
      expect(rec.offlineValidUntil).toBe(buy().offlineValidUntil)
    })
    it('free record + error → free', () => {
      expect(deriveEntitlement({ kind: 'error' }, null, T0, true).state.state).toBe('free')
    })
  })
})

describe('parseEntitlementRecord', () => {
  it('round-trips a valid record', () => {
    const rec = buy()
    expect(parseEntitlementRecord(JSON.parse(JSON.stringify(rec)))).toEqual(rec)
  })
  it.each([null, 1, 'x', {}, { version: 2 }, { ...buy(), state: 'gold' }, { ...buy(), store: 'steam' }, { ...buy(), lastVerifiedAt: 'soon' }])(
    'rejects %j',
    (raw) => expect(parseEntitlementRecord(raw)).toBeNull(),
  )
})
