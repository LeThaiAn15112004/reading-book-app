---

description: "Task list for 023 — Ads on the phone app (banner + interstitial, Android and iOS)"
---

# Tasks: 023 — Ads on the phone app (banner + interstitial, Android and iOS)

**Input**: Design documents from `specs/023-mobile-ads/`:
- spec.md, plan.md;
- research.md R1–R18, data-model.md;
- contracts/host-ads-service.md, contracts/ad-placement-ui.md, contracts/ads-config.md;
- quickstart.md.

**Prerequisites**: plan.md, spec.md (US1–US5), research.md, data-model.md, contracts/

**Tests**: requested by the plan ("Testing"):
- core vitest `CORE_TESTS/ads/*`;
- Mobile vitest `NATIVE/tests/ads-*.test.ts` + `app-config.test.ts`;
- build checks;
- manual runs M0–M14.

Within each phase the test tasks come before the code they cover and must fail first.

**Organization**: by user story.
- **MVP**: US1 (banner, P1) together with US2 (consent, P1). The basic consent step is Foundational because the host
  makes no request without it. US2 adds the iPhone prompt, non-personalised requests and the More entry.
- **US3** (interstitial) and **US4** (threshold) are P2. US4's rules exist from Foundational; its phase proves and
  completes them. US4 can be done before US3.
- **US5** (iOS from configuration) is P3.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1 … US5 (spec.md). Setup, Foundational and Polish tasks carry none.
- Paths are from the repository root. Abbreviations:
  - `CORE` = `source/core/src`
  - `CORE_TESTS` = `source/core/tests`
  - `APP` = `source/app`
  - `NATIVE` = `source/app/platforms/native`
  - `I18N` = `source/core/src/i18n/catalogue/{en,vi}`

## Rules that hold for every task

- **Switch**: `NATIVE/ads/ads.config.json` keeps `"enabled": false` in every commit. Device runs use a LOCAL,
  uncommitted edit (quickstart "Device setup"). The gate test (T009) enforces it.
- **Uncommitted local changes**: never commit `CORE/config/features.ts` (it holds a LOCAL-ONLY change), nor unrelated
  local edits of the user's.
- **Core**: stays pure (R1–R3). `CORE/ads/*` has no timers, no DOM, no storage, no provider names, no ids; `now` (ms)
  and `today` (`YYYY-MM-DD`, local) come in as arguments.
- **Where the ad packages may be imported**: `react-native-google-mobile-ads`, `expo-tracking-transparency` and
  `expo-network` are imported ONLY in `NATIVE/host/**` and `NATIVE/routes/**`. The shared UI imports only
  `@app/platforms/ads` (R7 / R8 / R12 + the new boundaries rule of T014).
- **Host service rules (spec 008)**: the host imports no `@core` (OD-1). `ads.*` validates every argument; failures are
  states, never SDK error texts.
- **No targeting (FR-024)**: an ad request carries only `requestNonPersonalizedAdsOnly`. Never `keywords`,
  `contentUrl`, `neighboringContentUrls`, a book id, a title or anything about reading.
- **Interface text**: in `I18N/ads.ts` (en + vi, spec 012 glossary, no "bạn"), through `useT()` / `getT()`. The
  development placeholder of the slot stays the one documented literal (`import.meta.env.DEV`, aria-hidden).
- **Expo docs**: use the docs of the INSTALLED Expo SDK (~58). `NATIVE/AGENTS.md` still points at v57.
- **E2E**: Desktop E2E is not run (CLAUDE.md). Phone checks are vitest + manual device runs.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: packages, configuration, constants and the empty catalogue area that everything else plugs into.

- [X] T001 Install the three host packages from the repository root with `npx expo install
  react-native-google-mobile-ads expo-tracking-transparency expo-network`, so that `package.json` gets
  `react-native-google-mobile-ads` 17.5.x, `expo-tracking-transparency` ~58.1 and `expo-network` ~58.
  - Then run `npm run check:single-install` and `npm run check:package-deps`. Both must pass unchanged: the packages
    are not Main externals, so `electron-builder.json5` is untouched.
  - Commit only the lines this task adds to `package.json` / `package-lock.json`. The user's pending version bumps in
    the same files are theirs.
- [X] T002 [P] Create `NATIVE/ads/ads.config.json` exactly as in contracts/ads-config.md:
  - `"enabled": false`;
  - `android` / `ios` each `{ "appId": "", "bannerId": "", "interstitialId": "" }`;
  - `"policy": {}`, `"debug": {}`.

  Create `NATIVE/ads/locales/vi.json` = `{ "NSUserTrackingUsageDescription": "<Vietnamese purpose string>" }`. Wording:
  "Readmate dùng mã quảng cáo của thiết bị để hiển thị quảng cáo phù hợp hơn. Sách, ghi chú và việc đọc không bao giờ
  được gửi đi." (glossary: no "bạn").
- [X] T003 [P] Create `CORE/config/ads.ts` with `DEFAULT_AD_POLICY` (data-model.md "AdPolicy"):
  - `thresholdUsedDays: 3`, `thresholdElapsedDays: 3`, `interstitialWaitDays: 7`;
  - `interstitialMinGapForegroundMs: 20 * 60_000`, `interstitialMaxPerDay: 4`;
  - `naturalBreakMinForegroundMs: 5 * 60_000`;
  - `retryFirstMs: 60_000`, `retryMaxMs: 30 * 60_000`;
  - `bannerWidthDp: 320`, `bannerHeightDp: 50`, `slotGapDp: 8`.

  Export the `AdPolicy` type and the constant from `CORE/config/index.ts`. No provider name or id in this file.
