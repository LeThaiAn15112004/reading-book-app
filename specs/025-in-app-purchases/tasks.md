# Tasks: 025 — In-app purchases (Readmate Premium)

**Input**: `specs/025-in-app-purchases/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md
**Tests**: included (project rule: core logic is covered by vitest; Desktop by spikes).

Format: `- [ ] T### [P?] [US?] description — path`

## Phase 1: Setup

- [x] T001 Add `inAppPurchasesEnabled: false` with doc comment to `FeatureFlags` / `defaultFeatures` — `source/core/src/config/features.ts`
- [x] T002 [P] Add release gate test (flag must stay `false` until `p0-results.md` records P1–P11 passed) — `source/core/tests/config/in-app-purchases-gate.test.ts`
- [x] T003 [P] Add static product table (`plan`, `store`, `storeProductId`, placeholder `"xxx"` ⇒ unavailable) — `source/core/src/config/premium-products.ts`
- [ ] T004 [P] Add `en` / `vi` catalogue area `premium` (screen, sheet, entry points, errors `PREMIUM_REQUIRED` etc.) and register it — `source/core/src/i18n/catalogue/{en,vi}/premium.ts`, `…/index.ts`

## Phase 2: Foundational (core rules — blocks every story)

- [x] T005 [P] Types `PremiumState = 'free'|'pending'|'premium'|'grace'`, `StoreEvidence`, `EntitlementRecord` (`version: 1`, `offlineValidUntil` = `lastVerifiedAt + 30 d`, `maxSeenAt`), `EntitlementState` — `source/core/src/premium/types.ts`
- [x] T006 Offline window + clock-rollback guard (`now < maxSeenAt − 1 day` ⇒ use `maxSeenAt`; only a store answer extends the window) — `source/core/src/premium/offline-window.ts`
- [x] T007 `deriveEntitlement(evidence, record, now, featureOn)` per data-model transitions — `source/core/src/premium/entitlement.ts`
- [x] T008 [P] Catalogue `PREMIUM_FEATURES` + `featureAllowed(feature, state, featureOn)` (true when flag off) — `source/core/src/premium/catalogue.ts`
- [x] T009 [P] Plan view: yearly preselected, saving % from two offers (rounded down), drop mismatching offers — `source/core/src/premium/plans.ts`
- [x] T010 [P] Prompt placement `canShowPrompt(entry, ctx)` (entries `settings|gate|removeAdsLink|afterInterstitial`; 7-day cooldown on `afterInterstitial`; never while opening / reading / listening / before the 023 threshold) — `source/core/src/premium/prompt-placement.ts`
- [x] T011 Barrel + export from core index — `source/core/src/premium/index.ts`, `source/core/src/index.ts`
- [x] T012 [P] Tests for T006–T010 incl. SC-005 (29 d / 31 d / −5 d clock) and SC-007 parity table — `source/core/tests/premium/*.test.ts`
- [x] T013 Ads: replace constant `currentEntitlement()` with `adsEntitlementFor(premiumState)` (`premium|grace` → `premium`, else `free`) and update callers — `source/core/src/ads/entitlement.ts`, `source/app/hooks/app/adsStore.ts`
- [ ] T014 Purchase port types (`getState`, `getOffers`, `buy`, `restore`, `openManageSubscription`, `onChanged`; error codes per contract) — `source/app/platforms/purchases-types.ts`
- [ ] T015 [P] Desktop adapter over `api.purchases` + phone adapter over bridge; both `unavailable` while the flag is off; dev fake behind `READMATE_FAKE_STORE=1` — `source/app/platforms/purchases.{electron,native}.ts`, `source/app/platforms/purchases-fake.ts`
- [ ] T016 (state + ads mapping done; port, offers, buy / restore / manage pending) Renderer `premiumStore` (state, offers, buy / restore / manage, subscribes to port; feeds `adsStore`) — `source/app/hooks/app/premiumStore.ts`
- [ ] T017 Boundaries: rule R14 (`expo-iap` only in `platforms/native/host`), negative test, build-split / desktop-package refuse `expo-iap` — `source/scripts/boundaries/check-app-imports.mjs`, `boundaries.test.mjs`, build-split / desktop-package scripts

