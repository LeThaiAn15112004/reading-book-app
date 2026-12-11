/**
 * Spec 025 (plan "Mac App Store", decision 2026-12-11: Electron's built-in `inAppPurchase`): Readmate Premium in the
 * Mac App Store build. It runs in Main, so StoreKit sees the app's own bundle identity. StoreKit 1 does not tell
 * whether a subscription is still active, so Main keeps the latest purchased / restored / renewed transaction date per
 * product in `{userData}/mas-purchases.json` and treats a product as owned until that date + its period + one day.
 * Renewals reach the app as new transactions (also the ones that happened while it was closed, at the next start).
 *
 * The answers are the same plain evidence as the phone's host service; the renderer derives the entitlement with the
 * core rules. Nothing here ever reaches the renderer except that evidence and the offers.
 *
 * Rules that must not be "simplified":
 *   - the transaction listener is installed at start, before any window asks (StoreKit replays unfinished ones then);
 *   - every purchased / restored / failed transaction is finished; deferred (Ask to Buy) ones are not;
 *   - one purchase sheet at a time (`BUSY`); product ids come from the renderer and must be ours.
 */
import { productsForStore, type PremiumProduct } from '@core/config'
import type { HostBuyResult, HostOffer, HostPurchaseEvidence } from '../../native/host/purchases-types'

/** The part of Electron's `inAppPurchase` this service uses (fakeable in the spike). */
export interface InAppPurchasePort {
  canMakePayments(): boolean
  getProducts(ids: string[]): Promise<
    {
      productIdentifier: string
      formattedPrice: string
      price: number
      currencyCode: string
      subscriptionPeriod?: { numberOfUnits: number; unit: 'day' | 'week' | 'month' | 'year' }
    }[]
  >
  purchaseProduct(id: string): Promise<boolean>
  restoreCompletedTransactions(): void
  finishTransactionByDate(date: string): void
  onTransactions(listener: (transactions: MasTransaction[]) => void): void
}

export interface MasTransaction {
  transactionDate: string
  transactionState: 'purchasing' | 'purchased' | 'failed' | 'restored' | 'deferred'
  errorCode: number
  payment: { productIdentifier: string }
}

interface MasRecord {
  version: 1
  /** Latest purchased / restored / renewed transaction date per product id (ISO). */
  latest: Record<string, string>
  /** Product ids waiting for Ask to Buy approval. */
  deferred: string[]
}

export interface MasPurchaseServiceOptions {
  enabled: boolean
  iap: InAppPurchasePort | null
  readRecord: () => unknown
  writeRecord: (record: MasRecord) => void
  onChanged: () => void
  now?: () => number
  openManageUrl: (url: string) => Promise<void>
  restoreQuietMs?: number
}

const DAY_MS = 24 * 60 * 60 * 1000
/** SKErrorPaymentCancelled. */
const PAYMENT_CANCELLED = 2
const MANAGE_URL = 'https://apps.apple.com/account/subscriptions'

function periodEnd(dateMs: number, product: PremiumProduct): number {
  const d = new Date(dateMs)
  if (product.period === 'P1Y') d.setUTCFullYear(d.getUTCFullYear() + 1)
  else d.setUTCMonth(d.getUTCMonth() + 1)
  return d.getTime()
}

function parseRecord(raw: unknown): MasRecord {
  const empty: MasRecord = { version: 1, latest: {}, deferred: [] }
  if (typeof raw !== 'object' || raw === null) return empty
  const r = raw as Partial<MasRecord>
  if (r.version !== 1 || typeof r.latest !== 'object' || r.latest === null) return empty
  const latest: Record<string, string> = {}
  for (const [id, date] of Object.entries(r.latest)) if (typeof date === 'string' && Number.isFinite(Date.parse(date))) latest[id] = date
  const deferred = Array.isArray(r.deferred) ? r.deferred.filter((x): x is string => typeof x === 'string') : []
  return { version: 1, latest, deferred }
}