- [X] T004 [P] Create the catalogue area `ads`:
  - add `I18N/ads.ts` with `privacyChoices.title` ("Privacy & ad choices" / "Quyền riêng tư và lựa chọn quảng cáo")
    and `privacyChoices.hint` ("Change how ads use your data" / "Đổi cách quảng cáo dùng dữ liệu của thiết bị");
  - register it as `ads` in `source/core/src/i18n/catalogue/en/index.ts` and `.../vi/index.ts`, beside the user's
    pending `network` registration;
  - `npm run sdk:typecheck` and `npm run sdk:test -- tests/i18n` must pass.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**:
- the pure ad rules;
- the build configuration;
- the host service with the hard limits;
- the adapters and the Desktop exclusion;
- the M0 device gate.

No user story can start before this phase ends, and US1 cannot start before M0 (T024) passes.

### Tests (write first, must fail)

- [X] T005 [P] Write `CORE_TESTS/ads/ad-policy.test.ts` for `resolveAdPolicy(overrides)`:
  - an empty or undefined input → `DEFAULT_AD_POLICY`;
  - each field accepted inside its range and replaced by its default outside it. Ranges, from data-model.md:
    - `thresholdUsedDays` 1–30, `thresholdElapsedDays` 0–30, `interstitialWaitDays` 0–60;
    - `interstitialMinGapForegroundMs` 5–240 min, `interstitialMaxPerDay` 0–20;
    - `naturalBreakMinForegroundMs` 1–60 min;
    - `retryFirstMs` 30 s–10 min, `retryMaxMs` 1–120 min;
  - a wrong type → default;
  - `bannerWidthDp` / `bannerHeightDp` / `slotGapDp` are never overridable;
  - it never throws.
- [X] T006 [P] Write `CORE_TESTS/ads/usage-record.test.ts`:
  - `createUsageRecord(now, today)`;
  - `onForeground`, which counts one day per distinct local day. If `now < maxSeenAt` it keeps only `maxSeenAt` and
    changes nothing else: no day counted, nothing shortened;
  - `addForegroundTime`, which clamps to 0 … 60 s per tick;
  - `thresholdPassed`: `usedDayCount >= thresholdUsedDays` AND `daysBetween(firstLaunchDay, max(today,
    day(maxSeenAt))) >= thresholdElapsedDays`. Cover 3 / 3 days, a clock moved back, a clock moved back then forward;
  - `markBannersStarted` sets the day once (it is called on the first banner `loaded` event, data-model.md);
  - `setSlotReservedHint` stores the flag, and `parseUsageRecord` defaults `slotReservedHint` to `false`;
  - `parseUsageRecord`: an unknown `v`, wrong types, negative numbers or dates after `maxSeenAt` → the safest value,
    which only ever delays ads;
  - round trip through `serializeUsageRecord`.
- [X] T007 [P] Write `CORE_TESTS/ads/entitlement.test.ts`: `currentEntitlement()` is `'free'`. The table of what
  `free` / `premium` / `special` allow (banner, interstitial, consent) matches data-model.md "Entitlement".
- [X] T008 [P] Write `CORE_TESTS/ads/banner-visibility.test.ts`:
  - `bannerSlotReserved({ available, thresholdPassed, entitlement })`;
  - `bannerVisible({ reserved, canRequestAds, screen, selecting, layersOpen, blockers, opening })`: true only for
    `screen ∈ { libraryHub, collectionsList, collectionPage }` with `!selecting`, `layersOpen === 0`, `blockers ===
    0`, `!opening`, `reserved`, `canRequestAds`. Each other screen and each blocking flag → false.
- [X] T009 [P] Write `NATIVE/tests/ads-config.test.ts`:
  - the committed `NATIVE/ads/ads.config.json` parses, has `enabled === false` (the gate, research R18) and has every
    key of contracts/ads-config.md;
  - message: "ads stay off until the release gate in specs/023-mobile-ads/quickstart.md".
- [X] T010 [P] Write `NATIVE/tests/app-config.test.ts`. Load the root `app.config.js` and call it with the real
  `app.json` `expo` object as `config`, then check:
  - every existing plugin is still present and in order;
  - the `react-native-google-mobile-ads` plugin is added with `delayAppMeasurementInit: true`;
  - empty ids → Google's sample app ids `ca-app-pub-3940256099942544~3347511713` (Android) /
    `ca-app-pub-3940256099942544~1458002511` (iOS) and `extra.ads.appIdIsSample` `{ android: true, ios: true }`;
  - a malformed id (not `ca-app-pub-<16 digits>~<10 digits>`) counts as empty;
  - unit ids must match `ca-app-pub-<16 digits>/<10 digits>`, else empty;
  - the `expo-tracking-transparency` plugin carries the English purpose string;
  - the top-level `locales.vi` points at `./source/app/platforms/native/ads/locales/vi.json` (NOT `ios.locales`; check
    the key and the file shape against the installed SDK 58 docs first);
  - `extra.ads` holds `enabled`, `android`, `ios`, `policy`, `debug`, `appIdIsSample`.
- [X] T011 [P] Write `NATIVE/tests/ads-service.test.ts` against a fake `AdsSdk` (T016). Cover:
  - **`status`**:
    - `reason` is `switch_off` / `no_ids` / `platform` / `ok`, per format;
    - in development (`development: true`) only the test unit ids are passed to the SDK, whatever the config holds;
    - `status()` has no side effect.
  - **`prepare`**:
    - steps in order: requestInfoUpdate, loadAndShowConsentFormIfRequired, initialize. `initialize` runs only when
      `canRequestAds`, and is preceded by `setRequestConfiguration({ maxAdContentRating: 'G',
      tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false })` and followed by `setAppMuted(true)` (never
      before `initialize`: the Android SDK throws on its own thread);
    - offline → no SDK call;
    - a thrown SDK error → state answered, nothing thrown.
  - **`setBanner`**:
    - `seq` ≤ `minSeq` → `{ applied: false }`;
    - `visible: false` raises `minSeq`;
    - a `rect` that is not finite, is negative, or has `height` outside [49, 51] → `INVALID_ARGUMENT`;
    - `width < 320`, offline, `!canRequestAds`, an app that is not active, or a shown keyboard → nothing mounted, and
      the request is remembered and mounted when the blocker clears unless a newer hide arrived.
  - **Retry wait**: 60 s, 120 s, … capped at 30 min. A success resets it; offline does not consume it.
  - **No targeting**: request options contain only `requestNonPersonalizedAdsOnly` (= `!personalised`, and `true`
    while `personalised` is null).

