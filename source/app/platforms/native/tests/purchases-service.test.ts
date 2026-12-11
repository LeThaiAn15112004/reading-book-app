/**
 * Spec 025 T022: the host `purchases` service on a fake SDK — unavailable without the store, finish-before-owned,
 * pending never finished, buy outcomes (purchased / cancelled / pending / error / BUSY / already owned), restore,
 * offers mapping, product id validation.
 */
import { describe, expect, it } from 'vitest'
import { createPurchasesService } from '../host/purchases-service'
import type { PurchasesSdk, SdkActive, SdkProduct, SdkPurchase } from '../host/purchases-sdk'

const MONTHLY = 'readmate.apple.monthly.ios'
const YEARLY = 'readmate.apple.yearly.ios'
const IDS = [MONTHLY, YEARLY]

class FakeSdk implements PurchasesSdk {
  connected = true
  products: SdkProduct[] = [
    { id: MONTHLY, displayPrice: '$2.99', price: 2.99, currency: 'USD', periodUnit: 'month', periodCount: 1 },
    { id: YEARLY, displayPrice: '$19.99', price: 19.99, currency: 'USD', periodUnit: 'year', periodCount: 1 },
  ]
  available: SdkPurchase[] = []
  active: SdkActive[] = []
  finished: string[] = []
  requested: string[] = []
  restored = 0
  onRequest: (id: string) => void = () => {}
  private updated = new Set<(p: SdkPurchase) => void>()
  private errors = new Set<(e: { cancelled: boolean; code: string; productId: string | null }) => void>()

  connect = async () => this.connected
  fetchSubscriptions = async (ids: string[]) => this.products.filter((p) => ids.includes(p.id))
  activeSubscriptions = async (ids: string[]) => this.active.filter((a) => ids.includes(a.productId))
  availablePurchases = async () => this.available
  request = async (id: string) => {
    this.requested.push(id)
    this.onRequest(id)
  }
  finish = async (p: SdkPurchase) => {
    this.finished.push(p.productId)
  }
  restore = async () => {
    this.restored += 1
  }
  manage = async () => {}
  onUpdated(listener: (p: SdkPurchase) => void) {
    this.updated.add(listener)
    return () => this.updated.delete(listener)
  }
  onError(listener: (e: { cancelled: boolean; code: string; productId: string | null }) => void) {
    this.errors.add(listener)
    return () => this.errors.delete(listener)
  }
  emitUpdated(p: SdkPurchase) {
    for (const l of [...this.updated]) l(p)
  }
  emitError(e: { cancelled: boolean; code: string; productId: string | null }) {
    for (const l of [...this.errors]) l(e)
  }
}

function setup(sdk: FakeSdk | null = new FakeSdk()) {
  const events: unknown[] = []
  const service = createPurchasesService({ sdk, platform: 'ios', emit: (e) => events.push(e) })
  return { sdk: sdk!, service, events }
}

const purchased = (productId: string): SdkPurchase => ({ productId, state: 'purchased', expiresAt: null, raw: {} })

