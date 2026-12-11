/**
 * Spec 025 (contracts/purchase-port.md "Desktop IPC"): `purchases:*`. Only the Mac App Store build sells (Electron's
 * `inAppPurchase`, `purchases/mas-purchase-service.ts`); every other build answers "unavailable". While
 * `features.inAppPurchasesEnabled` is false nothing is sold either.
 */
import { BrowserWindow, inAppPurchase, ipcMain, shell } from 'electron'
import { features } from '@core/config'
import { readJsonPrefsFile, writeJsonPrefsFile } from '../prefs/json-prefs-file'
import { createMasPurchaseService, type InAppPurchasePort, type MasPurchaseService } from '../purchases/mas-purchase-service'
import { PurchaseChannels } from './channels'

const RECORD_FILE = 'mas-purchases.json'

function electronPort(): InAppPurchasePort | null {
  if (process.platform !== 'darwin' || !process.mas) return null
  return {
    canMakePayments: () => inAppPurchase.canMakePayments(),
    getProducts: (ids) => inAppPurchase.getProducts(ids),
    purchaseProduct: (id) => inAppPurchase.purchaseProduct(id),
    restoreCompletedTransactions: () => inAppPurchase.restoreCompletedTransactions(),
    finishTransactionByDate: (date) => inAppPurchase.finishTransactionByDate(date),
    onTransactions: (listener) => {
      inAppPurchase.on('transactions-updated', (_event, transactions) => listener(transactions))
    },
  }
}

function broadcastChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(PurchaseChannels.changed)
  }
}

let service: MasPurchaseService | null = null

/** Installed at start so StoreKit's replayed transactions (renewals while closed) are recorded and finished. */
export function registerPurchasesIpc(): void {
  service ??= createMasPurchaseService({
    enabled: features.inAppPurchasesEnabled,
    iap: features.inAppPurchasesEnabled ? electronPort() : null,
    readRecord: () => readJsonPrefsFile(RECORD_FILE),
    writeRecord: (record) => writeJsonPrefsFile(RECORD_FILE, record),
    onChanged: broadcastChanged,
    openManageUrl: (url) => shell.openExternal(url),
  })
  const s = service
  for (const channel of [PurchaseChannels.store, PurchaseChannels.status, PurchaseChannels.offers, PurchaseChannels.buy, PurchaseChannels.restore, PurchaseChannels.manage]) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.handle(PurchaseChannels.store, () => s.store())
  ipcMain.handle(PurchaseChannels.status, (_e, input: unknown) => s.status((input as { productIds?: unknown } | null)?.productIds))
  ipcMain.handle(PurchaseChannels.offers, (_e, input: unknown) => s.offers((input as { productIds?: unknown } | null)?.productIds))
  ipcMain.handle(PurchaseChannels.buy, (_e, input: unknown) => {
    const i = (input ?? {}) as { productIds?: unknown; productId?: unknown }
    return s.buy(i.productIds, i.productId)
  })
  ipcMain.handle(PurchaseChannels.restore, (_e, input: unknown) => s.restore((input as { productIds?: unknown } | null)?.productIds))
  ipcMain.handle(PurchaseChannels.manage, () => s.manage())
}