### Implementation

- [X] T012 Create the root `app.config.js` (CommonJS, `module.exports = ({ config }) => …`) per contracts/ads-config.md
  so that T010 passes:
  - it reads and validates `NATIVE/ads/ads.config.json` and appends the two plugins;
  - it sets the top-level `locales = { vi: './source/app/platforms/native/ads/locales/vi.json' }` (merged with any
    existing `locales`) and `extra.ads`;
  - it leaves every other key of `app.json` untouched.

  Then run `npx expo config --type public` and check that the output has the plugin and `extra.ads`.
- [X] T013 Create the pure rules so that T005–T008 pass, and re-export `CORE/ads/index.ts` from
  `source/core/src/index.ts`:
  - `CORE/ads/ad-policy.ts`: `resolveAdPolicy`;
  - `CORE/ads/usage-record.ts`: `AdUsageRecord` with the fields of data-model.md (`v: 1`, `firstLaunchDay`,
    `usedDayCount`, `lastUsedDay`, `maxSeenAt`, `bannersStartedDay`, `foregroundMs`, `lastInterstitialAtForegroundMs`,
    `interstitialDay`, `interstitialsToday`, `slotReservedHint`), plus `createUsageRecord`, `onForeground`,
    `addForegroundTime`, `thresholdPassed`, `markBannersStarted`, `setSlotReservedHint`, `parseUsageRecord` and
    `serializeUsageRecord`;
  - `CORE/ads/entitlement.ts`;
  - `CORE/ads/banner-visibility.ts`;
  - `CORE/ads/index.ts`.
- [X] T014 [P] Add the Desktop exclusion and import rule (research R16, contracts/ads-config.md "Desktop exclusion"):
  - **forbidden list** in `source/scripts/check-build-split.mjs` (Desktop renderer bundle) and
    `source/scripts/check-desktop-package.mjs` (`app.asar`): `google-mobile-ads`, `ca-app-pub-`, `googleads`,
    `AdsConsent`, `tracking-transparency`, `expo-network`. Add a negative case to
    `source/scripts/check-desktop-package.test.mjs`;
  - **import rule** in `source/scripts/boundaries/` (`check-app-imports.mjs` + `boundaries.test.mjs`): those three
    packages may be imported only from `source/app/platforms/native/host/**` and `source/app/platforms/native/routes/**`;
    add a negative test that imports one from `source/app/hooks`;
  - `npm run check:boundaries` and `npm run check:build-split` pass.
- [X] T015 [P] Extend the host protocol:
  - in `NATIVE/host/protocol.ts`, add `'ads'` to `HostEventName`;
  - create `NATIVE/host/ads-types.ts` (plain TypeScript, no React Native import, so the WebView bridge can import its
    types) with these types from contracts/host-ads-service.md and data-model.md: `AdsStatus`, `ConsentState` (`status:
    'unknown' | 'required' | 'not_required' | 'obtained'`, `canRequestAds`, `personalised: boolean | null`,
    `privacyOptionsRequired`, `tracking: 'not_applicable' | 'not_determined' | 'granted' | 'denied'`), `Rect`,
    `BannerPlacement`, `PreloadState`, `ShowResult`, `AdsEvent`, and the raw `AdsExtra` shape of `extra.ads`.
