# Research: 023 — Ads on the phone app

All Technical Context unknowns are resolved below. Items marked **Device check** are decided, but their behaviour is
confirmed on the reference Android phone by the run named in [quickstart.md](./quickstart.md). A failing check changes
the implementation, not the decision.

## R1 — Which ad SDK, and who runs it

**Decision**: `react-native-google-mobile-ads` 17.5.x in the React Native host. It is the AdMob SDK for Android and
iOS, with banner and interstitial formats, `AdsConsent` (Google's UMP consent tool) and an Expo config plugin.

**Rationale**:
- AdMob is the ad network the spec names (Assumptions). This package is the maintained React Native binding for it.
- Its current version declares `react-native >= 0.86` and `expo >= 47` as peers, so it fits Expo ~58 / RN 0.88.
- It ships the config plugin that writes the AdMob app id into the Android manifest and the iOS `Info.plist`, plus the
  iOS SKAdNetwork list.
- No Kotlin or Swift of our own is needed. Spec 022 needed its own module because no package covered its native
  behaviour; ads do not have that problem.

**Device check (M0)**: a test banner and a test interstitial load and show on the reference phone with the new
architecture, in a development build (not Expo Go: the module is native).

**Alternatives considered**:
- Our own Expo module wrapping the Google Mobile Ads SDK: more native code to keep, and nothing gained.
- Ads inside the WebView (AdSense / Google's WebView API for Ads): forbidden by FR-003, and the app's WebView serves a
  local page that ad policy does not cover.
- Another network: not what the spec chose.

## R2 — The iPhone tracking prompt

**Decision**: `expo-tracking-transparency` ~58.1. `requestTrackingPermissionsAsync()` is called once, after the UMP step
and before the first ad request (FR-021). Its config plugin writes `NSUserTrackingUsageDescription` (English). The
Vietnamese text comes from the Expo config's top-level `locales` map (`locales.vi` → a JSON file of `Info.plist` keys;
check the file shape against the installed SDK 58 docs). iOS picks the language it uses for the app, so the prompt
cannot follow the in-app App Language setting of spec 012 (FR-021 as clarified).

**Rationale**:
- The app controls the order (consent first, then ATT) and the text, in both languages.
- A refusal leaves the advertising identifier unavailable; the ad SDK then requests ads without it, with no extra code.

**Alternatives considered**: UMP's own "IDFA explainer" message, configured in the AdMob console. It is configured
outside the repo, its text is not in our catalogue, and its order relative to the consent form is the console's choice.

## R3 — How a native banner sits in a slot that belongs to the WebView's layout

**Decision**: the host renders an absolutely positioned `<View>` holding one `BannerAd` (size `BANNER`, 320 × 50 dp),
centred, above the WebView. It sits at the rectangle that the page declares for its slot. The page measures the slot
with `getBoundingClientRect()` and a `ResizeObserver`, and on `orientationchange` / `resize`. It sends
`{ x, y, width, height }` in CSS px.

**Rationale**:
- With the page's `width=device-width` viewport, 1 CSS px = 1 dp, so no scale is needed. The host adds the WebView's
  own origin (the top inset `View`, the left inset padding of `routes/index.tsx`).
- The slot is fixed: it is outside the scroll container (spec 013 FR-024), so its rectangle changes only on layout
  changes, not on scroll. No per-frame syncing is needed.
- The overlay takes touches only inside its own rectangle; the rest of the WebView is unaffected.

**Alternatives considered**: moving the tab bar, Now playing bar and slot into native views beside the WebView. That
splits the phone chrome of spec 013 / 022 across two renderers, and changes the WebView's height on every screen
change.

## R4 — Never one frame of banner over the wrong thing (hide-first)

**Decision**: two independent hiders. Each one is enough on its own.

1. **Page side, synchronous**: `adsStore` subscribes to three things outside React and sends
   `ads.setBanner { seq, visible: false }` from the subscriber, i.e. before the next route or layer paints:
   - the router's history (`history.listen` / the HashRouter location);
   - `useBackCloseStore` (every phone layer registers there);
   - an `adBlockers` counter that layers outside `useBackClose` (menus, toasts, the expanded import card) increment.
2. **Host side**: `routes/index.tsx` hides the overlay on every `onNavigationStateChange`, on `Keyboard` `keyboardDidShow`
   (Android) / `keyboardWillShow` (iOS), on `AppState` ≠ `active`, and when the WebView is remounted.

The banner shows again only on a `setBanner { visible: true }` whose `seq` is newer than the last hide. Every hide
raises the host's minimum `seq`. A visible request sent before a hide (and delivered late) is therefore ignored.

**Rationale**: a message from the page is asynchronous (one `postMessage` → host dispatch → React Native commit). The
host-side navigation hook catches route changes even if the page's message is late or lost. The page-side hook catches
layers that do not navigate.

**Device check (M3)**: on Android, `onNavigationStateChange` fires for the HashRouter's history changes (the host
already relies on it for `canGoBack`). If a layer's `pushState` turns out not to fire it, the page-side hider still
covers it.

