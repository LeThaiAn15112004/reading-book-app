# Contract: purchase port (`@app/platforms/purchases`)

Both adapters export the same names (`purchases-types.ts`):

```ts
getState(): Promise<EntitlementStateDto>
getOffers(): Promise<{ ok: true; offers: ProductOfferDto[] } | { ok: false; code: PurchaseErrorCode }>
buy(plan: 'monthly' | 'yearly'): Promise<PurchaseResultDto>
restore(): Promise<PurchaseResultDto>
openManageSubscription(): Promise<{ ok: boolean }>
onChanged(cb: (s: EntitlementStateDto) => void): () => void
```

`PurchaseResultDto = { outcome: 'purchased' | 'pending' | 'cancelled' | 'already_owned' | 'none_found' | 'error';
code?: PurchaseErrorCode; state: EntitlementStateDto }`

`PurchaseErrorCode = 'UNAVAILABLE' | 'FEATURE_DISABLED' | 'STORE_ERROR' | 'NETWORK' | 'NOT_ALLOWED' (parental /
policy) | 'BUSY' | 'HELPER_INVALID' (Desktop hash mismatch)`. The renderer translates codes (spec 012/024).

## Desktop IPC (`PurchaseChannels` in `ipc/channels.ts`)

| Channel | Direction | Notes |
|---|---|---|
| `purchases:getState` | invoke | from Main's record; never waits on the store |
| `purchases:getOffers` | invoke | helper `offers` |
| `purchases:buy` `{ plan }` | invoke | Main passes the window's HWND / NSWindow to the helper; one at a time (`BUSY`) |
| `purchases:restore` | invoke | Microsoft: re-read license; Apple: `AppStore.sync()` |
| `purchases:manage` | invoke | Microsoft: `ms-windows-store://` subscriptions page; Apple: `showManageSubscriptions` |
| `purchases:changed` | event | after any store answer, start, resume, online |

Main refreshes at start (after the window shows, never before first paint), on `resume`, on `online`, and every 12 h.

## Phone host service `purchases.*` + event `purchases`

Same five calls as JSON RPC (`host/rpc.ts`); the host listens to `purchaseUpdated` / `purchaseError` and AppState
`active`; acknowledges before reporting (research R8). `NOT_AVAILABLE_ON_PLATFORM` → `UNAVAILABLE` in Expo Go.

## Gate answers

Main / host handlers of gated work answer `{ ok: false, code: 'PREMIUM_REQUIRED', feature }` when
`!featureAllowed(feature, state)`; the renderer opens `PremiumGateSheet` for that feature.
