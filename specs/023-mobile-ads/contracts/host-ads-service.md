# Contract: host service `ads` (WebView ↔ React Native host)

Extends spec 008's host-services contract (`specs/008-shared-core-architecture/contracts/host-services.md`). The
envelope, origin check, id rules and error envelope are unchanged. The service is registered in `host/host-runtime.ts`.
Its logic lives in `host/ads-service.ts`, which receives an injected `AdsSdk` port (`host/ads-sdk.ts`) so the vitest
suite drives it with a fake. `host/ads-sdk.ts` is the ONLY file that loads `react-native-google-mobile-ads`, with a
guarded `require` (a static import throws in Expo Go). It also hands the `BannerAd` component to
`host/AdBannerOverlay.tsx`, which therefore imports nothing from the package.

All arguments are validated. A wrong argument is answered with `INVALID_ARGUMENT`. No method ever answers with an SDK
error text: failures are states. Where the native module is absent (Expo Go, a build without it), every method answers
as `available: false`; nothing throws.

## Methods

### `ads.status {} → AdsStatus`

```ts
type AdsStatus = {
  available: { banner: boolean; interstitial: boolean }
  reason: 'ok' | 'switch_off' | 'no_ids' | 'platform'
  development: boolean            // test ids in use
  policy: Partial<AdPolicy>       // raw overrides from ads.config.json; the page resolves them (core resolveAdPolicy)
  consent: ConsentState           // data-model.md; status 'unknown' until prepare ran in this app start
}
```

- It has no side effects: it does not initialise the SDK, make any network call or show a form.
- `reason: 'switch_off'` → the page behaves as spec 013 FR-023 (zero-height slot in user builds).

### `ads.prepare {} → ConsentState`

The page calls it only from the Library hub, after `thresholdPassed`, at most once per app start, and again after
`ads.showPrivacyOptions`. Steps, each skipped when not applicable:

1. If offline, return the current state (`canRequestAds` is unchanged; nothing is shown).
2. `requestInfoUpdate` (with `debugGeography` from config in development only).
3. `loadAndShowConsentFormIfRequired`. The form is shown by the SDK above the whole app. The page guarantees the
   Library hub is the screen under it.
4. On iOS with `tracking === 'not_determined'`: `requestTrackingPermissionsAsync()` (once ever, FR-021).
5. If `canRequestAds` and the SDK is not yet initialised: `setRequestConfiguration({ maxAdContentRating: 'G',
   tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false })`, `initialize()`, then `setAppMuted(true)`
   (never before `initialize()`: the Android SDK throws on its own thread, outside any JS `try`).

A failure at any step leaves `canRequestAds` as UMP reports it (false on a first run). It is never thrown.

### `ads.setBanner { seq: number, visible: boolean, rect?: Rect } → { applied: boolean }`

- `seq` is an integer, increasing per page load (the page resets it on reload). A `seq` ≤ the host's `minSeq` →
  `{ applied: false }`.
- `visible: false` → the overlay is unmounted at once and `minSeq = seq`.
- `visible: true` requires a `rect` of finite numbers ≥ 0 with `height` in [49, 51]. The overlay is mounted at
  `(webViewOrigin.x + rect.x, webViewOrigin.y + rect.y)`, `rect.width` × 50 dp, with the 320 × 50 `BannerAd` centred
  in it. Nothing is mounted (the slot simply stays empty) when any of these holds:
  - `rect.width < 320`;
  - offline;
  - the retry wait is running;
  - `!consent.canRequestAds`;
  - the banner is not available;
  - the app is not active;
  - the keyboard is shown.

  The request stays remembered: it is mounted when the blocking condition clears, unless a newer hide arrived.
- The request carries only `requestNonPersonalizedAdsOnly: !consent.personalised`. It never carries `keywords`,
  `contentUrl`, `neighboringContentUrls` or anything else (FR-024).

### `ads.preloadInterstitial {} → { state: 'ready' | 'loading' | 'waiting' | 'offline' | 'unavailable' }`

It starts a load if none is ready or loading and the retry wait allows it. An ad that is already loaded is kept for
the next show. A loaded ad older than 55 minutes is dropped and loaded again, because AdMob ads expire after one hour.

### `ads.showInterstitial {} → { shown: boolean, reason?: 'not_loaded' | 'audio' | 'background' | 'unavailable' }`

- It is refused at once (`shown: false`) when:
  - no ad is loaded;
  - the native audio player (spec 022) is `playing`;
  - the app is not active;
  - the interstitial is not available.
- Otherwise the banner overlay is hidden, `show()` runs, and the call resolves `{ shown: true }` when the ad closes.
  If the ad fails to show, it resolves `{ shown: false, reason: 'not_loaded' }`.
- Back on Android and the app going to the background are handled by the SDK's ad activity. On return, no new
  interstitial is shown: the page never calls show on `lifecycle active`.

### `ads.showPrivacyOptions {} → ConsentState`

Calls `showPrivacyOptionsForm()` when `privacyOptionsRequired`; otherwise it returns the state unchanged. The next
request uses the new choice (FR-022).

## Host event `ads`

`HostEventName` gains `'ads'`. Payloads:

```ts
| { kind: 'banner'; state: 'loaded' | 'failed' | 'hidden' }
| { kind: 'interstitial'; state: 'ready' | 'failed' | 'closed' }
| { kind: 'consent'; consent: ConsentState }
```

They are informational: the page never retries on `failed` (the host owns the wait), and never shows a message.

## Host-side hard limits (enforced regardless of what the page asks)

| Limit | Where |
|---|---|
| No SDK call at all while `enabled` is false or the module is absent | `ads-service.ts` |
| No request before `canRequestAds` (SC-004) | `setBanner`, `preloadInterstitial` |
| No request while offline (`expo-network`; `isConnected === false` or `isInternetReachable === false`; `null` = not known yet = online) | `setBanner`, `preloadInterstitial`, `prepare` |
| Retry wait 60 s → ×2 → 30 min per format; success resets | `ads-service.ts` (data-model.md) |
| Development → only `TestIds.*` | `ads-service.ts` |
| Hide on every WebView `onNavigationStateChange`, keyboard show, app not active, WebView remount | `routes/index.tsx`, `AdBannerOverlay.tsx` (`minSeq` raised to the last `seq` seen) |
| No interstitial while native audio plays | `showInterstitial` |
| A hidden banner is unmounted (no refresh, no impression) | `AdBannerOverlay.tsx` |