## R5 — Banner size and width

**Decision**: always the standard `BANNER` size (320 × 50 dp), centred. The slot is the full available width and
exactly 50 dp high, painted with the slot's theme background. If the slot is narrower than 320 dp, no banner is
requested (clarification 2026-12-04, FR-006a).

**Rationale**:
- A fixed size means the slot's height is known before any request, so SC-002 holds (0 px movement).
- The ad is never stretched or clipped.

**Alternatives considered**:
- Anchored adaptive banners: their height depends on the width (50–90 dp), which was rejected in clarification.
- `FULL_BANNER` / `LEADERBOARD` on wide screens: also rejected in clarification.

## R6 — Refreshing and hidden banners

**Decision**:
- The banner ad unit's refresh is set in the AdMob console to 60 s (the console's minimum is 30 s), so FR-011 needs no
  code.
- When hidden, the `BannerAd` view is **unmounted**, not made transparent. It is mounted again (a new request, subject
  to R12 / R13) when the slot is declared visible.

**Rationale**:
- An ad that refreshes or counts impressions while it is not visible violates ad policy.
- Unmounting is the only state the package guarantees stops both refreshing and impressions.

**Trade-off**: returning to the Library after a layer starts a new banner request. This is accepted; the R13 wait still
applies to failures.

## R7 — Interstitial lifecycle

**Decision**: `InterstitialAd.createForAdRequest(unitId, requestOptions)`.

- **Preload**: only when the page says the cap would allow an interstitial within the next break (`ads.preloadInterstitial`),
  on the Library, and only once the record is past FR-018.
- **Show**: only through `ads.showInterstitial`, which answers `{ shown: false, reason: 'not_loaded' }` at once when no
  ad is loaded (FR-015).
- **Close**: `AdEventType.CLOSED` resolves the call with `{ shown: true }`, and the host emits `ads { kind:
  'interstitial', state: 'closed' }`. The page then records the time (cap).
- **Sound**: `mobileAds().setAppMuted(true)` once at init, so video interstitials start muted (FR-015a). Google notes
  that muting can lower video eligibility; this is accepted.
- **Back**: on Android, Back while it shows closes it, as the SDK's own activity allows. The app's Back handler is not
  involved because the ad activity has focus.

**Alternatives considered**: loading at the break, which would make the reader wait (forbidden by FR-015).

## R8 — Consent (UMP) and non-personalised ads

**Decision**: `ads.prepare` runs these steps once per app start, called by the page only on the Library hub once the
threshold has passed:

1. `AdsConsent.requestInfoUpdate()`.
2. `AdsConsent.loadAndShowConsentFormIfRequired()`.
3. On iPhone, the ATT prompt (R2), if not yet determined.
4. `mobileAds().initialize()`, only if `getConsentInfo().canRequestAds`.

The page learns `personalised` from `AdsConsent.getUserChoices().selectPersonalisedAds`. Every request sets
`requestNonPersonalizedAdsOnly` when it is false. "Privacy & ad choices" calls `AdsConsent.showPrivacyOptionsForm()`.
The row is shown only while `privacyOptionsRequirementStatus === REQUIRED` (FR-022).

In development builds, `debugGeography` can be set to EEA through `ads.config.json` `debug.geography`. It is ignored
in release.

**Rationale**:
- UMP is the consent tool AdMob requires in the EEA, UK and Switzerland.
- The SDK also reads the TCF string itself; the non-personalised flag is the belt-and-braces for refused
  personalisation (FR-020).
- A consent form that fails to load (offline, error) leaves `canRequestAds` false, so no ads (spec edge case). It is
  tried again on the next Library visit.