export function createMasPurchaseService(options: MasPurchaseServiceOptions) {
  const now = options.now ?? Date.now
  const products = productsForStore('apple')
  const ours = new Set(products.map((p) => p.storeProductId))
  const iap = options.enabled ? options.iap : null
  const record: MasRecord = parseRecord(options.readRecord())
  let busy = false
  const waiters = new Set<(t: MasTransaction[]) => void>()

  function save(): void {
    try {
      options.writeRecord(record)
    } catch {
      // kept in memory for this run
    }
  }

  /** Records and finishes our transactions; true when anything changed. */
  function absorb(transactions: MasTransaction[]): boolean {
    let changed = false
    for (const t of transactions) {
      const id = t.payment.productIdentifier
      if (!ours.has(id)) continue
      if (t.transactionState === 'purchased' || t.transactionState === 'restored') {
        const at = Date.parse(t.transactionDate)
        const prev = record.latest[id] ? Date.parse(record.latest[id]!) : -Infinity
        if (Number.isFinite(at) && at > prev) {
          record.latest[id] = new Date(at).toISOString()
          changed = true
        }
        if (record.deferred.includes(id)) {
          record.deferred = record.deferred.filter((x) => x !== id)
          changed = true
        }
        iap?.finishTransactionByDate(t.transactionDate)
      } else if (t.transactionState === 'deferred') {
        if (!record.deferred.includes(id)) {
          record.deferred.push(id)
          changed = true
        }
      } else if (t.transactionState === 'failed') {
        iap?.finishTransactionByDate(t.transactionDate)
      }
    }
    if (changed) save()
    return changed
  }

  iap?.onTransactions((transactions) => {
    const changed = absorb(transactions)
    for (const w of [...waiters]) w(transactions)
    if (changed && !busy) options.onChanged()
  })

  function idsOf(input: unknown): string[] {
    const ids = Array.isArray(input) ? input.filter((x): x is string => typeof x === 'string' && ours.has(x)) : []
    return [...new Set(ids)]
  }

  function evidence(ids: string[]): HostPurchaseEvidence {
    if (!iap || products.length === 0) return { kind: 'unavailable' }
    const t = now()
    let best: { id: string; end: number } | null = null
    for (const product of products) {
      if (!ids.includes(product.storeProductId)) continue
      const date = record.latest[product.storeProductId]
      if (!date) continue
      const end = periodEnd(Date.parse(date), product)
      if (end + DAY_MS > t && (!best || end > best.end)) best = { id: product.storeProductId, end }
    }
    if (best) {
      return { kind: 'owned', store: 'apple', productId: best.id, inGrace: false, expiresAt: new Date(best.end).toISOString(), acknowledged: true }
    }
    const pending = record.deferred.find((id) => ids.includes(id))
    if (pending) return { kind: 'pending', store: 'apple', productId: pending }
    return { kind: 'none', store: 'apple' }
  }

  function waitFor(match: (t: MasTransaction[]) => boolean, timeoutMs: number): Promise<MasTransaction[] | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(listener)
        resolve(null)
      }, timeoutMs)
      const listener = (t: MasTransaction[]) => {
        if (!match(t)) return
        clearTimeout(timer)
        waiters.delete(listener)
        resolve(t)
      }
      waiters.add(listener)
    })
  }

  return {
    store(): 'apple' | null {
      return iap && iap.canMakePayments() ? 'apple' : null
    },

    status(input: unknown): HostPurchaseEvidence {
      return evidence(idsOf(input))
    },

    async offers(input: unknown): Promise<{ ok: true; offers: HostOffer[] } | { ok: false; code: 'UNAVAILABLE' | 'STORE_ERROR' }> {
      const ids = idsOf(input)
      if (!iap || ids.length === 0) return { ok: false, code: 'UNAVAILABLE' }
      try {
        const list = await iap.getProducts(ids)
        return {
          ok: true,
          offers: list
            .filter((p) => ids.includes(p.productIdentifier) && p.price > 0)
            .map((p) => {
              const sp = p.subscriptionPeriod
              const period: HostOffer['period'] =
                sp?.numberOfUnits === 1 && sp.unit === 'month' ? 'P1M' : sp?.numberOfUnits === 1 && sp.unit === 'year' ? 'P1Y' : 'other'
              return { productId: p.productIdentifier, formattedPrice: p.formattedPrice, priceMicros: Math.round(p.price * 1_000_000), currency: p.currencyCode, period }
            }),
        }
      } catch {
        return { ok: false, code: 'STORE_ERROR' }
      }
    },

    async buy(input: unknown, productId: unknown): Promise<HostBuyResult> {
      const ids = idsOf(input)
      if (!iap) return { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } }
      if (typeof productId !== 'string' || !ids.includes(productId)) return { outcome: 'error', code: 'STORE_ERROR', evidence: evidence(ids) }
      if (busy) return { outcome: 'error', code: 'BUSY', evidence: evidence(ids) }
      if (!iap.canMakePayments()) return { outcome: 'error', code: 'NOT_ALLOWED', evidence: evidence(ids) }
      const before = evidence(ids)
      if (before.kind === 'owned' && before.productId === productId) return { outcome: 'already_owned', evidence: before }
      busy = true
      try {
        const settled = waitFor(
          (list) => list.some((t) => t.payment.productIdentifier === productId && t.transactionState !== 'purchasing'),
          10 * 60 * 1000,
        )
        const added = await iap.purchaseProduct(productId).catch(() => false)
        if (!added) return { outcome: 'error', code: 'STORE_ERROR', evidence: evidence(ids) }
        const list = await settled
        const t = list?.find((x) => x.payment.productIdentifier === productId && x.transactionState !== 'purchasing')
        const after = evidence(ids)
        if (!t) return { outcome: 'error', code: 'STORE_ERROR', evidence: after }
        if (t.transactionState === 'purchased' || t.transactionState === 'restored') return { outcome: 'purchased', evidence: after }
        if (t.transactionState === 'deferred') return { outcome: 'pending', evidence: after }
        return t.errorCode === PAYMENT_CANCELLED ? { outcome: 'cancelled', evidence: after } : { outcome: 'error', code: 'STORE_ERROR', evidence: after }
      } finally {
        busy = false
      }
    },

    async restore(input: unknown): Promise<HostBuyResult> {
      const ids = idsOf(input)
      if (!iap) return { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } }
      // StoreKit 1 sends restored transactions in batches and no "finished" signal through Electron: wait until it has
      // been quiet for a moment (or nothing arrives at all).
      const quiet = options.restoreQuietMs ?? 4_000
      // Real time here (not `now`): this is a wait, not an entitlement decision.
      const clock = Date.now
      let last = clock()
      const off = (list: MasTransaction[]) => {
        if (list.some((t) => t.transactionState === 'restored')) last = clock()
      }
      waiters.add(off)
      try {
        iap.restoreCompletedTransactions()
        const started = clock()
        while (clock() - last < quiet && clock() - started < 60_000) await new Promise((r) => setTimeout(r, 250))
      } finally {
        waiters.delete(off)
      }
      const after = evidence(ids)
      return { outcome: after.kind === 'owned' ? 'already_owned' : after.kind === 'pending' ? 'pending' : 'cancelled', evidence: after }
    },

    async manage(): Promise<{ ok: boolean }> {
      if (!iap) return { ok: false }
      try {
        await options.openManageUrl(MANAGE_URL)
        return { ok: true }
      } catch {
        return { ok: false }
      }
    },
  }
}

export type MasPurchaseService = ReturnType<typeof createMasPurchaseService>
