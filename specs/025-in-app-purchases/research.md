# Research: 025 — In-app purchases

Versions and store behaviours below are from knowledge as of 2026-12; items marked **VERIFY (M0)** must be confirmed
on the installed packages / store sandboxes before Phase B–D code is written (quickstart P0).

## R1 — No server, no billing service

- **Decision**: verify ownership on the device against each store; no Readmate backend, no RevenueCat / Adapty.
- **Rationale**: local-first app with no accounts (spec Assumptions); a billing SaaS would send purchase and device
  data to a third party and adds a key to manage. Each store already gives signed / locally-cached proof.
- **Alternatives**: own receipt server (needs hosting, accounts, privacy policy change); RevenueCat (third-party data
  flow, still needs app user ids). Revisit only if cross-store sharing (Play ↔ Desktop) is wanted.
- **Accepted risk**: a rooted / patched device can fake ownership. Acceptable for a $2.99 app; no server means no
  stronger check exists.

## R2 — Microsoft Store from Electron

- **Decision**: a small C++/WinRT console helper `readmate-store-helper.exe`, shipped only in the MSIX build through
  `electron-builder.store.cjs` `extraResources`, hash-pinned in `store-helper-artifacts.json` and re-checked by
  `afterPack` (FFmpeg pattern, spec 004). It uses `StoreContext.GetDefault()`, initialises the purchase UI with the
  main window's HWND (`IInitializeWithWindow`, HWND passed by Main), and answers JSON lines (contract
  `store-helper-protocol.md`).
- **Rationale**: Electron has no Store API; `GetAppLicenseAsync().AddOnLicenses` (with `IsActive`,
  `ExpirationDate`) is a locally cached license that works offline — **VERIFY (M0)** offline behaviour and
  subscription add-on expiry reporting in the MSIX sandbox.
- **Alternatives**: NodeRT (`@nodert-win10-*`, unmaintained, ABI rebuild per Electron); N-API addon (crash takes Main
  down, needs Windows rebuild per Electron upgrade); C# helper (needs .NET runtime in the package).

## R3 — Mac App Store from Electron

- **Decision**: a Swift helper `ReadmateStoreHelper` using **StoreKit 2** (`Product.products`, `product.purchase()`,
  `Transaction.currentEntitlements`, `Transaction.updates`, `AppStore.sync()` for Restore,
  `showManageSubscriptions`), embedded in the app bundle and signed with it. Phase D, blocked on the Mac App Store
  build spec (sandbox, signing, provisioning).
- **Rationale**: StoreKit 2 verifies the JWS itself and `currentEntitlements` works offline. Electron's
  `inAppPurchase` is StoreKit 1 (transaction observer + app receipt), which would need our own PKCS#7 receipt parsing.
- **Alternatives**: Electron `inAppPurchase` (rejected above).

## R4 — Google Play on the phone

- **Decision**: `expo-iap` (config plugin; Play Billing Library 8), imported only by `host/purchases-sdk.ts` with a
  guarded `require` (null in Expo Go), like `ads-sdk.ts`. One subscription product `readmate_premium` with two base
  plans `monthly`, `yearly`. **VERIFY (M0)**: exact `expo-iap` version for Expo SDK 58, its API for base-plan offers
  (`subscriptionOfferDetails` / offer tokens) and `acknowledgePurchase` / `finishTransaction`.
- **Rationale**: maintained, Expo-native, also covers iOS StoreKit 2 later with the same API.
- **Alternatives**: `react-native-iap` (Nitro modules; same author lineage, heavier); writing our own Kotlin module
  (more code, no benefit).

## R5 — Proof on Android and its check

- **Decision**: the host keeps the Play purchase's `originalJson` + `signature`; the host verifies the
  SHA1withRSA signature with the app's Play licensing public key (committed in
  `platforms/native/purchases/play-public-key.ts`; it is public by design) before reporting it. Core receives only
  the resulting evidence (`{ store, productId, plan, state, verifiedAt, expiresAt? }`).
- **Rationale**: Play queries only return active subscriptions; the signature guards the cached copy against local
  edits (spec edge case "tampered record").
