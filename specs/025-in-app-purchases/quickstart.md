# Quickstart / validation: 025 — In-app purchases

## Prerequisites

- `npm install` at the root; `features.inAppPurchasesEnabled` stays `false` in commits — flip locally only.
- Play: internal-testing track, licence tester account, products from `contracts/store-products.md`.
- Microsoft: Partner Center app with the two subscription add-ons, MSIX from `npm run package:store`, installed from
  the Store's private flight (sideloaded packages cannot buy).
- Apple (Phase D): Mac App Store build + sandbox tester.

## Automated checks (every change)

```bash
npm run sdk:test -- premium
```
```bash
npm run mobile:test
```
```bash
npm run check
```
Plus `npm run spike:premium:main` and `npm run spike:premium:store` (fake helper / fake Main).

Expected: derivation table, offline window (30 d, clock rollback), catalogue, placement, saving %, SC-007 parity all
green; R14 and build-split refuse `expo-iap` outside `native/host`.

## Device / sandbox runs (record in `p0-results.md`)

| Run | Scenario | Expected |
|---|---|---|
| P0 | Verify research VERIFY items (expo-iap API, Play signature check path, Windows offline license, StoreKit 2 helper) | notes recorded |
| P1 | Phone: buy Yearly on Library with banner | banner gone ≤ 2 s, no interstitial afterwards (SC-003) |
| P2 | Phone: cancel payment sheet | nothing changes, no error |
| P3 | Phone: slow test card (pending) → approve | "Purchase pending" → premium |
| P4 | Phone: kill app during purchase → relaunch | acknowledged on start, premium (SC-002) |
| P5 | Phone: clear data → start | premium restored automatically; Restore on non-owning account → "No purchase found" (SC-004) |
| P6 | Phone: airplane mode, clock +29 d / +31 d / −5 d | premium / free (offline_expired) / unchanged (SC-005) |
| P7 | Refund / revoke in Play console → foreground | free; books, notes, collections untouched (SC-006) |
| P8 | Subscription grace (test card decline) | premium + payment notice |
| P9 | Free user taps Translate, Typewriter, sleep timer | gate sheet, back to same place; existing typewriter notes still editable / deletable |
| P10 | Launch, open book, read, listen | no Premium prompt appears by itself (FR-017) |
| P11 | Windows MSIX: buy, restart offline, Manage | premium, gated features open, Store page opens; NSIS build shows explanation only |
| P12 | macOS MAS (Phase D): buy, restore, Manage | as P11 |
