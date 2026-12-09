# Phone ads — implementation map (spec 023)

Spec: `specs/023-mobile-ads/` (spec, plan, research, data model, contracts, quickstart, tasks). Device results:
`specs/023-mobile-ads/m0-results.md`.

The phone app (Android now, iOS later) shows Google AdMob ads: a 320 × 50 banner in a reserved 50 dp slot on the
Library hub, the collections list and a collection's page, and at most one interstitial at a natural break. The
computer never has ads and its bundle / package contain no ad code.

## Switch and ids

| What | Where |
|---|---|
| Switch + ids + policy overrides + debug geography | `source/app/platforms/native/ads/ads.config.json` — `"enabled": true` and the real AdMob ids since 2026-12-09 (user decision, 023 closed); `policy` / `debug` stay `{}` in commits |
| Gate test (switch on, real ids, no sample ids, default policy, no debug) | `source/app/platforms/native/tests/ads-config.test.ts` |
| Build-time config | root `app.config.js` (`readAdsConfig`, `withAds`): validates ids (`ca-app-pub-…~…` app ids, `ca-app-pub-…/…` unit ids — anything else is empty), adds the `react-native-google-mobile-ads` plugin (real app id or Google's sample app id, `delayAppMeasurementInit`, SKAdNetwork list) and `expo-tracking-transparency` (English ATT purpose), `locales.vi` (`ads/locales/vi.json`, the Vietnamese ATT purpose under `ios`), and `extra.ads` (switch, ids, `appIdIsSample`, policy, debug) |
| Tests of the config | `native/tests/app-config.test.ts` |

Availability (host `ads-service.ts`), in order: switch off → `switch_off`; no SDK (Expo Go, Desktop) → `platform`;
development build → test unit ids; release build → the platform's own valid ids and a non-sample app id, else `no_ids`.

## Layers

```
core (pure)                 source/core/src/ads/*  + config/ads.ts
  usage-record.ts           AdUsageRecord (readmate.adUsage.v1): days used, first day, foreground time, banners-started day,
                            interstitial count / day, slot hint; clock moved back never counts or shortens anything
  ad-policy.ts              resolveAdPolicy(overrides): each field in its range, else the default
  entitlement.ts            currentEntitlement() = 'free' (the place a future paid tier plugs in)
  banner-visibility.ts      bannerSlotReserved, bannerVisible, AD_SLOT_SCREENS
  interstitial-decision.ts  interstitialDecision (ordered skip reasons), shouldPreload
renderer (shared UI)        source/app/hooks/app/adsStore.ts      zustand; record, status, consent, slot, hide-first
                            source/app/hooks/app/adBreakTracker.ts natural-break detection (US3)
                            source/app/hooks/app/useAdBlocker.ts   layers outside back-close
                            source/app/components/ads/PhoneAdSlot.tsx
adapter                     source/app/platforms/ads.native.ts → native/bridge/ads.ts (RPC `ads.*`, event `ads`)
                            source/app/platforms/ads.electron.ts   no-op, reason 'platform'
host (React Native)         native/host/ads-service.ts   availability, consent, hard limits, retry, seq / minSeq
                            native/host/ads-sdk.ts       the ONLY loader of the packages (guarded require; null in Expo Go)
                            native/host/AdBannerOverlay.tsx  native banner over the WebView; M0 harness
                            native/host/host-runtime.ts  registers `ads`, audio / Read Aloud playing state
                            native/routes/index.tsx      overlay, hideForNavigation, lifecycle → setAppActive
```

The host imports no `@core`: the policy numbers it needs (retry waits) arrive in `extra.ads.policy` and are checked by
the host itself.

## Hide-first (FR-008 / FR-010, research R4)

The banner must never be seen, not for one frame, over another screen or layer. So:

1. The store's subscriptions outside React (a wrapper around `history.pushState` / `replaceState` + `popstate` /
   `hashchange`, `useBackCloseStore` growth, select mode, an opening book, `useAdBlocker`) send
   `setBanner({ seq: ++seq, visible: false })` synchronously, before React renders the next screen.
2. The slot is declared again only on the next animation frame, if `bannerVisible` still allows it, with a higher `seq`.
3. The host keeps `minSeq` = the last hide's `seq` and ignores any message at or below it. It also hides by itself on
   every WebView navigation and remount (`hideForNavigation`, which tells the page `banner hidden` so it can declare
   again), on background and while the keyboard is up.