## Phase 3: US1 — Buy Premium on the phone, ads disappear (P1) 🎯 MVP

Independent test: quickstart P1–P4.

- [ ] T018 [US1] Add `expo-iap` + config plugin; `purchases-sdk.ts` sole importer (guarded `require`, null in Expo Go) — `package.json`, `app.config.js`, `source/app/platforms/native/host/purchases-sdk.ts`
- [ ] T019 [US1] Play signature verification with the committed public key (Kotlin `java.security.Signature` in the local-server module per research R5) — `source/app/platforms/native/modules/local-server/android/…`, `source/app/platforms/native/purchases/play-public-key.ts`
- [ ] T020 [US1] Host service `purchases.*` + event `purchases`: list, buy (base-plan offer token), pending, acknowledge-before-report, entitlement file `premium-entitlement.json` — `source/app/platforms/native/host/purchases-service.ts`, `host/rpc.ts`
- [ ] T021 [P] [US1] WebView bridge group `purchases` — `source/app/platforms/native/bridge/purchases.ts`, `create-api.ts`
- [ ] T022 [P] [US1] Tests: service with fake SDK (cancel, pending → owned, kill mid-purchase ⇒ acknowledged on start, tampered record ignored) — `source/app/platforms/native/tests/purchases-service.test.ts`
- [ ] T023 [US1] Shared `PremiumScreen` + `PlanPicker` (radiogroup, prices from offers only) — `source/app/screens/Premium/*`
- [ ] T024 [P] [US1] `styles/premium.css` (`--lib-*` tokens only, hooks from `contracts/premium-ui.md`) + contrast spike entries — `source/app/styles/premium.css`, `spikes/theme-contrast…`
- [ ] T025 [US1] Phone More card + route `/settings/premium`; "Remove ads" link beside `PhoneAdSlot` — `source/app/screens/Settings/phone/*`, `source/app/components/ads/PhoneAdSlot.tsx`
- [ ] T026 [US1] Ads hide on premium within 2 s (seq bump + host `ads.setEntitlement`, drop preloaded interstitial) — `source/app/hooks/app/adsStore.ts`, `source/app/platforms/native/host/ads-service.ts`

## Phase 4: US2 — Restore (P1)

Independent test: quickstart P5.

- [ ] T027 [US2] Auto re-check at start / foreground / online; Restore button; "No purchase found" — `purchases-service.ts`, `premiumStore.ts`, `PremiumScreen`
- [ ] T028 [P] [US2] Offline window on the phone (P6) and refund ⇒ free without touching data (P7) tests — `source/app/platforms/native/tests/purchases-service.test.ts`

## Phase 5: US5 — Entry points and gating (P2)

Independent test: quickstart P9–P10.

- [ ] T029 [US5] `PremiumGateSheet` (Back / focus return) — `source/app/screens/Premium/PremiumGateSheet.tsx`
- [ ] T030 [US5] Gate renderer controls: Translate, Typewriter / shapes / ink / attachment create, Read Aloud extras (sleep timer, rate clamp 0.75–1.5, per-book voice, continuous), mini player, reading stats / reminders — respective stores / toolbars
- [ ] T031 [US5] Main / host re-checks answering `PREMIUM_REQUIRED` for new premium content only (edits / deletes of existing stay allowed) — `platforms/electron/purchases/premium-gate.ts` + handlers in `ipc/{transcription,translation,attachments,overlay,mini-player,notifications}.ipc.ts`
- [ ] T032 [US5] After-interstitial line with 7-day cooldown — `source/app/hooks/app/adBreakTracker.ts`

## Phase 6: US3 — Desktop (Microsoft Store, then Mac App Store) (P2)

Independent test: quickstart P11 (P12 for macOS).

