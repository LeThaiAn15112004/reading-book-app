/**
 * Spec 025 (Mac App Store, Electron `inAppPurchase`): the REAL Main `mas-purchase-service` with a fake StoreKit 1 port —
 * automated, Node only.
 *
 *   npm run spike:premium:main
 *
 * Checks:
 *   1. no port (not a Mac App Store build) → unavailable everywhere;
 *   2. offers: only our products, periods mapped, prices in micros;
 *   3. buy → purchased: transaction finished, recorded, owned until date + period (+1 day);
 *   4. buy → cancelled (SKErrorPaymentCancelled) / failed / deferred (Ask to Buy → pending, not finished);
 *   5. one sheet at a time (BUSY); owning the plan answers already_owned without a sheet;
 *   6. a renewal arriving at start (replayed transaction) extends ownership and announces a change;
 *   7. expiry: one day after the period without a renewal → none;
 *   8. restore picks up restored transactions; a corrupt record file is ignored; foreign products are ignored.
 */
import assert from 'node:assert/strict'

const { createMasPurchaseService } = await import('../../purchases/mas-purchase-service.ts')

const MONTHLY = 'readmate.apple.monthly.ios'
const YEARLY = 'readmate.apple.yearly.ios'
const IDS = [MONTHLY, YEARLY]
const DAY = 24 * 60 * 60 * 1000

function fakePort() {
  const listeners = []
  const port = {
    finished: [],
    purchases: [],
    restoreCalls: 0,
    onPurchase: () => {},
    canMakePayments: () => true,
    getProducts: async (ids) =>
      [
        { productIdentifier: MONTHLY, formattedPrice: '$2.99', price: 2.99, currencyCode: 'USD', subscriptionPeriod: { numberOfUnits: 1, unit: 'month' } },
        { productIdentifier: YEARLY, formattedPrice: '$19.99', price: 19.99, currencyCode: 'USD', subscriptionPeriod: { numberOfUnits: 1, unit: 'year' } },
        { productIdentifier: 'other.app', formattedPrice: '$1', price: 1, currencyCode: 'USD' },
      ].filter((p) => ids.includes(p.productIdentifier)),
    purchaseProduct: async (id) => {
      port.purchases.push(id)
      setTimeout(() => port.onPurchase(id), 0)
      return true
    },
    restoreCompletedTransactions: () => {
      port.restoreCalls += 1
      setTimeout(() => port.onRestore?.(), 0)
    },
    finishTransactionByDate: (date) => port.finished.push(date),
    onTransactions: (l) => listeners.push(l),
    emit: (transactions) => listeners.forEach((l) => l(transactions)),
  }
  return port
}

const tx = (productIdentifier, transactionState, transactionDate, errorCode = 0) => ({ productIdentifier, transactionState, transactionDate, errorCode, payment: { productIdentifier } })

function make({ port = fakePort(), record, now = () => Date.parse('2026-12-11T00:00:00Z') } = {}) {
  const written = []
  let changed = 0
  const service = createMasPurchaseService({
    enabled: true,
    iap: port,
    readRecord: () => record,
    writeRecord: (r) => written.push(structuredClone(r)),
    onChanged: () => changed++,
    now,
    openManageUrl: async () => {},
    restoreQuietMs: 30,
  })
  return { service, port, written, changes: () => changed }
}

// 1
{
  const s = createMasPurchaseService({ enabled: true, iap: null, readRecord: () => undefined, writeRecord: () => {}, onChanged: () => {}, openManageUrl: async () => {} })
  assert.equal(s.store(), null)
  assert.deepEqual(s.status(IDS), { kind: 'unavailable' })
  assert.deepEqual(await s.offers(IDS), { ok: false, code: 'UNAVAILABLE' })
  assert.equal((await s.buy(IDS, MONTHLY)).code, 'UNAVAILABLE')
  console.log('1 ok  not a Mac App Store build → unavailable')
}

// 2
{
  const { service } = make()
  assert.deepEqual(await service.offers([...IDS, 'other.app']), {
    ok: true,
    offers: [
      { productId: MONTHLY, formattedPrice: '$2.99', priceMicros: 2_990_000, currency: 'USD', period: 'P1M' },
      { productId: YEARLY, formattedPrice: '$19.99', priceMicros: 19_990_000, currency: 'USD', period: 'P1Y' },
    ],
  })
  console.log('2 ok  offers')
}