## R9 — Configuration, ids and builds

**Decision**: one committed file, `source/app/platforms/native/ads/ads.config.json`:

```json
{ "enabled": false,
  "android": { "appId": "", "bannerId": "", "interstitialId": "" },
  "ios":     { "appId": "", "bannerId": "", "interstitialId": "" },
  "policy": {} }
```

A new root `app.config.js` (Expo reads it with `app.json` as its input) does three things:
- it adds the `react-native-google-mobile-ads` plugin with the platform app ids. An empty id is replaced by Google's
  public sample app id, so the SDK finds an id at start and never crashes, and that platform is marked `appIdIsSample`.
- it adds `extra.ads = { enabled, android, ios, policy, appIdIsSample }`.
- it adds the `expo-tracking-transparency` plugin with the purpose string.

The host reads `Constants.expoConfig.extra.ads`:
- **available** only when the switch is on, the platform's app id is real, and its banner / interstitial ids are
  non-empty (each format separately);
- **development** (`__DEV__`): only `TestIds.BANNER` / `TestIds.INTERSTITIAL`, whatever the file holds (FR-025, US5
  scenario 3). The app id may stay the sample one there;
- **Expo Go**: the native module is missing → `available: false`, `reason: 'platform'`. No file may import
  `react-native-google-mobile-ads` statically: in Expo Go the import itself throws. `host/ads-sdk.ts` loads it with a
  guarded `require` and hands out everything else, including the `BannerAd` component, so `createAdsSdk()` returns
  `null` there and the overlay renders nothing.

The plugin's `delayAppMeasurementInit: true` keeps the SDK quiet until `initialize()` runs.

**Rationale**:
- AdMob ids are public (they ship inside the app), so they can be committed.
- A missing iOS id changes nothing for Android (FR-026). The switch being one value covers FR-001.

**Gate**: `tests/ads-config.test.ts` fails if the committed `enabled` is `true` before the release gate. This is the
same pattern as the audiobook ZIP and transcription gates.

## R10 — The usage record (threshold, banner start, cap) and where it lives

**Decision**: core `ads/usage-record.ts`, kept as JSON under the WebView storage key `readmate.adUsage.v1`, written on
every change. It holds:
- `firstLaunchDay` (local `YYYY-MM-DD`, set once);
- `usedDayCount` + `lastUsedDay` (the distinct local days with a foreground: a new day is counted only when it is
  later than `lastUsedDay`);
- `maxSeenAt` (ms; the latest clock value seen);
- `bannersStartedDay`;
- `foregroundMs` (total);
- `lastInterstitialAtForegroundMs`;
- `interstitialDay` + `interstitialsToday`;
- `slotReservedHint` (whether the slot was reserved the last time `status()` answered), read synchronously at start so
  the first Library paint already has the slot and nothing moves when `status()` arrives (FR-007 / SC-002).

`bannersStartedDay` is set by the first `{ kind: 'banner', state: 'loaded' }` event, i.e. the day a banner was really
shown, not the day the threshold passed (FR-018).

Clock moved back (`now < maxSeenAt`): no new used day is counted, and elapsed days are measured from `maxSeenAt`. The
record is never shortened or reset (FR-017).

The record is NOT an app setting, so Reset App Settings does not touch it. Otherwise a reset would restart the
threshold, which FR-017 forbids.

**Rationale**:
- The rules are pure core code tested on Node.
- The WebView is where boot and `readmate:foreground` events already arrive (spec 017).
- The host imports no core (OD-1).
- If storage is cleared, the threshold starts again, which only ever makes ads start later. That is allowed.

**Alternatives considered**: a host-owned JSON file. It would duplicate the rules in the host (no core there) or need
an opaque load / save pair, for no gain: the WebView's storage is persistent on both platforms.

## R11 — Detecting the natural break

**Decision**: `hooks/app/adBreakTracker.ts`:

1. **Start**: it starts counting foreground time when a book's opening reaches `firstPage` (`readerOpeningStore`), or
   when the phone audiobook player screen mounts. It pauses on `readmate:foreground` hidden / `lifecycle background`.
2. **Leave**: when the route leaves `/reader/:bookId` for `/library`, it waits for the session flush the Reader already
   performs on leave. It then asks core `interstitialDecision(record, now, ctx)` with:
   - `{ foregroundMsInBook, leftBy: 'back' | 'removed' | 'failed', audioPlaying, readAloudSpeaking, layerOpen }`;
   - the cap values from the policy.