- **VERIFY (M0)**: crypto available in the RN host (Hermes has no WebCrypto) — options: `expo-crypto` (no RSA verify)
  → small Kotlin call in the existing local-server module, or verify in the WebView (`crypto.subtle`, RSASSA-PKCS1-v1_5
  SHA-1) through a host↔WebView round trip. Default: Kotlin `java.security.Signature` in the native module.

## R6 — Entitlement derivation and offline window

- **Decision**: core `deriveEntitlement(evidence | 'unavailable' | 'error', record, now)`:
  - store answered with an active purchase → `premium` (or `grace` when the store marks billing retry / grace);
    record `{ lastVerifiedAt = now, offlineValidUntil = now + 30 d }`;
  - store answered with a pending purchase only → `pending`;
  - store answered "none" → `free`, record cleared (refund / expiry);
  - store unreachable → keep the record's state while `now < offlineValidUntil`, else `free` with reason
    `offline_expired`;
  - clock guard: record keeps `maxSeenAt`; if `now < maxSeenAt − 1 day` treat `now = maxSeenAt` (rolled-back clock
    cannot extend), and never extend `offlineValidUntil` without a store answer (SC-005).
- **Rationale**: one pure table → identical on both hosts (SC-007), fully unit-testable.

## R7 — Where gating is enforced

- **Decision**: UI asks `featureAllowed(feature, entitlement)` from `premiumStore` to show the gate sheet. Work owned
  by Main / the phone host re-checks its own entitlement copy and answers `PREMIUM_REQUIRED` (new error code in the
  spec 024 error catalogue): `transcription:start`, `translation` model download / translate, `attachments:create` /
  `change`, mini-player window open, typewriter / shape / ink saves through `overlay:saveHighlight` (new rows only —
  edits and deletes of existing premium content stay allowed, FR-008), reminders scheduling.
- **Rationale**: renderer-only checks are trivially bypassed via devtools; Main is the trust boundary on Desktop.
- **Read Aloud extras**: renderer-only (sleep timer, speed clamp, per-book voice, continuous) — engine is local and
  cheap; the store clamps rate to 0.75–1.5 for `free`.

## R8 — Acknowledgement and interrupted purchases

- **Decision**: on every `purchaseUpdated` and at every start / foreground the host lists purchases and
  acknowledges (Play) / finishes (StoreKit) / reports fulfilled (Microsoft: subscriptions need no fulfilment) any
  that are purchased and not yet acknowledged, BEFORE reporting `premium`. Pending purchases are never acknowledged.
- **Rationale**: Play refunds unacknowledged purchases after 3 days (SC-002).

## R9 — Ads integration

- **Decision**: delete `currentEntitlement()` (constant `free`) from `core/ads/entitlement.ts`; `adsStore` subscribes
  to `premiumStore` and maps `premium | grace` → ads `premium`, `free | pending` → `free`. On change to premium the
  ads store calls its existing hide path (seq bump) and `ads.setEntitlement` on the host so a loaded interstitial is
  dropped. `special` stays unused.

## R10 — Paywall placement and cooldown

- **Decision**: core `prompt-placement.ts` decides `canShowPrompt(entry, ctx)`: entries `settings` | `gate` |
  `removeAdsLink` | `afterInterstitial`; context = route, opening state, reading/listening, spec 023 threshold passed,
  `lastAfterInterstitialPromptAt`. Only `afterInterstitial` has the 7-day cooldown; `settings` / `gate` are user
  actions and always allowed; no entry ever opens on its own except `afterInterstitial`.

## R11 — Feature flag and release gate

- **Decision**: `features.inAppPurchasesEnabled = false`; while false the adapter reports `unavailable`, UI shows no
  Premium entry, and nothing is gated: every catalogue feature stays usable, as today, in the UI and in Main / host
  gates. Turning on purchases is the only thing that introduces gating. Gate test `tests/config/in-app-purchases-gate.test.ts` fails if the flag is true while any quickstart P-run
  is not recorded as passed in `specs/025-in-app-purchases/p0-results.md`.

## R12 — Store listing and policy requirements

- **Decision**: the Premium screen shows price per period, auto-renew notice, Restore, Terms + Privacy links
  (`app-links.ts` gains `termsUrl`); the stores' review notes list the test account flow. Prices are set in each
  console at the US$2.99 / US$19.99 tiers with automatic local prices. Privacy policy gains a "purchases" paragraph
  (no data leaves the device beyond the store itself).