- [ ] T033 [US3] Main `purchase-service.ts`, `store-helper-host.ts` (hash check, argv spawn, watchdog, 3 restarts / h), `entitlement-file.ts` — `source/app/platforms/electron/purchases/*`
- [ ] T034 [US3] IPC four places: `PurchaseChannels`, `purchases.ipc.ts`, preload, `bridge/purchases.ts`; list new Main files in `desktop-main-changes.json`
- [ ] T035 [US3] Windows helper (C++/WinRT, protocol `store-helper-protocol.md`) source + build notes; artifact hash; `electron-builder.store.cjs` `extraResources` + `afterPack` re-check — `source/app/platforms/electron/purchases/helpers/win/*`
- [ ] T036 [US3] Desktop Settings → Premium section, app menu entry, non-store explanation (FR-009)
- [ ] T037 [P] [US3] `spike:premium:main` + `spike:premium:store` — `source/app/platforms/electron/spikes/premium/*`, `package.json`
- [ ] T038 [US3] (Phase D, blocked on the Mac App Store build spec) Swift StoreKit 2 helper — `…/purchases/helpers/mac/*`

## Phase 7: US4 — Subscription lifecycle (P2)

- [ ] T039 [US4] Status card: plan, renewal date, grace notice, Manage → store page (both hosts) — `PremiumScreen`, adapters

## Phase 8: Polish

- [ ] T040 [P] Terms URL in `app-links.ts`; privacy policy purchases paragraph
- [ ] T041 [P] `docs/implementation_plan/in_app_purchases.md` map + CLAUDE.md section
- [ ] T042 Run quickstart P0–P12, record in `specs/025-in-app-purchases/p0-results.md`; `npm run check` green

## Dependencies

Setup → Foundational → US1 → US2 → (US5 ∥ US3) → US4 → Polish. US3 does not depend on US1 except the shared screen (T023).

## Parallel examples

- Foundational: T008, T009, T010, T012 together after T005.
- US1: T021, T022, T024 alongside T020 / T023.

## Strategy

MVP = Phase 1–2 + US1 + US2 (phone, Google Play). Flag stays off until P1–P11 pass.

## Progress — 2026-12-11 (Apple first: iOS now, Mac next; Android / Windows later)

Done for iOS (StoreKit 2 through `expo-iap`, same code serves Android once Play is set up):
- T004 i18n area `premium` (en / vi); T014 port types (`platforms/purchases-types.ts`); T015 adapters
  (`purchases.native.ts` over the host service, `purchases.electron.ts` over an optional `api.purchases` group, unavailable
  until Main implements it); T016 `premiumStore` (derive with core, record in `readmate.premiumEntitlement.v1`, buy /
  restore / manage, refresh on start / foreground / online / host event); T017 boundary R14 + `check-desktop-package`;
  T018 `expo-iap` + plugin, `host/purchases-sdk.ts`; T020 host service `purchases.*` + event; T021 bridge; T022 tests
  (`native/tests/purchases-service.test.ts`, 11); T023 shared `PremiumPanel`; T024 `styles/premium.css`; T025 Premium as the
  first Settings section (phone More list + Desktop sidebar, only while the flag is on); T026 ads re-evaluate and hide on
  a Premium change.
- Apple product ids are `readmate.apple.monthly.ios` / `readmate.apple.yearly.ios` (group ReadMate Premium, 22690897).

Not done yet: "Remove ads" link (T025), host-side drop of a preloaded interstitial (T026), Android base-plan offer
tokens in `purchases-sdk.request` (T018 Android), gate sheet + gating (US5), Mac App Store (T038 — see below), P-runs.

Mac App Store (T038): research R3's separate Swift helper process is doubtful — StoreKit ties products and the payment
sheet to the calling process's bundle, and a helper has its own identity. Decide between (a) Electron's built-in
`inAppPurchase` (StoreKit 1, in Main, app identity; entitlement from transactions / receipt) and (b) an in-process
native addon calling StoreKit 2. Verify on a Mac App Store sandbox build before writing it.
