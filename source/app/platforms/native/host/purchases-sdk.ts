/**
 * Spec 025 (research R4): the ONE file that loads `expo-iap` (StoreKit 2 on iPhone, Play Billing on Android). Loaded with
 * a guarded `require` inside `createPurchasesSdk()`, never a static `import`: in Expo Go the native module is absent and
 * importing it throws. Without it the function returns `null` and the service answers `unavailable`.
 *
 * No rule lives here: the service decides; this is a thin, fakeable port over the package.
 */
export interface SdkProduct {
  id: string
  displayPrice: string
  price: number | null
  currency: string
  /** iOS `subscriptionPeriodUnitIOS`; Android: from the base plan's billing period. */
  periodUnit: 'month' | 'year' | 'other'
  periodCount: number
}

export interface SdkPurchase {
  productId: string
  state: 'purchased' | 'pending' | 'unknown'
  expiresAt: number | null
  /** The package's own object, handed back to `finish` unchanged. */
  raw: unknown
}

export interface SdkActive {
  productId: string
  isActive: boolean
  expiresAt: number | null
  inGrace: boolean
}

export interface PurchasesSdk {
  connect(): Promise<boolean>
  fetchSubscriptions(productIds: string[]): Promise<SdkProduct[]>
  activeSubscriptions(productIds: string[]): Promise<SdkActive[]>
  availablePurchases(): Promise<SdkPurchase[]>
  /** Starts the store sheet; the outcome arrives through `onUpdated` / `onError`. */
  request(productId: string): Promise<void>
  finish(purchase: SdkPurchase): Promise<void>
  restore(): Promise<void>
  manage(): Promise<void>
  onUpdated(listener: (purchase: SdkPurchase) => void): () => void
  onError(listener: (error: { cancelled: boolean; code: string; productId: string | null }) => void): () => void
}

type ExpoIap = typeof import('expo-iap')

function parsePeriod(unit: unknown, count: unknown): Pick<SdkProduct, 'periodUnit' | 'periodCount'> {
  const n = typeof count === 'string' ? Number(count) : typeof count === 'number' ? count : 1
  const periodCount = Number.isFinite(n) && n > 0 ? n : 1
  return { periodUnit: unit === 'month' || unit === 'year' ? unit : 'other', periodCount }
}

/** ISO-8601 billing period of a Play base plan (`P1M`, `P1Y`) → unit + count. */
function parseIsoPeriod(iso: unknown): Pick<SdkProduct, 'periodUnit' | 'periodCount'> {
  const m = typeof iso === 'string' ? /^P(\d+)([MY])$/.exec(iso) : null
  if (!m) return { periodUnit: 'other', periodCount: 1 }
  return { periodUnit: m[2] === 'M' ? 'month' : 'year', periodCount: Number(m[1]) }
}

function toPurchase(p: Record<string, unknown>): SdkPurchase {
  const state = p.purchaseState === 'purchased' || p.purchaseState === 'pending' ? p.purchaseState : 'unknown'
  const exp = typeof p.expirationDateIOS === 'number' ? p.expirationDateIOS : null
  return { productId: String(p.productId ?? ''), state, expiresAt: exp, raw: p }
}

export function createPurchasesSdk(): PurchasesSdk | null {
  let iap: ExpoIap
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    iap = require('expo-iap') as ExpoIap
    if (!iap || typeof iap.initConnection !== 'function') return null
  } catch {
    return null
  }
  let connected: Promise<boolean> | null = null
  return {
    connect() {
      connected ??= iap.initConnection().then(
        (ok) => ok !== false,
        () => {
          connected = null
          return false
        },
      )
      return connected
    },
    async fetchSubscriptions(productIds) {
      const list = ((await iap.fetchProducts({ skus: productIds, type: 'subs' })) ?? []) as unknown as Record<string, unknown>[]
      return list.map((p) => {
        const android = Array.isArray(p.subscriptionOfferDetailsAndroid) ? (p.subscriptionOfferDetailsAndroid as Record<string, unknown>[]) : null
        const phase = android?.[0]?.pricingPhases as { pricingPhaseList?: { billingPeriod?: string }[] } | undefined
        const period = android
          ? parseIsoPeriod(phase?.pricingPhaseList?.[phase.pricingPhaseList.length - 1]?.billingPeriod)
          : parsePeriod(p.subscriptionPeriodUnitIOS, p.subscriptionPeriodNumberIOS)
        return {
          id: String(p.id),
          displayPrice: String(p.displayPrice ?? ''),
          price: typeof p.price === 'number' ? p.price : null,
          currency: String(p.currency ?? ''),
          ...period,
        }
      })
    },
    async activeSubscriptions(productIds) {
      const list = (await iap.getActiveSubscriptions(productIds)) ?? []
      return list.map((s) => {
        const renewal = s.renewalInfoIOS
        const graceUntil = typeof renewal?.gracePeriodExpirationDate === 'number' ? renewal.gracePeriodExpirationDate : null
        return {
          productId: s.productId,
          isActive: s.isActive,
          expiresAt: typeof s.expirationDateIOS === 'number' ? s.expirationDateIOS : graceUntil,
          inGrace: renewal?.isInBillingRetry === true || graceUntil !== null,
        }
      })
    },
    async availablePurchases() {
      const list = ((await iap.getAvailablePurchases()) ?? []) as unknown as Record<string, unknown>[]
      return list.map(toPurchase)
    },
    async request(productId) {
      await iap.requestPurchase({ request: { apple: { sku: productId }, google: { skus: [productId] } }, type: 'subs' } as never)
    },
    async finish(purchase) {
      await iap.finishTransaction({ purchase: purchase.raw as never, isConsumable: false })
    },
    async restore() {
      await iap.restorePurchases()
    },
    async manage() {
      await iap.deepLinkToSubscriptions({} as never)
    },
    onUpdated(listener) {
      const sub = iap.purchaseUpdatedListener((p) => listener(toPurchase(p as unknown as Record<string, unknown>)))
      return () => sub.remove()
    },
    onError(listener) {
      const sub = iap.purchaseErrorListener((e) =>
        listener({ cancelled: iap.isUserCancelledError(e), code: String(e.code), productId: e.productId ?? null }),
      )
      return () => sub.remove()
    },
  }
}