4. A hidden banner is unmounted (no transparent ad view).

## Threshold and consent

- Before the threshold (default 3 days of use over ≥ 3 calendar days) the only adapter call is `status()`: no
  consent form, no SDK initialisation, no request, no slot (FR-005 / FR-017).
- The usage record is read synchronously before the first paint, and the slot's reserved state from the stored hint,
  so the Library never moves when `status()` answers (FR-007).
- Consent (UMP) runs from `prepare()` only on the Library hub with no layer open and no book opening (T037). iOS asks
  ATT once after the consent answer. More → Privacy shows "Privacy & ad choices" only when the consent tool says
  privacy options are required.
- Requests carry only `requestNonPersonalizedAdsOnly` (true unless personalised ads were allowed). Content rating G,
  app muted.

## Interstitial (US3)

`adBreakTracker` starts a session when a book's first page is drawn (spec 017 opening outcome) or the audiobook player
is ready; it counts foreground time only. On leaving `/reader/:bookId` it decides `leftBy` (`removed` / `failed` /
`back`) and `destination`, awaits the Reader's save (`lastSessionFlush()`, at most 3 s, else no ad), and asks
`interstitialDecision` (break length, gap, daily cap, wait after banners started, audio / Read Aloud, layers). The host
shows only a preloaded, fresh (< 55 min) ad; nothing about the book is sent. The Library preloads at most once per
visit when only the break and the gap could stop the next one.

## Desktop exclusion

- `check:build-split` scans the Desktop renderer's module paths and text for ad references.
- `check:desktop-package` refuses the ad packages and any ad reference in the app's own code inside `app.asar`.
- Boundaries **R13**: the ad packages are imported only in `platforms/native/{host,routes}/**`.

## Release gate

See `specs/023-mobile-ads/quickstart.md` "Release gate": privacy policy, Play data safety (advertising ID, `AD_ID`),
App Store privacy, AdMob console (banner refresh 60 s, interstitial image + video, rating G, `app-ads.txt`), and device
runs M0–M14. Only then is `"enabled": true` committed, with the gate test, in one reviewed commit.

## Files per concern

| Concern | Files |
|---|---|
| Rules | `source/core/src/ads/*`, `source/core/src/config/ads.ts`, tests `source/core/tests/ads/*` |
| Texts | `source/core/src/i18n/catalogue/{en,vi}/ads.ts` |
| Store / tracker / slot | `source/app/hooks/app/adsStore.ts`, `adBreakTracker.ts`, `useAdBlocker.ts`, `source/app/components/ads/PhoneAdSlot.tsx`, `styles/phone.css` (`.phone-ad-slot`, `--lib-slot-bg`) |
| Slot placement | `screens/Library/phone/MobileLibraryHub.tsx`, `screens/Library/components/collections/CollectionsHub.tsx`, `screens/Library/LibraryScreen.tsx` |
| Blockers | `components/import/ImportToast.tsx`, `ImportQueueCard.tsx`, `ImportMenu.tsx`, `screens/Library/components/book/PhoneBookSheet.tsx` |
| Break inputs | `hooks/reader/useReadingSessionAutosave.ts` (`lastSessionFlush`), `screens/Library/logic/useLibraryScreen.ts` (`noteAdBookRemoved`) |
| Privacy row | `screens/Settings/components/privacy/PrivacySettings.tsx` |
| Adapter | `source/app/platforms/ads-types.ts`, `ads.native.ts`, `ads.electron.ts`, `native/bridge/ads.ts` |
| Host | `native/host/ads-types.ts`, `ads-sdk.ts`, `ads-service.ts`, `AdBannerOverlay.tsx`, `host-runtime.ts`, `protocol.ts`, `lifecycle.ts`, `routes/index.tsx` |
| Config | `native/ads/ads.config.json`, `native/ads/locales/vi.json`, root `app.config.js` |
| Checks | `native/tests/ads-service.test.ts`, `ads-config.test.ts`, `app-config.test.ts`, `fake-ads-sdk.ts`; `source/scripts/check-build-split.mjs`, `check-desktop-package.mjs` (+ test), `boundaries/check-app-imports.mjs` (R13, + test) |