// 3
{
  const { service, port, written } = make()
  port.onPurchase = (id) => port.emit([tx(id, 'purchasing', ''), tx(id, 'purchased', '2026-12-11T00:00:00Z')])
  const r = await service.buy(IDS, MONTHLY)
  assert.equal(r.outcome, 'purchased')
  assert.deepEqual(port.finished, ['2026-12-11T00:00:00Z'])
  assert.equal(written.at(-1).latest[MONTHLY], '2026-12-11T00:00:00.000Z')
  assert.deepEqual(r.evidence, { kind: 'owned', store: 'apple', productId: MONTHLY, inGrace: false, expiresAt: '2027-01-11T00:00:00.000Z', acknowledged: true })
  console.log('3 ok  buy → purchased, finished, recorded')
}

// 4
{
  const { service, port } = make()
  port.onPurchase = (id) => port.emit([tx(id, 'failed', '2026-12-11T00:00:01Z', 2)])
  assert.equal((await service.buy(IDS, MONTHLY)).outcome, 'cancelled')
  port.onPurchase = (id) => port.emit([tx(id, 'failed', '2026-12-11T00:00:02Z', 0)])
  assert.deepEqual((await service.buy(IDS, MONTHLY)).code, 'STORE_ERROR')
  port.onPurchase = (id) => port.emit([tx(id, 'deferred', '2026-12-11T00:00:03Z')])
  const r = await service.buy(IDS, YEARLY)
  assert.equal(r.outcome, 'pending')
  assert.deepEqual(r.evidence, { kind: 'pending', store: 'apple', productId: YEARLY })
  assert.ok(!port.finished.includes('2026-12-11T00:00:03Z'), 'a deferred transaction is never finished')
  console.log('4 ok  cancelled / failed / deferred')
}

// 5
{
  const { service, port } = make()
  port.onPurchase = () => {}
  const first = service.buy(IDS, MONTHLY)
  await new Promise((r) => setTimeout(r, 5))
  assert.equal((await service.buy(IDS, YEARLY)).code, 'BUSY')
  port.emit([tx(MONTHLY, 'purchased', '2026-12-11T00:00:00Z')])
  await first
  const sheets = port.purchases.length
  assert.equal((await service.buy(IDS, MONTHLY)).outcome, 'already_owned')
  assert.equal(port.purchases.length, sheets)
  console.log('5 ok  BUSY / already_owned')
}

// 6 + 7
{
  let t = Date.parse('2027-01-11T12:00:00Z')
  const { service, port, changes } = make({ record: { version: 1, latest: { [MONTHLY]: '2026-12-11T00:00:00.000Z' }, deferred: [] }, now: () => t })
  assert.equal(service.status(IDS).kind, 'owned', 'inside the one-day slack')
  t = Date.parse('2027-01-13T00:00:00Z')
  assert.equal(service.status(IDS).kind, 'none', 'expired without a renewal')
  port.emit([tx(MONTHLY, 'purchased', '2027-01-11T00:00:00Z')])
  assert.equal(changes(), 1)
  assert.deepEqual(service.status(IDS), { kind: 'owned', store: 'apple', productId: MONTHLY, inGrace: false, expiresAt: '2027-02-11T00:00:00.000Z', acknowledged: true })
  console.log('6 ok  renewal replayed at start extends ownership; 7 ok expiry')
}

// 8
{
  const { service, port } = make({ record: { version: 1, latest: { [YEARLY]: 'not a date' }, deferred: 'x' } })
  assert.equal(service.status(IDS).kind, 'none', 'corrupt entries are ignored')
  port.onRestore = () => port.emit([tx(YEARLY, 'restored', '2026-06-01T00:00:00Z'), tx('other.app', 'restored', '2026-12-01T00:00:00Z')])
  const r = await service.restore(IDS)
  assert.equal(r.outcome, 'already_owned')
  assert.equal(r.evidence.productId, YEARLY)
  assert.equal(port.restoreCalls, 1)
  assert.ok(!port.finished.includes('2026-12-01T00:00:00Z'), 'foreign transactions are left alone')
  console.log('8 ok  restore; corrupt record and foreign products ignored')
}

console.log('\nspike:premium:main — all checks passed')