describe('purchases service', () => {
  it('no SDK (Expo Go) → unavailable everywhere', async () => {
    const { service } = setup(null)
    expect(await service.status({ productIds: IDS })).toEqual({ kind: 'unavailable' })
    expect(await service.offers({ productIds: IDS })).toEqual({ ok: false, code: 'UNAVAILABLE' })
    expect((await service.buy({ productIds: IDS, productId: MONTHLY })).code).toBe('UNAVAILABLE')
  })

  it('rejects bad product ids', async () => {
    const { service } = setup()
    await expect(service.status({ productIds: [] })).rejects.toThrow()
    await expect(service.status({ productIds: ['a b'] })).rejects.toThrow()
    await expect(service.buy({ productIds: IDS, productId: 'other' })).rejects.toThrow()
  })

  it('finishes our purchased transactions before reporting owned; never finishes pending or foreign ones', async () => {
    const { sdk, service } = setup()
    sdk.available = [purchased(YEARLY), { ...purchased(MONTHLY), state: 'pending' }, purchased('someone.else')]
    sdk.active = [{ productId: YEARLY, isActive: true, expiresAt: Date.parse('2027-12-10T00:00:00Z'), inGrace: false }]
    const e = await service.status({ productIds: IDS })
    expect(sdk.finished).toEqual([YEARLY])
    expect(e).toEqual({ kind: 'owned', store: 'apple', productId: YEARLY, inGrace: false, expiresAt: '2027-12-10T00:00:00.000Z', acknowledged: true })
  })

  it('pending only → pending; nothing → none; grace is reported', async () => {
    const { sdk, service } = setup()
    sdk.available = [{ ...purchased(MONTHLY), state: 'pending' }]
    expect(await service.status({ productIds: IDS })).toEqual({ kind: 'pending', store: 'apple', productId: MONTHLY })
    sdk.available = []
    expect(await service.status({ productIds: IDS })).toEqual({ kind: 'none', store: 'apple' })
    sdk.active = [{ productId: MONTHLY, isActive: true, expiresAt: null, inGrace: true }]
    expect(await service.status({ productIds: IDS })).toMatchObject({ kind: 'owned', inGrace: true })
  })

  it('store failure → error (the WebView then keeps its offline record)', async () => {
    const { sdk, service } = setup()
    sdk.availablePurchases = async () => {
      throw new Error('offline')
    }
    expect(await service.status({ productIds: IDS })).toEqual({ kind: 'error' })
  })

  it('offers: periods mapped, prices in micros', async () => {
    const { service } = setup()
    expect(await service.offers({ productIds: IDS })).toEqual({
      ok: true,
      offers: [
        { productId: MONTHLY, formattedPrice: '$2.99', priceMicros: 2_990_000, currency: 'USD', period: 'P1M' },
        { productId: YEARLY, formattedPrice: '$19.99', priceMicros: 19_990_000, currency: 'USD', period: 'P1Y' },
      ],
    })
  })

  it('buy → purchased: finished, then owned', async () => {
    const { sdk, service } = setup()
    sdk.onRequest = (id) =>
      queueMicrotask(() => {
        sdk.active = [{ productId: id, isActive: true, expiresAt: null, inGrace: false }]
        sdk.emitUpdated(purchased(id))
      })
    const r = await service.buy({ productIds: IDS, productId: YEARLY })
    expect(r.outcome).toBe('purchased')
    expect(sdk.finished).toContain(YEARLY)
    expect(r.evidence.kind).toBe('owned')
  })

  it('buy → cancelled / store error / pending', async () => {
    const { sdk, service } = setup()
    sdk.onRequest = (id) => queueMicrotask(() => sdk.emitError({ cancelled: true, code: 'user-cancelled', productId: id }))
    expect((await service.buy({ productIds: IDS, productId: MONTHLY })).outcome).toBe('cancelled')
    sdk.onRequest = (id) => queueMicrotask(() => sdk.emitError({ cancelled: false, code: 'network-error', productId: id }))
    expect(await service.buy({ productIds: IDS, productId: MONTHLY })).toMatchObject({ outcome: 'error', code: 'NETWORK' })
    sdk.onRequest = (id) => queueMicrotask(() => sdk.emitUpdated({ ...purchased(id), state: 'pending' }))
    expect((await service.buy({ productIds: IDS, productId: MONTHLY })).outcome).toBe('pending')
    expect(sdk.finished).toEqual([])
  })

  it('one sheet at a time; owning the same plan answers already_owned without a sheet', async () => {
    const { sdk, service } = setup()
    let release: () => void = () => {}
    sdk.onRequest = (id) => {
      release = () => sdk.emitError({ cancelled: true, code: 'user-cancelled', productId: id })
    }
    const first = service.buy({ productIds: IDS, productId: MONTHLY })
    await new Promise((r) => setTimeout(r, 0))
    expect((await service.buy({ productIds: IDS, productId: YEARLY })).code).toBe('BUSY')
    release()
    await first
    sdk.active = [{ productId: MONTHLY, isActive: true, expiresAt: null, inGrace: false }]
    const requests = sdk.requested.length
    expect((await service.buy({ productIds: IDS, productId: MONTHLY })).outcome).toBe('already_owned')
    expect(sdk.requested.length).toBe(requests)
  })

  it('restore: asks the store, then reports what is owned', async () => {
    const { sdk, service } = setup()
    expect((await service.restore({ productIds: IDS })).outcome).toBe('cancelled')
    sdk.active = [{ productId: YEARLY, isActive: true, expiresAt: null, inGrace: false }]
    expect((await service.restore({ productIds: IDS })).outcome).toBe('already_owned')
    expect(sdk.restored).toBe(2)
  })

  it('a purchase outside a sheet (renewal, Ask to Buy) is finished and announced', async () => {
    const { sdk, service, events } = setup()
    await service.status({ productIds: IDS })
    sdk.emitUpdated(purchased(MONTHLY))
    await new Promise((r) => setTimeout(r, 0))
    expect(sdk.finished).toEqual([MONTHLY])
    expect(events).toEqual([{ kind: 'changed' }])
  })
})