3. **Show**: on `show`, it calls `ads.showInterstitial`.

`leftBy` is `removed` when the book was removed. It is `failed` when the opening never reached `firstPage`.

**Rationale**:
- One place observes the break; the decision is pure.
- Nothing about the book crosses to the host: the call has no arguments beyond the decision itself.

## R12 — Offline

**Decision**: `expo-network` in the host. Before mounting a banner, preloading or showing anything, the host reads
`getNetworkStateAsync()`. While `isConnected === false` or `isInternetReachable === false`, it skips the request and
answers `offline`. A `null` value ("not known yet", common right after start) counts as online: a failed request is then
handled by the R13 wait. A network state listener remounts the banner when the connection returns, if it is still declared
visible.

**Rationale**:
- FR-005 forbids a request while the app knows it is offline.
- Spec 021 gave the phone no connectivity group; the operating system's signal is the source the spec allows.

## R13 — Retry wait after failures, and the audio guard

**Decision**:
- **Retry wait**: per format, in host memory. The first failure waits 60 s, and each further failure doubles the wait
  up to 30 min. A success resets it. While offline nothing is tried (FR-016).
- **Audio guard**: the host also refuses `showInterstitial` while its native audio player (spec 022) reports
  `playing`, whatever the page decided.

**Rationale**: these hard limits are in the host so that a wrong page decision cannot break them.

## R14 — Keyboard and other layers

**Decision**: the host hides on keyboard show (R4). Layers that do not register in `useBackCloseStore` (menus, toasts,
the expanded import card) call `useAdBlocker(active)`, which increments the store's blocker count.

The core rule `bannerVisible` is false while the count is above 0, the select mode is on, any back-close layer is open,
or a book is opening.

## R15 — Interface text

**Decision**:
- A new catalogue area `ads` (en / vi), with `privacyChoices.title` = "Privacy & ad choices" / "Quyền riêng tư và lựa
  chọn quảng cáo", plus a one-line hint. Vietnamese wording follows the glossary (no "bạn").
- The ATT purpose string is in `app.config.js` (en) and in `source/app/platforms/native/ads/locales/vi.json` (vi).
- There is no "Ad" label on the banner: the ad carries its own AdChoices mark (clarification: low impact).
- The consent form's text belongs to UMP and follows the device language.

## R16 — Proving that Desktop has no ad code

**Decision**:
- `check:build-split` gets a forbidden list for the Desktop renderer bundle: `google-mobile-ads`, `ca-app-pub-`,
  `googleads`, `AdsConsent`, `tracking-transparency`.
- `check:desktop-package` applies the same list to `app.asar`.
- `check:boundaries` gets a rule: only `source/app/platforms/native/{host,routes}/**` may import
  `react-native-google-mobile-ads`, `expo-tracking-transparency` or `expo-network`. A negative test covers it.

The shared UI imports only `@app/platforms/ads`, which resolves to `ads.electron.ts` (no-op) on Desktop.

**Rationale**: SC-007 is checked by the same gate as every other build rule.

## R17 — iOS without its ids

**Decision**: with empty iOS ids, `app.config.js` writes Google's sample iOS app id and `appIdIsSample: true`. The
host reports `available: false` in release and uses test ids in development (US5). The plugin's SKAdNetwork list is
Google's default list. Building and running is checked later on a Mac (quickstart M12). No source change is needed
when the real ids arrive: edit `ads.config.json`, then rebuild.

## R18 — Release gate before switching ads on

**Decision**: `enabled` stays `false` in the repository until all of these are done:
- M0–M11, M13 and M14 pass on the reference Android phone (M12 is the later iOS check);
- the published privacy policy (the external GitHub Pages site of `PRIVACY_POLICY_URL`) names the ad provider and the
  identifiers collected;
- the Play data safety form declares the advertising ID and the `AD_ID` permission that the SDK adds;
- the App Store privacy details are updated before an iOS release;
- the AdMob console is set: the apps are registered, `app-ads.txt` is published on the developer site the store
  listing names, banner refresh is 60 s, the interstitial allows image + video, and content rating is General audience;
- every ad request sets `maxAdContentRating: G` and `tagForChildDirectedTreatment: false` (FR-023).

The gate test (R9) holds the value in the repository.
