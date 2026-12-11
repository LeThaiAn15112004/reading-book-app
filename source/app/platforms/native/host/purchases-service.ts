/**
 * Spec 025 (contracts/purchase-port.md "Phone host service", research R4 / R8): the host service `purchases.*`. It asks
 * the store (StoreKit 2 on iPhone, Play Billing on Android) through `purchases-sdk.ts` and answers plain evidence; the
 * WebView derives the entitlement with the core rules (the host imports no `@core`).
 *
 * Rules that must not be "simplified":
 *   - a purchased transaction of OUR products is finished / acknowledged BEFORE it is reported as owned, on every
 *     check (start, foreground, restore, the purchase listener) — Play refunds unacknowledged purchases (R8);
 *   - pending purchases are never finished;
 *   - one purchase sheet at a time (`BUSY`);
 *   - product ids come from the WebView and are validated; nothing else from the page reaches the store.
 */
import { argsObject } from './rpc'
import { HostServiceError } from './protocol'
import type { PurchasesSdk, SdkPurchase } from './purchases-sdk'
import type { HostBuyResult, HostOffer, HostPurchaseEvidence, PurchaseStoreName, PurchasesEvent } from './purchases-types'

export interface PurchasesServiceOptions {
  sdk: PurchasesSdk | null
  platform: 'ios' | 'android'
  emit: (event: PurchasesEvent) => void
}

const PRODUCT_ID = /^[A-Za-z0-9._-]{1,100}$/

function productIdsOf(args: unknown): string[] {
  const ids = argsObject(args).productIds
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 8 || !ids.every((id) => typeof id === 'string' && PRODUCT_ID.test(id))) {
    throw new HostServiceError('INVALID_ARGUMENT', 'productIds must be 1–8 product ids')
  }
  return [...new Set(ids as string[])]
}

function productIdOf(args: unknown, ids: string[]): string {
  const id = argsObject(args).productId
  if (typeof id !== 'string' || !ids.includes(id)) throw new HostServiceError('INVALID_ARGUMENT', 'productId must be one of productIds')
  return id
}