- [X] T016 Create `NATIVE/host/ads-sdk.ts`, the ONLY file that loads `react-native-google-mobile-ads` and
  `expo-network` (and, from US2, `expo-tracking-transparency`). `react-native-google-mobile-ads` is loaded with a
  guarded `require` inside `createAdsSdk()`, NEVER a static `import`: in Expo Go the import itself throws and would
  crash the app. A type-only `import type` is fine.
  - It exports the `AdsSdk` interface: consent info / update / form / privacy form / user choices, request
    configuration, `initialize`, `setAppMuted`, `createInterstitial(unitId, options)`, `testIds`, `networkState()`,
    `onNetworkChange(listener)`, `trackingStatus()` / `requestTracking()`, and `BannerAd` / `BannerAdSize` (the
    component and sizes, handed to the overlay and the M0 harness so they import nothing from the package).
  - `networkState()` treats `isConnected === false` or `isInternetReachable === false` as offline; `null` ("not known
    yet") counts as online (research R12).
  - It exports `createAdsSdk(): AdsSdk | null`. It returns `null` when the native module cannot be loaded (Expo Go): the
    `require` is wrapped in try / catch.
- [X] T017 Create `NATIVE/host/ads-service.ts` (`createAdsService({ sdk, extra, platform, development, isAppActive,
  isAudioPlaying, emit, now })`) so that T011 passes.
  - Implement `status`, `prepare` (without the ATT step, added in T035), `setBanner` and the retry state of data-model.md
    "Host retry state".
  - Expose to the route a `subscribeBanner(listener)` that gives the overlay `{ mounted: boolean, unitId, rect,
    nonPersonalised }`.
  - Expose `hideForNavigation()`, `setKeyboardShown(shown)`, `setAppActive(active)` and `reportBanner('loaded' |
    'failed')`.
  - Every hide unmounts at once and raises `minSeq` to the last `seq` seen.
- [X] T018 Register the service in `NATIVE/host/host-runtime.ts`:
  - `ads: { status, prepare, setBanner, preloadInterstitial, showInterstitial, showPrivacyOptions }`.
    `preloadInterstitial` and `showInterstitial` answer `{ state: 'unavailable' }` / `{ shown: false, reason:
    'unavailable' }` until US3; `showPrivacyOptions` returns the state until US2;
  - wire `emit` to `send('ads', payload)`;
  - read `extra.ads` from `Constants.expoConfig?.extra?.ads`;
  - add the service handle to `HostRuntime` (`ads: AdsServiceHandle`) so `routes/index.tsx` can drive the overlay.
- [X] T019 [P] Create the WebView side and the UI adapters:
  - `NATIVE/bridge/ads.ts`: `setAdsHost(client)` + typed calls `ads.*` + `onEvent('ads', …)`, installed in
    `NATIVE/bridge/index.ts` next to `setNativeAudioHost(client)`;
  - `APP/platforms/ads-types.ts`: the `AdsAdapter` interface of contracts/ad-placement-ui.md;
  - `APP/platforms/ads.native.ts`: delegates to `NATIVE/bridge/ads.ts`;
  - `APP/platforms/ads.electron.ts`: `status()` → `{ available: { banner: false, interstitial: false }, reason:
    'platform', … }`, every other method a no-op. It imports nothing ad-related.

  `npm run check:platform-adapters` and `npm run check:build-split` must pass (both files export the same names).
- [X] T020 Create `APP/hooks/app/adsStore.ts` (zustand, per the project preference):
  - **state**: `status`, `consent`, `record`, `policy`, `slotReserved`, `seq`, `blockers`, `screen` (`'libraryHub' |
    'collectionsList' | 'collectionPage' | 'other'`) and `slotRect`;
  - **at module load (phone)**: read the record synchronously from the storage adapter key `readmate.adUsage.v1`
    (`parseUsageRecord`; a missing record → `createUsageRecord`) and set `slotReserved = record.slotReservedHint`, so
    the first Library paint already has the slot when it had it last time and nothing moves later (FR-007, SC-002);
  - **`start()`**: returns at once on Desktop (`isMobileHost()` false). Otherwise: `status()`, `onForeground`,
    `resolveAdPolicy(status.policy)`, recompute `bannerSlotReserved`, store it with `setSlotReservedHint`, save;
  - **banner started**: on the first `{ kind: 'banner', state: 'loaded' }` event, `markBannersStarted(record, today)`
    and save (FR-018 counts from the day a banner was really shown);
  - **actions**: `setScreen`, `setSlotRect`, `addBlocker` / `removeBlocker`, `requestBannerUpdate()`, which recomputes
    core `bannerVisible` and sends `setBanner`;
  - every record change is saved at once. The key is NOT added to `APP_SETTINGS_RESETTERS` (research R10).
- [X] T021 Start the store from `APP/App.tsx`: call `useAdsStore.getState().start()` once after `announceUiReady()`, so
  that nothing awaits ads on the Library's first paint (SC-003).
- [X] T022 [P] Add a development-only M0 harness in `NATIVE/routes/index.tsx`. It is behind `__DEV__ &&
  process.env.EXPO_PUBLIC_ADS_M0 === '1'`, the same pattern as `EXPO_PUBLIC_FEASIBILITY`. It runs:
  - `prepare` with test ids;
  - a fixed banner at the bottom, rendered with the `BannerAd` / `BannerAdSize` and test ids that `createAdsSdk()`
    returns (no import from the package in `routes/index.tsx`; with `null`, as in Expo Go, the harness shows nothing);
  - one test interstitial loaded and shown 10 s after start.

  It is never compiled into a release path.
- [X] T023 [P] Write `specs/023-mobile-ads/m0-results.md` (template): device, Android / WebView version, build type,
  and for each check (banner loads, interstitial loads + shows + closes, Back closes it, app does not crash at start with
  the sample app id, new architecture) pass / fail + notes.
- [X] T024 **M0 device gate** (quickstart M0): on the reference Android phone, run a development build (`npm run
  android`) with `EXPO_PUBLIC_ADS_M0=1` and a local `enabled: true`. Record the results in
  `specs/023-mobile-ads/m0-results.md`. If anything fails, stop and revisit research R1 before US1.
  - **Closed 2026-12-09**: the user ran the app on their Android phone and accepted the ads ("mobile ads ok", 023
    closed). The first run hit a start-up red screen ("MobileAds.initialize() must be called prior to setting app
    muted state"), fixed in `b5eb387` (`setAppMuted(true)` after `initialize()`). Detailed rows of `m0-results.md`
    were not filled in; see the run block there.

**Checkpoint**: `npm run check` green; M0 passed; ads still off in the committed config.

---

## Phase 3: User Story 1 — A banner in the Library without disturbing reading (Priority: P1) 🎯 MVP

**Goal**: a 320 × 50 dp test banner, centred in a full-width 50 dp slot above the tab bar, on the Library hub, the
collections list and a collection's page only. It never shows on any other screen or over any layer, and never moves
the content.

**Independent Test** (quickstart M1–M5): Android development build, local `enabled: true` + shortened threshold.
- The banner shows on the three screens.
- It is never seen (not for one frame) on the Reader, the opening screen, the player, More, the Add books picker,
  sheets, menus, the keyboard, toasts, the expanded import card or in select mode.
- In airplane mode the slot is empty with the same height.

### Tests

- [X] T025 [P] [US1] Extend `NATIVE/tests/ads-service.test.ts`:
  - `hideForNavigation()` unmounts and makes an older pending `visible` message (`seq` lower) be ignored;
  - `setKeyboardShown(true)` / `setAppActive(false)` unmount, and their release re-mounts only the latest visible
    request;
  - a network change from offline → online mounts the remembered visible request;
  - `reportBanner('failed')` starts the retry wait (no mount until `nextTryAt`).

### Implementation

- [X] T026 [US1] Create `NATIVE/host/AdBannerOverlay.tsx`:
  - it subscribes to `runtime.ads.subscribeBanner` and, while `mounted`, renders an absolutely positioned `View` at
    `left = origin.x + rect.x`, `top = origin.y + rect.y`, `width = rect.width`, `height = 50`, with `pointerEvents
    'box-none'` and a centred `<BannerAd unitId size={BannerAdSize.BANNER} requestOptions={{
    requestNonPersonalizedAdsOnly }} />`, where `BannerAd` / `BannerAdSize` come from the `AdsSdk` returned by
    `createAdsSdk()` (passed in through the runtime handle); when the SDK is `null` the overlay renders nothing;
  - `onAdLoaded` → `reportBanner('loaded')`; `onAdFailedToLoad` → `reportBanner('failed')`;
  - it renders nothing (unmounted, not transparent) otherwise (research R6);
  - it registers `Keyboard` listeners: `keyboardDidShow` / `keyboardDidHide` on Android, `keyboardWillShow` /
    `keyboardWillHide` on iOS → `setKeyboardShown`.

  `AdBannerOverlay.tsx` imports nothing from `react-native-google-mobile-ads`: every use goes through `ads-sdk.ts`
  (T016), so Expo Go keeps working.
- [X] T027 [US1] Wire the overlay in `NATIVE/routes/index.tsx` and `NATIVE/host/lifecycle.ts`:
  - render `<AdBannerOverlay origin={{ x: insets.left, y: insets.top }} />` after the WebView, inside the root `View`;
  - call `runtime.ads.hideForNavigation()` first thing in `onNavigationStateChange`, and in `onRenderProcessGone` /
    `onContentProcessDidTerminate`;
  - in `useHostLifecycle`, call `setAppActive(false)` on `background` and `setAppActive(true)` on `active`, through an
    `onActiveChange` option.
- [X] T028 [US1] Create `APP/components/ads/PhoneAdSlot.tsx`, replacing `APP/screens/Library/phone/AdSlot.tsx`
  (delete it). It takes a `screen` prop (`'libraryHub' | 'collectionsList' | 'collectionPage'`).
  - **Not reserved** (`slotReserved` false): user build → `null`; development → the existing dashed placeholder,
    unchanged (`import.meta.env.DEV`, aria-hidden, `// i18n-ignore`). The `grep -c "Banner 320"` release check must
    still return 0.
  - **Reserved**: render `<div aria-hidden className="phone-ad-slot">`, full width, `height: 50px`, `margin-top: 8px`
    AND `margin-bottom: 8px` (always: the lower gap separates the banner from the Now playing bar, or from the tab bar
    when there is none — FR-009), background `var(--lib-slot-bg)`. Measure it with `ResizeObserver` + `resize` / `orientationchange` →
    `setSlotRect`.
  - **Mount / unmount**: mounting calls `setScreen(screen)` + `requestBannerUpdate()`; unmounting calls
    `setScreen('other')` (which hides first).
- [X] T029 [US1] Place the slot and add the theme token:
  - `APP/screens/Library/phone/MobileLibraryHub.tsx`: `<PhoneAdSlot screen="libraryHub" />` in place of `<AdSlot />`,
    still in the `selecting ? <PhoneSelectionActions/> : …` branch, so select mode shows the actions and no slot;
  - `APP/screens/Library/components/collections/CollectionsHub.tsx` (phone branch): `<PhoneAdSlot
    screen="collectionsList" />` as the last child, outside the scroll container;
  - the phone collection page (the `view.kind === 'collection'` branch rendered by
    `APP/screens/Library/LibraryScreen.tsx`): `<PhoneAdSlot screen="collectionPage" />` the same way. The Add books
    picker gets none;
  - `APP/styles/phone.css`: `--lib-slot-bg` for every theme (Night / Sepia / Paper; a surface colour one step from the
    page background).
- [X] T030 [US1] Add hide-first to `APP/hooks/app/adsStore.ts` (contracts/ad-placement-ui.md "Hide-first"):
  - **subscriptions outside React**, each sending `setBanner({ seq: ++seq, visible: false })` synchronously:
    - the router location changes (a `popstate` / `hashchange` listener plus a wrapper around `history.pushState` /
      `replaceState`);
    - `useBackCloseStore` `stack.length` grows;
    - `useLibrarySelectionStore` enters select mode;
    - `useReaderOpeningStore` starts an opening;
    - `blockers` rises above 0;
  - **re-show**: after each change, on the next `requestAnimationFrame`, recompute `bannerVisible` and send
    `visible: true` with `slotRect` if allowed.
- [X] T031 [US1] Create `APP/hooks/app/useAdBlocker.ts` (`useAdBlocker(active: boolean)` → `addBlocker` /
  `removeBlocker`) and call it in the layers that do not register in `useBackCloseStore`:
  - `APP/components/import/ImportToast.tsx` while shown;
  - `APP/components/import/ImportQueueCard.tsx` while expanded;
  - the phone menus that render without `useBackClose`: check each `role="menu"` component under `APP/screens/Library`
    and `APP/components` and add the hook where `useBackClose` is absent.
- [X] T032 [US1] Verify the threshold path in `APP/hooks/app/adsStore.ts` for US1: while the threshold has not passed, `slotReserved` is
  false. Once it has, and `screen === 'libraryHub'`, the store calls `prepare()` once per app start (T017), then
  `requestBannerUpdate()`. `markBannersStarted` waits for the first banner `loaded` event (T020). No `prepare` from
  any other screen.
- [X] T033 [US1] Run quickstart M1–M5, M13 (SC-003: 10 cold launches with ads off and 10 with ads on, median
  difference ≤ 100 ms) and M14 (no request to Google ad hosts with the switch off or before the threshold) on the
  reference phone; record the screen at 60 fps for M3. Note the results in `specs/023-mobile-ads/m0-results.md` under
  "US1". The Now playing bar part of M1 waits for spec 022 US4 (see Dependencies).

**Checkpoint**: US1 works on its own with consent outside the EEA (the Foundational `prepare`).

---

## Phase 4: User Story 2 — Consent and tracking choices are asked before any ad (Priority: P1)

**Goal**:
- the consent form before any request in the EEA / UK / CH;
- non-personalised ads after a refusal;
- the iPhone tracking prompt once, after consent;
- "Privacy & ad choices" in More while required.

**Independent Test** (quickstart M6, M7): local `debug.geography: "eea"`, fresh install.
- The form appears on the Library hub before any request (SDK debug log).
- A refusal → non-personalised requests.
- More → Privacy → "Privacy & ad choices" reopens the form.
- Outside the EEA: no form and no row.

### Tests

- [X] T034 [P] [US2] Extend `NATIVE/tests/ads-service.test.ts`:
  - **ATT (iOS)**: `requestTracking` is called only when `tracking === 'not_determined'`, only after the consent form
    step, never on Android, and at most once;
  - **personalisation**: `personalised` comes from the user choices, and `false` / `null` → `requestNonPersonalizedAdsOnly:
    true`;
  - **privacy options**: `showPrivacyOptions` calls the SDK only when `privacyOptionsRequired`;
  - **debug geography**: used only in development;
  - **form failure**: a consent form that fails to load leaves `canRequestAds` false and makes no request;
  - every state change emits `{ kind: 'consent', consent }`.

### Implementation

- [X] T035 [US2] Complete consent in `NATIVE/host/ads-sdk.ts` + `NATIVE/host/ads-service.ts`:
  - **ATT step**: in `prepare`, after `loadAndShowConsentFormIfRequired`, on iOS, if
    `getTrackingPermissionsAsync().status === 'undetermined'`, call `requestTrackingPermissionsAsync()`
    (`expo-tracking-transparency`, imported only in `ads-sdk.ts`);
  - **choices**: read `AdsConsent.getUserChoices().selectPersonalisedAds` into `personalised`, and
    `privacyOptionsRequirementStatus` into `privacyOptionsRequired`;
  - **privacy options**: implement `showPrivacyOptions` with `AdsConsent.showPrivacyOptionsForm()`, then refresh the
    state;
  - **debug geography**: pass `debugGeography` (`AdsConsentDebugGeography.EEA` / `NOT_EEA`) and `testIdentifiers`
    only when `development`;
  - emit the `consent` event on every change.
- [X] T036 [US2] Keep consent in the store and show the More entry:
  - in `APP/hooks/app/adsStore.ts`, keep `consent` from `prepare()` results and from `{ kind: 'consent' }` events;
  - add `showPrivacyOptions()`, which calls the adapter, stores the result and calls `requestBannerUpdate()`;
  - in `APP/screens/Settings/components/privacy/PrivacySettings.tsx`, add one action row titled
    `t('ads.privacyChoices.title')` with `t('ads.privacyChoices.hint')`. Render it only when `status.reason === 'ok'`
    AND `consent.privacyOptionsRequired`, so it is never on Desktop. Tapping it calls `showPrivacyOptions()`. Use the
    phone action-row styles of `phone.css` (`settings-action`).
- [X] T037 [US2] Make sure the consent form is shown only on the Library hub. The store calls `prepare()` only when
  `screen === 'libraryHub'`, no back-close layer is open and no opening is running. If `prepare()` is still running when
  the reader starts opening a book, the opening waits for the form's answer: the form is modal and on top.

  Document this in a comment in `adsStore.ts` and check it in M6.
- [X] T038 [US2] Run quickstart M6 and M7 on the reference phone. Note the results under "US2" in
  `specs/023-mobile-ads/m0-results.md`.

**Checkpoint**: US1 + US2 = the MVP (banner with valid consent).

---

## Phase 5: User Story 3 — A full-screen ad only at a natural break (Priority: P2)

**Goal**:
- an interstitial (image or muted video), only when it is already loaded as the reader leaves a book or the player
  after ≥ 5 min of foreground time, after the position is saved;
- at most 1 per 20 min of app use and 4 per local day, and none in the first 7 days after banners started;
- never at launch, on return from background, while audio plays or Read Aloud speaks, after a failed or abandoned open,
  or after removing the book.

**Independent Test** (quickstart M9–M11): with the shortened clocks:
- read ≥ the minimum, go back → test interstitial; close → Library, same state;
- go back again at once → none;
- audiobook playing → none;
- Back closes it; return from background → none.

### Tests

- [X] T039 [P] [US3] Write `CORE_TESTS/ads/interstitial-decision.test.ts` for `interstitialDecision(record, policy,
  now, today, entitlement, canRequestAds, ctx)`. Reasons are checked in this exact order (data-model.md):
  1. `entitlement`
  2. `no_consent`
  3. `threshold`
  4. `wait_days` (fewer than `interstitialWaitDays` since `bannersStartedDay`)
  5. `not_a_break` (`leftBy !== 'back'`, or `destination !== 'top-level'`, or `foregroundMsInBook <
     naturalBreakMinForegroundMs`)
  6. `busy` (`audioPlaying` / `readAloudSpeaking` / `layerOpen`)
  7. `gap` (`foregroundMs − lastInterstitialAtForegroundMs < interstitialMinGapForegroundMs`)
  8. `daily_cap` (`interstitialsToday >= interstitialMaxPerDay` on `today`, with the reset on a new local day)

  Also cover `shouldPreload`, and `onInterstitialShown`, which updates `interstitialDay` / `interstitialsToday` /
  `lastInterstitialAtForegroundMs`.

  Add the SC-005 simulation: with `DEFAULT_AD_POLICY`, drive 2 hours of foreground time in 30 s ticks with a natural
  break every 5 min (and a local-day change in the middle). Assert no two shows less than 20 min of foreground time
  apart, at most 4 per local day, and none while `audioPlaying` is true or on a break with `leftBy !== 'back'`.
- [X] T040 [P] [US3] Extend `NATIVE/tests/ads-service.test.ts`:
  - **`preloadInterstitial`** answers `ready` / `loading` / `waiting` (retry wait) / `offline` / `unavailable`; it keeps
    a loaded ad, and an ad loaded more than 55 min ago is dropped and loaded again;
  - **`showInterstitial`**:
    - refused at once with `not_loaded` / `audio` (when `isAudioPlaying()`) / `background` / `unavailable`;
    - otherwise it hides the banner, shows the ad and resolves `{ shown: true }` on CLOSED;
    - a show failure resolves `{ shown: false, reason: 'not_loaded' }`;
  - **events**: `{ kind: 'interstitial', state }` for `ready`, `failed` and `closed`.

### Implementation

- [X] T041 [US3] Create `CORE/ads/interstitial-decision.ts` (`interstitialDecision`, `shouldPreload`,
  `onInterstitialShown` — the last may live in `usage-record.ts`), export it from `CORE/ads/index.ts`, and make T039
  pass.
- [X] T042 [US3] Implement the interstitial in `NATIVE/host/ads-sdk.ts` + `NATIVE/host/ads-service.ts` so that T040
  passes:
  - load with `InterstitialAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly })`, listening to LOADED,
    ERROR and CLOSED;
  - apply the retry wait on errors;
  - wire `isAudioPlaying` in `NATIVE/host/host-runtime.ts` to the native audio player's state of spec 022 (the `audio`
    service's current session: `playing`).
- [X] T043 [US3] Create `APP/hooks/app/adBreakTracker.ts` (contracts/ad-placement-ui.md "Natural break"):
  - **start**: on `useReaderOpeningStore` reaching `firstPage`, start a foreground-ms counter for that book. On the
    phone audiobook player screen of spec 022, start it on mount. Pause it while `document.visibilityState !==
    'visible'` / on the `readmate:foreground` hidden event;
  - **on leaving `/reader/:bookId`**:
    1. determine `leftBy`: `failed` if `firstPage` was never reached, `removed` if the book was removed (the
       library's remove action marks the tracker), else `back`;
    2. determine `destination`: `top-level` when the new path is `/library`;
    3. await the session save, for both ways out:
       - `leaveToLibrary` in `APP/screens/Reader/logic/hooks/useReaderSessionBridge.ts` already awaits
         `flushSession()` before `navigate('/library')`;
       - for Android Back (`history.back()`) and any other route change, the save runs when the Reader unmounts.
         Expose that save's promise as `lastSessionFlush()` from the same file, without changing what is saved, and
         await it for at most 3 s; past that, skip the break (never show early);
    4. call `interstitialDecision` with `audioPlaying` (`audioPlayerStore` status playing), `readAloudSpeaking` =
       `window.speechSynthesis?.speaking === true` (Read Aloud's state lives inside the `useReadAloud` hook, which code
       outside React cannot read; the phone engine is `APP/components/reader/tts/webSpeechEngine.ts`) and `layerOpen`
       (`useBackCloseStore` stack length > 0);
    5. on `show`, call `showInterstitial()`, and on `{ shown: true }` apply `onInterstitialShown` and save the record;
  - **never on launch or return from background**: the tracker acts only on a route change away from `/reader/`.
- [X] T044 [US3] Preload on the Library. In `APP/hooks/app/adsStore.ts`, when `screen === 'libraryHub' |
  'collectionsList' | 'collectionPage'` and `shouldPreload(...)` is true, call `preloadInterstitial()` at most once per
  Library visit. Start `adBreakTracker` from the store's `start()` (phone only).
- [X] T045 [US3] Run quickstart M9, M10 and M11 on the reference phone. Note the results under "US3".

**Checkpoint**: US1–US3 work; SC-005 can be measured.

---

## Phase 6: User Story 4 — New readers see no ads for their first days (Priority: P2)

**Goal**: with the real values (3 days of use AND 3 days since first launch), a fresh install sees no banner, no
consent form, no tracking prompt and makes no ad request before the threshold. A clock moved back never restarts or
shortens it.

**Independent Test** (quickstart M8): fresh install with the real policy → nothing for the threshold period. Move the
clock back → still nothing early. After the threshold → US2, then US1.

### Tests

- [X] T046 [P] [US4] Extend `CORE_TESTS/ads/usage-record.test.ts` with whole-scenario tables:
  - fresh install + 2 days used + 5 days elapsed → not passed;
  - 3 days used on 3 consecutive days → passed on day 3 only if 3 days have elapsed since `firstLaunchDay` (day 4
    local);
  - clock moved back by 10 days after day 2 → `usedDayCount` unchanged and still not passed;
  - clock moved forward then back → no shortening;
  - storage cleared (no record) → starts again, which only delays.

### Implementation

- [X] T047 [US4] Make sure the threshold gates everything, in `APP/hooks/app/adsStore.ts`:
  - while `!thresholdPassed`, no adapter call other than `status()` (no `prepare`, `setBanner` visible,
    `preloadInterstitial` or `showInterstitial`);
  - call `onForeground` + save on every `readmate:foreground` visible event and every `lifecycle active`;
  - add foreground time with a 30 s ticker while visible (each tick clamped by `addForegroundTime`).

  Add a short comment that cites FR-017 / FR-005.
- [X] T048 [US4] Run quickstart M8 on the reference phone (real policy, a fresh install, the device clock moved back
  and forward). Note the results under "US4".

---

## Phase 7: User Story 5 — The iOS build works before its ad key exists (Priority: P3)

**Goal**: with empty iOS ids, iOS builds and runs with ads off in release and test ads in development. Adding the ids
to `ads.config.json` later is enough. Android is never blocked.

**Independent Test** (quickstart M12, later on a Mac):
- iOS build with empty ids → runs, no request in release, test ads in development, ATT once after consent;
- an Android release build with only Android ids → succeeds with live Android ads.

- [X] T049 [P] [US5] Extend `NATIVE/tests/ads-service.test.ts` and `NATIVE/tests/app-config.test.ts`:
  - `platform: 'ios'` with empty iOS ids → `reason: 'no_ids'` in release and test ids in development;
  - Android availability is unaffected by empty iOS ids;
  - the iOS plugin values are present: the sample app id, the default SKAdNetwork list, `delayAppMeasurementInit`.
- [X] T050 [US5] Check `NATIVE/host/ads-sdk.ts` and `NATIVE/host/AdBannerOverlay.tsx` for platform branches:
  - keyboard events (`keyboardWillShow` on iOS);
  - ATT only on iOS;
  - no Android-only API on iOS.

  Add a section "Ads (spec 023)" to `specs/008-shared-core-architecture/ios-readiness.md` listing what follows the rules
  by reading the code and what M12 must confirm on a Mac.
- [X] T051 [US5] Android release build check: `ads.config.json` locally filled with Android ids only and `enabled:
  true` (uncommitted), `npx expo prebuild` + a release build. Confirm that it builds, that the manifest has the real
  Android app id and that the iOS side is untouched. Record the result under "US5" in `specs/023-mobile-ads/m0-results.md`. M12 itself stays open until a Mac
  is available.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T052 [P] Write the map `docs/implementation_plan/mobile_ads.md`:
  - layers (core rules → `adsStore` / `adBreakTracker` → adapter → host `ads-service` → `ads-sdk` /
    `AdBannerOverlay`);
  - hide-first;
  - configuration and build ids;
  - release gate;
  - the files of each concern.
- [X] T053 [P] Add a section "Phone ads (spec 023)" to `CLAUDE.md` (Mobile app part), in the style of the other
  sections. It names the files, the switch, the rules that must not be "simplified":
  - hide-first + `seq`;
  - unmount when hidden;
  - no targeting;
  - the host never imports core;

  and the checks (`mobile:test`, the build checks, quickstart M0–M14).
- [X] T054 [P] Update `APP/platforms/native/README.md`: development builds are required for ads (not Expo Go), how to
  run with test ids and a local `enabled: true`, and that `EXPO_PUBLIC_ADS_M0=1` turns on the M0 harness.
- [X] T055 Supersede note in `specs/013-mobile-library-screen/spec.md`: under FR-023, one line saying "superseded by
  spec 023 while the ad switch is on (spec 023 FR-001)". Do not change FR-022.
- [X] T056 Run `npm run check` (typecheck, lint with `--max-warnings 0`, tests, boundaries, platform adapters, builds,
  build-split) and `npm run mobile:test`; fix anything red. Confirm that `grep -c "Banner 320"
  source/app/platforms/native/web-dist/assets/*.js` = 0 after `npm run build:web`.
- [X] T057 Write the release gate checklist into `specs/023-mobile-ads/quickstart.md` "Release gate" as checkboxes:
  - privacy policy text for the external GitHub Pages site;
  - Play data safety (advertising ID, `AD_ID` permission);
  - App Store privacy details;
  - AdMob console (apps registered, banner refresh 60 s, interstitial image + video, rating G, `app-ads.txt` on the
    developer site).

  The switch stays `false` in this feature's commits.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (T001–T004)**: no dependency. T002, T003 and T004 can run in parallel after T001 starts.
- **Foundational (T005–T024)**: after Setup. The tests (T005–T011) come first. T012 needs T010; T013 needs T005–T008;
  T017 needs T011, T015 and T016; T018 needs T017; T019 needs T015; T020 needs T013 and T019; T021 needs T020.
  T024 (M0) needs T012, T016 and T022, and **blocks US1**.
- **US1 (T025–T033)**: after Foundational and M0. The Now playing bar arrangement (US1 acceptance scenario 6, M1's
  second part) depends on spec 022 US4 (the phone's Now playing bar), which is not built yet: T033 checks it once 022
  US4 is merged; until then T029 only keeps the slot as the last child of the screen content, above the App frame's
  reserved bottom height.
- **US2 (T034–T038)**: after Foundational. It can run beside US1, but T036 touches `adsStore.ts` (T030 does too), so
  those two run in sequence.
- **US3 (T039–T045)**: after US1 (the slot screens and the store's screen kind) and US2 (consent state).
- **US4 (T046–T048)**: after Foundational; its device run M8 is easiest after US1. It can be done before US3.
- **US5 (T049–T051)**: after Foundational; T050 after T026 and T035.
- **Polish (T052–T057)**: after the stories it documents.

### Within each story

The tests are written first and fail. Then come the core rules, then the host, then the store / UI. The device run is
last.

## Parallel examples

- **Setup**: T002, T003 and T004 together (different files).
- **Foundational tests**: T005, T006, T007, T008, T009, T010 and T011 together. Then T013, T014, T015 and T019 in
  parallel (core / scripts / host types / adapters), T016 → T017 → T018 in sequence, and T022 + T023 in parallel.
- **US1**: T025 beside T028 + T029 (UI files) while T026 + T027 (host files) proceed. T030 and T031 come after T028.
- **US3**: T039 beside T040. Then T041 beside T042. Then T043 → T044.
- **Polish**: T052, T053 and T054 together.

## Implementation Strategy

1. **MVP = Setup + Foundational (incl. M0) + US1 + US2.** The phone shows a test banner only where allowed, with valid
   consent, hidden first everywhere else.
2. **Then**: US4 (proves the real threshold), US3 (interstitial), US5 (iOS readiness).
3. **Every commit** keeps `enabled: false`. Ads go live only by the release gate (T057 + quickstart "Release gate"), in
   one reviewed commit that flips the switch and the gate test together.
