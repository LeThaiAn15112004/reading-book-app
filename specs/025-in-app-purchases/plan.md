# Implementation Plan: 025 — In-app purchases (Readmate Premium, Desktop + phone)

**Branch**: `025-in-app-purchases` (spec directory only; work stays on the current branch) | **Date**: 2026-12-10 |
**Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/025-in-app-purchases/spec.md`

## Summary

Readmate Premium is ONE tier sold as an auto-renewing subscription with two plans, Monthly (US$2.99) and Yearly
(US$19.99), on three stores: Google Play (phone), Microsoft Store (Desktop MSIX build, spec 010) and Mac App Store
(Desktop, once a Mac App Store build exists — a prerequisite outside this spec). There is no Readmate server and no
account: ownership is the store account's, and the app asks the store on the device (R1).

The design has three layers, mirroring spec 023 ads:

- **Core rules** (`source/core/src/premium/`, pure, no I/O): the store-agnostic entitlement derivation
  (`free | pending | premium | grace`) from store evidence + the last verified record + the clock (offline window 30
  days, clock-rollback guard), the ONE premium feature catalogue (FR-012) with `featureAllowed(feature, entitlement)`,
  the paywall placement rules (FR-016 / FR-017: entry points, 7-day cooldown, never while reading / opening / before
  the spec 023 threshold), and plan presentation (yearly saving from the two store prices).
- **One purchase port, two hosts**: `@app/platforms/purchases` (`purchases.electron.ts` / `purchases.native.ts`, same
  exports). Desktop: Main owns purchases (`platforms/electron/purchases/`), talking to a small **hash-pinned store
  helper process** per OS — `readmate-store-helper.exe` (C++/WinRT, `Windows.Services.Store.StoreContext`) in the
  MSIX build, `ReadmateStoreHelper` (Swift, StoreKit 2) in the Mac App Store build — over JSON lines on stdio, the same
  pattern as the bundled FFmpeg and the speech process (R2, R3). The renderer reaches it through new
  `PurchaseChannels` IPC. Phone: the React Native host owns purchases through `expo-iap` (Play Billing 8), loaded only
  by `host/purchases-sdk.ts`, exposed as host service `purchases.*` + event `purchases` (R4).
- **Renderer**: `hooks/app/premiumStore.ts` (zustand) holds the derived entitlement and products; it replaces the
  constant `currentEntitlement()` of spec 023 so ads disappear through the existing hide-first path (FR-002). The
  shared `PremiumScreen`, `PremiumGateSheet`, the More card / Settings section and `styles/premium.css` (mockup of
  2026-12-10) are one UI for both hosts.

Gating is enforced where the feature runs: renderer stores for UI-run features, and Main / the phone host for work they
own (`transcription:start`, translation model download, attachment create, mini-player window) answering
`PREMIUM_REQUIRED` (R7). Losing Premium never touches user data (FR-008).

Everything is behind `features.inAppPurchasesEnabled` = `false` in every commit (gate test), like spec 023's switch.
No SQLite migration.

## Technical Context

**Language/Version**: TypeScript ~6.0 (core, shared UI, Main, phone host). Two small native helpers of our own:
C++/WinRT (Windows, built with MSVC on a Windows machine) and Swift 6 (macOS, built with Xcode), each prebuilt and
hash-pinned like FFmpeg (`purchases/store-helper-artifacts.json`), never built in CI.

**Primary Dependencies**: existing Electron 39.8, Expo SDK ~58 / RN 0.88, `react-native-webview` 14. New:
`expo-iap` (Expo config plugin, Play Billing Library 8 on Android, StoreKit 2 on iOS later) — host only. **No
RevenueCat / third-party billing service** (R1). The Desktop helpers use only OS APIs.

**Storage**: no migration. Desktop: Main-owned JSON prefs `{userData}/premium-entitlement.json` via
`prefs/json-prefs-file.ts`. Phone: host file `premium-entitlement.json` in app storage. Neither is in Reset App
Settings (FR-010); neither holds anything about books. Renderer keeps only `readmate.premiumPrompt.v1` (prompt
cooldown, not a setting).

**Testing**: core vitest `source/core/tests/premium/*` (derivation table, offline window + clock rollback, catalogue,
placement / cooldown, saving %, feature-flag gate `tests/config/in-app-purchases-gate.test.ts`, SC-007 parity table);
`mobile:test` (`purchases-service`, `purchases-sdk` fake, Play signature verification); Desktop spikes
`spike:premium:main` (Main service + fake helper: buy / pending / cancel / restore / refund / helper crash / hash
mismatch) and `spike:premium:store` (real renderer `premiumStore` + ads store against fake Main); device / store-sandbox
runs P0–P12 in quickstart.md. E2E stays manual.

**Target Platform**: Android (Play) phone; Windows 10 1809+ MSIX build; macOS 13+ Mac App Store build. NSIS /
direct-download, dev builds and Expo Go: purchases unavailable (FR-009). iOS later (rules already store-agnostic).

**Project Type**: existing desktop (Electron) + mobile (Expo WebView host) app sharing `source/core` and `source/app`.

**Performance Goals**: entitlement known from the local record before the first screen paints (no store call on the
start path); ads hidden ≤ 2 s after a purchase completes (US1); store queries never block reading.

**Constraints**: payment only in store UI (FR-004); every purchase acknowledged / finished (Play: within 3 days or
auto-refund) — on purchase and again at every start (FR-005, SC-002); renderer never sees store tokens or receipts;
core stays I/O-free (R1–R3); billing packages only in `platforms/native/host` (new boundary R14); no billing reference
in the Desktop renderer bundle or WebView bundle (`check:build-split`, `check:desktop-package`).

**Scale/Scope**: 2 products × 3 stores; ~6 gated features; 1 screen + 1 sheet + 2 entry cards; en + vi strings.

## Constitution Check

`.specify/memory/constitution.md` is still the unfilled template, so the gates are the project rules in `CLAUDE.md`:

| Gate | Status |
|---|---|
| Core never imports Node / DOM / packages (R1–R3) | PASS — `src/premium/` is pure; signature verification is a port implemented in the hosts |
| App → core only, no cycles (R5) | PASS |
| Electron ↔ native never import each other (R7); suffix files only inside `platforms/` (R12) | PASS — `purchases.electron.ts` / `.native.ts` |
| Only `api.electron.ts` reads `window.api` (R9) | PASS — purchases go through `api.purchases` group |
| New native packages confined (like R13) | PASS — new rule R14 for `expo-iap` |
| IPC four-places rule (channels, handler, preload, bridge) | PASS — `PurchaseChannels` |
| DTOs only across IPC, no paths / secrets to renderer | PASS — no tokens, receipts or helper paths leave Main / host |
| Book file never mutated; user data never removed | PASS — FR-008, no data touched |
| i18n: no UI literals, vi glossary | PASS — `catalogue/{en,vi}/premium.ts` |
| Off by default + release gate (like 023 / 004) | PASS — `inAppPurchasesEnabled` + gate test |
| Main-file change approvals (`desktop-main-changes.json`) | ACTION — list the new Main files when they land |

Re-check after Phase 1: still PASS; one justified addition in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/025-in-app-purchases/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R12
├── data-model.md
├── quickstart.md        # P0–P12 store-sandbox / device runs
├── contracts/
│   ├── store-products.md        # product ids per store, prices, review metadata
│   ├── purchase-port.md         # @app/platforms/purchases + Desktop IPC + phone host service
│   ├── store-helper-protocol.md # Main ↔ helper JSON lines (Windows / macOS)
│   └── premium-ui.md            # screen, sheet, entry points, gating UX, CSS hooks
└── checklists/requirements.md
```

### Source Code (repository root)

```text
source/core/src/
├── premium/                      # NEW, pure
│   ├── entitlement.ts            # deriveEntitlement(evidence, record, now) → EntitlementState
│   ├── offline-window.ts         # 30-day window, clock-rollback guard
│   ├── catalogue.ts              # PREMIUM_FEATURES, featureAllowed()
│   ├── prompt-placement.ts       # FR-016/017 entry points + 7-day cooldown
│   ├── plans.ts                  # plan view: saving %, preselected yearly
│   └── index.ts
├── ads/entitlement.ts            # currentEntitlement() removed; ads read the premium state passed in
├── config/premium-products.ts    # NEW product ids per store
├── config/features.ts            # + inAppPurchasesEnabled (false)
└── i18n/catalogue/{en,vi}/premium.ts

source/app/
├── platforms/purchases-types.ts, purchases.electron.ts, purchases.native.ts   # NEW adapter
├── platforms/electron/
│   ├── purchases/                # NEW: purchase-service.ts, store-helper-host.ts, entitlement-file.ts,
│   │                             #      premium-gate.ts, store-helper-artifacts.json, helpers/{win,mac}/ (sources)
│   ├── ipc/purchases.ipc.ts      # NEW, + PurchaseChannels in channels.ts, api-types.ts, preload.ts
│   └── (transcription, translation, attachments, mini-player handlers call premium-gate)
├── platforms/native/
│   ├── host/purchases-service.ts # NEW host service purchases.* + event
│   ├── host/purchases-sdk.ts     # NEW, the ONLY file importing expo-iap
│   ├── bridge/purchases.ts       # NEW
│   └── tests/purchases-*.test.ts
├── bridge/purchases.ts           # renderer wrapper
├── hooks/app/premiumStore.ts     # NEW
├── screens/Premium/              # PremiumScreen, PremiumGateSheet, PlanPicker
├── screens/Settings/…            # Premium section (Desktop), More card (phone)
├── components/ads/PhoneAdSlot.tsx # "Remove ads" link
└── styles/premium.css
source/scripts/boundaries/        # R14 + build-split / desktop-package checks
electron-builder.store.cjs        # extraResources: Windows helper (MSIX build only)
```

**Structure Decision**: same shape as spec 023 (core rules → renderer store → platform adapter → host), plus a Main
service on Desktop because both Desktop stores are reached from native OS APIs that only Main can drive.

## Phasing

1. **A — Core + UI with a fake store** (both hosts): rules, catalogue, gating, Premium screen / sheet, ads wiring;
   adapter backed by a dev-only fake (`READMATE_FAKE_STORE=1`). Shippable dark (flag off).
2. **B — Google Play** (P1 stories): `expo-iap`, purchase / pending / acknowledge / restore / refund, offline window.
3. **C — Microsoft Store**: Windows helper, MSIX `extraResources`, Partner Center add-ons.
4. **D — Mac App Store**: Swift helper — starts only after the Mac App Store build spec exists.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Two prebuilt native store helpers (Windows, macOS) | Electron has no Microsoft Store API; its macOS `inAppPurchase` is StoreKit 1 without `currentEntitlements` / verified transactions | A N-API addon would need `@electron/rebuild` per OS and could crash Main; NodeRT packages are unmaintained (R2, R3) |