export function createPurchasesService(options: PurchasesServiceOptions) {
  const { sdk, emit } = options
  const store: PurchaseStoreName = options.platform === 'ios' ? 'apple' : 'play'
  let busy = false
  let known = new Set<string>()

  async function ready(): Promise<boolean> {
    if (!sdk) return false
    try {
      return await sdk.connect()
    } catch {
      return false
    }
  }

  /** Finishes every purchased transaction of ours; answers the product ids still pending. */
  async function settle(purchases: SdkPurchase[], ids: string[]): Promise<string[]> {
    const pending: string[] = []
    for (const p of purchases) {
      if (!ids.includes(p.productId)) continue
      if (p.state === 'pending') pending.push(p.productId)
      else if (p.state === 'purchased') await sdk!.finish(p)
    }
    return pending
  }

  async function evidence(ids: string[]): Promise<HostPurchaseEvidence> {
    if (!(await ready())) return { kind: 'unavailable' }
    try {
      const pending = await settle(await sdk!.availablePurchases(), ids)
      const active = (await sdk!.activeSubscriptions(ids)).filter((s) => s.isActive && ids.includes(s.productId))
      // The latest-expiring active subscription decides (monthly ↔ yearly switches overlap briefly).
      active.sort((a, b) => (b.expiresAt ?? Infinity) - (a.expiresAt ?? Infinity))
      const best = active[0]
      if (best) {
        return {
          kind: 'owned',
          store,
          productId: best.productId,
          inGrace: best.inGrace,
          expiresAt: best.expiresAt === null ? null : new Date(best.expiresAt).toISOString(),
          acknowledged: true,
        }
      }
      if (pending[0]) return { kind: 'pending', store, productId: pending[0] }
      return { kind: 'none', store }
    } catch {
      return { kind: 'error' }
    }
  }

  // Purchases that arrive outside a sheet (renewals, Ask to Buy approvals, a purchase finished after a kill).
  sdk?.onUpdated((p) => {
    if (busy || !known.has(p.productId)) return
    void (async () => {
      if (p.state === 'purchased') {
        try {
          await sdk.finish(p)
        } catch {
          // finished again at the next check
        }
      }
      emit({ kind: 'changed' })
    })()
  })

  const service = {
    async status(args: unknown): Promise<HostPurchaseEvidence> {
      const ids = productIdsOf(args)
      known = new Set(ids)
      return evidence(ids)
    },

    async offers(args: unknown): Promise<{ ok: true; offers: HostOffer[] } | { ok: false; code: 'UNAVAILABLE' | 'STORE_ERROR' }> {
      const ids = productIdsOf(args)
      if (!(await ready())) return { ok: false, code: 'UNAVAILABLE' }
      try {
        const products = await sdk!.fetchSubscriptions(ids)
        return {
          ok: true,
          offers: products
            .filter((p) => ids.includes(p.id) && p.price !== null && p.price > 0)
            .map((p) => ({
              productId: p.id,
              formattedPrice: p.displayPrice,
              priceMicros: Math.round((p.price as number) * 1_000_000),
              currency: p.currency,
              period: p.periodCount === 1 && p.periodUnit === 'month' ? 'P1M' : p.periodCount === 1 && p.periodUnit === 'year' ? 'P1Y' : 'other',
            })),
        }
      } catch {
        return { ok: false, code: 'STORE_ERROR' }
      }
    },

    async buy(args: unknown): Promise<HostBuyResult> {
      const ids = productIdsOf(args)
      const productId = productIdOf(args, ids)
      known = new Set(ids)
      if (!(await ready())) return { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } }
      if (busy) return { outcome: 'error', code: 'BUSY', evidence: await evidence(ids) }
      const before = await evidence(ids)
      if (before.kind === 'owned' && before.productId === productId) return { outcome: 'already_owned', evidence: before }
      busy = true
      const offs: (() => void)[] = []
      try {
        const outcome = await new Promise<HostBuyResult['outcome'] | { error: string }>((resolve) => {
          offs.push(
            sdk!.onUpdated((p) => {
              if (p.productId !== productId) return
              if (p.state === 'pending') resolve('pending')
              else if (p.state === 'purchased') {
                sdk!.finish(p).then(
                  () => resolve('purchased'),
                  () => resolve('purchased'),
                )
              }
            }),
            sdk!.onError((e) => {
              if (e.productId !== null && e.productId !== productId) return
              resolve(e.cancelled ? 'cancelled' : { error: e.code })
            }),
          )
          sdk!.request(productId).catch((e: unknown) => resolve({ error: String((e as { code?: unknown })?.code ?? 'request') }))
        })
        const after = await evidence(ids)
        if (typeof outcome === 'string') return { outcome, evidence: after }
        const code = /not.?allowed|deferred|parental/i.test(outcome.error) ? 'NOT_ALLOWED' : /network/i.test(outcome.error) ? 'NETWORK' : 'STORE_ERROR'
        return { outcome: 'error', code, evidence: after }
      } finally {
        for (const off of offs) off()
        busy = false
      }
    },

    async restore(args: unknown): Promise<HostBuyResult> {
      const ids = productIdsOf(args)
      known = new Set(ids)
      if (!(await ready())) return { outcome: 'error', code: 'UNAVAILABLE', evidence: { kind: 'unavailable' } }
      try {
        await sdk!.restore()
      } catch {
        return { outcome: 'error', code: 'STORE_ERROR', evidence: await evidence(ids) }
      }
      const after = await evidence(ids)
      return { outcome: after.kind === 'owned' ? 'already_owned' : after.kind === 'pending' ? 'pending' : 'cancelled', evidence: after }
    },

    async manage(): Promise<{ ok: boolean }> {
      if (!(await ready())) return { ok: false }
      try {
        await sdk!.manage()
        return { ok: true }
      } catch {
        return { ok: false }
      }
    },
  }
  return service
}
