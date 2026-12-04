# Implementation Plan: 023 — Ads on the phone app (banner + interstitial, Android and iOS)

**Branch**: `023-mobile-ads` (work stays on `anle-dev`) | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/023-mobile-ads/spec.md`

## Summary

Ads are drawn **only by the React Native host**, through `react-native-google-mobile-ads` (AdMob banner + interstitial,
Google's consent tool UMP), plus `expo-tracking-transparency` on iPhone and `expo-network` for the offline check
(research R1, R2, R12). The shared UI never loads ad code. It only answers three questions and passes the answers to
the host through a new `ads.*` host service:

- **where the slot is**: the rectangle of the reserved 50 dp slot, in dp relative to the WebView;
- **whether a banner may show now**: a pure core rule over route, view, select mode, open layers and the opening state;
- **whether this moment is a natural break**: a pure core rule over foreground time in the book, audio, the cap and the
  usage record.

The host lays a native `BannerAd` (fixed 320 × 50 dp, centred) over the WebView exactly on that rectangle. It hides the
banner first on any change: every WebView navigation (route changes and the history entries that layers push), the
keyboard, going to the background. The banner returns only when the page declares it again with a newer sequence
number (R3, R4).

Interstitials are preloaded on the Library once they are allowed. They are shown only if already loaded when the reader
leaves a book after ≥ 5 min of foreground time, after the session has been saved (R7, R11).

The host enforces the hard limits whatever the page asks:

- the switch and the per-platform ids;
- consent before any request (UMP, then ATT on iPhone);
- no request while offline;
- the retry wait of 60 s doubling to 30 min;
- no interstitial while native audio plays (R8, R12, R13).

**Configuration**: one committed file, `source/app/platforms/native/ads/ads.config.json`, holds the switch, the
Android / iOS ids (may be empty) and optional overrides of the policy values. A new root `app.config.js` feeds it to the
ad SDK's config plugin and to `extra.ads`. An empty app id becomes Google's sample app id, so the SDK never crashes at
start, and the ads stay off at runtime. Development builds always use Google's test ids (R9).

The usage threshold, cap and entitlement are a pure core module (`source/core/src/ads/`). Their record is kept in the
WebView's storage adapter (R10).

Desktop gets nothing: its `ads.electron.ts` adapter is a no-op, and the build checks refuse any ad reference in the
Desktop renderer bundle or `app.asar` (R16). There is no SQLite migration.

## Technical Context

**Language/Version**: TypeScript ~6.0 (core, shared UI, Mobile WebView bridge, React Native host). No Kotlin or Swift
of our own: the ad module, the tracking module and the network module are maintained packages with config plugins.

**Primary Dependencies**: Expo SDK ~58 and React Native 0.88 (installed; the native folder's `AGENTS.md` still points at
the v57 docs, so read the docs of the installed SDK). `react-native-webview` 14.

New packages:
- `react-native-google-mobile-ads` 17.5.x (peer `react-native >= 0.86`, `expo >= 47`; Expo config plugin; banner,
  interstitial, `AdsConsent` = UMP);
- `expo-tracking-transparency` ~58.1 (iOS ATT prompt + `NSUserTrackingUsageDescription`);
- `expo-network` ~58 (connectivity state in the host).

All three run in the React Native host only. The WebView bundle and Desktop never import them (R16).

**Storage**:
- WebView storage adapter key `readmate.adUsage.v1`: the usage record, persistent and NOT reset by Reset App Settings
  (R10).
- Host memory only: the retry wait per format and the banner sequence number.
- UMP's own storage: the consent state.
- `ads.config.json`: committed build configuration.
- No SQLite change.

**Testing**:
- vitest in `source/core/tests/ads/*`: usage record, threshold, clock backwards, cap, natural break, banner visibility,
  backoff, policy overrides, entitlement.
- `source/app/platforms/native/tests/ads-*.test.ts`: host ads service with a fake SDK (consent before request, offline,
  backoff, hide-first, sequence numbers, test ids in development, empty ids), config gate (`enabled` committed `false`),
  `app.config.js` output.
- Build checks: `check:build-split` and `check:desktop-package` get a forbidden ad-reference list.
- Manual device runs M0–M14 in [quickstart.md](./quickstart.md).

**Target Platform**: Android phone (first release; reference phones of spec 022). iOS builds from configuration with
the ads off or on test ids, and is tested later on a Mac (US5). Desktop: unchanged, and proven to contain no ad code.

**Project Type**: mobile app (Expo React Native host around a WebView running the shared React UI) with a shared core.

**Performance Goals**:
- SC-003: the Library paints its books with no added wait, because nothing in the Library path awaits an ad call; ad
  init and consent run after `app.uiReady`.
- The banner overlay follows its slot within one frame of a declared change.
- Hiding happens before the next screen paints. The host hides on the navigation event, and the UI sends its hide
  synchronously from the history / layer subscription before React renders the next route.

**Constraints**:
- FR-003: no ad web code in the WebView.
- The host imports no `@core` (spec 008 OD-1). Rules live in core and run in the WebView; the host enforces only the
  hard limits.
- Ad requests carry no keywords, content URL or anything about books (FR-024).
- Dependency rules R7 / R8 / R12.
- Spec 013's release-bundle check (`grep -c "Banner 320" web-dist/assets/*.js` = 0) stays.
- AdMob policy: no ad on screens without content, never under a finger, never over a layer.

**Scale/Scope**: one banner slot (Library hub, collections list, a collection's page), one interstitial format, two
platforms, two interface languages. The usage record is under 1 KB.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it sets no gates. The binding rules are the
repository's (CLAUDE.md, spec 008 / 009 contracts):

| Gate | Before | After design |
|---|---|---|
| R1–R3 core stays pure | ✅ `src/ads/*` are pure functions with `now` / `today` passed in; no provider names, no timers | ✅ data-model.md |
| R7 / R8 / R12 platform boundaries | ✅ SDK only in `platforms/native/host` + `routes`; the UI reaches it through `platforms/ads.native.ts` → host client; Desktop gets `ads.electron.ts` (no-op) | ✅ contracts/ad-placement-ui.md |
| Host services contract (spec 008): small JSON messages, validated, no paths | ✅ `ads.*` methods validate every argument; the rectangle is numbers only; events carry states, not SDK errors | ✅ contracts/host-ads-service.md |
| R9 only `api.electron.ts` reads `window.api` | ✅ untouched: ads use their own adapter, not `window.api` | ✅ |
| FR-002 / SC-007: Desktop has no ad code | ✅ adapter split + forbidden-reference list in `check:build-split` and `check:desktop-package` | ✅ contracts/ads-config.md |
| Privacy: nothing about books, notes, files or reading sent | ✅ requests built in the host with no targeting fields; the natural-break call carries no book id | ✅ contracts/host-ads-service.md |
| i18n: every interface text in `en` + `vi`, no UI literals, glossary | ✅ new `ads` catalogue area; ATT purpose string in both languages through the app config's `locales` | ✅ contracts/ad-placement-ui.md |
| Spec 013 FR-022 slot place kept; FR-023 superseded only while the switch is on | ✅ switch off → zero-height slot in user builds, as today | ✅ |
| Book files never modified; no migration | ✅ nothing touches books or SQLite | ✅ |

No violation.

## Project Structure

### Documentation (this feature)

```text
specs/023-mobile-ads/
├── plan.md              # This file
├── research.md          # Phase 0: R1–R18
├── data-model.md        # Phase 1: config, policy, usage record, entitlement, consent, placement, decisions
├── quickstart.md        # Phase 1: automated checks + manual device runs M0–M14
├── contracts/
│   ├── host-ads-service.md   # ads.* host methods, the `ads` host event, host-side hard limits
│   ├── ad-placement-ui.md    # slot layout per screen, visibility rule, natural break, More entry, adapters
│   └── ads-config.md         # ads.config.json, app.config.js, test ids, release gate, Desktop exclusion checks
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
app.config.js                      # NEW: wraps app.json; ad SDK plugin (app ids or Google sample ids), extra.ads,
                                   #   expo-tracking-transparency plugin + purpose string, top-level `locales` (vi purpose string)
package.json                       # + react-native-google-mobile-ads, expo-tracking-transparency, expo-network

source/core/src/
├── ads/                           # NEW (pure)
│   ├── ad-policy.ts               # AdPolicy defaults + resolveAdPolicy(overrides) with ranges
│   ├── usage-record.ts            # record / reducer: foreground day, clock backwards guard, threshold, banner start,
│   │                              #   foreground time, interstitial history; parse / serialize
│   ├── banner-visibility.ts       # bannerSlotReserved(...), bannerVisible(...) from route / view / layers / opening
│   ├── interstitial-decision.ts   # naturalBreak(...) + interstitialDecision(record, now, ctx) → show | skip(reason)
│   ├── entitlement.ts             # 'free' | 'premium' | 'special' + what each allows; currentEntitlement() = 'free'
│   └── index.ts
├── config/ads.ts                  # NEW: DEFAULT_AD_POLICY numbers (no provider names, no ids)
└── i18n/catalogue/{en,vi}/ads.ts (+ index)   # NEW area: "Privacy & ad choices" + hint

source/core/tests/ads/*.test.ts    # NEW

source/app/
├── platforms/
│   ├── ads-types.ts               # NEW: AdsAdapter interface (status, prepare, setBanner, preload, show, privacy)
│   ├── ads.native.ts              # NEW: host client calls `ads.*`, subscribes to the `ads` host event
│   └── ads.electron.ts            # NEW: no-op (available: false), no import of anything ad-related
├── hooks/app/
│   ├── adsStore.ts                # NEW (zustand): status, consent, usage record load / save, slot reserved,
│   │                              #   placement seq, banner hide-first subscription, interstitial preload
│   └── adBreakTracker.ts          # NEW: foreground time in the open book / player; on leave → decision → show
├── components/ads/PhoneAdSlot.tsx # NEW (replaces screens/Library/phone/AdSlot.tsx): reserves 50 dp, measures rect,
│                                  #   keeps the development placeholder behind import.meta.env.DEV when ads are off
├── screens/Library/phone/MobileLibraryHub.tsx                 # use PhoneAdSlot (select mode keeps the actions)
├── screens/Library/components/collections/CollectionsHub.tsx  # phone: PhoneAdSlot at the bottom (list + page)
├── screens/Settings/components/privacy/PrivacySettings.tsx    # "Privacy & ad choices" row when required
├── styles/phone.css               # slot background / height tokens
└── App.tsx                        # start adsStore after uiReady (phone only)

source/app/platforms/native/
├── ads/ads.config.json            # NEW: { enabled: false, android: {...}, ios: {...}, policy?: {...} }
├── host/ads-service.ts            # NEW: `ads.*` methods + hard limits (switch, ids, consent, offline, backoff, audio)
├── host/ads-sdk.ts                # NEW: thin port over react-native-google-mobile-ads (fakeable in tests)
├── host/host-runtime.ts           # register the `ads` service; protocol.ts: HostEventName + 'ads'
├── host/lifecycle.ts              # background → hide banner (already sends lifecycle)
├── routes/index.tsx               # render <AdBannerOverlay/> over the WebView; onNavigationStateChange → hide
├── host/AdBannerOverlay.tsx       # NEW: absolutely positioned BannerAd at the declared rect; Keyboard → hide
├── bridge/ads.ts                  # NEW: WebView side of the `ads` calls (used by ads.native.ts)
└── tests/ads-service.test.ts, ads-config.test.ts, app-config.test.ts   # NEW

source/scripts/check-build-split.mjs, desktop package check   # forbidden ad references (Desktop bundle + app.asar)
```

**Structure Decision**: the existing single project (spec 009).
- **Core**: pure rules in `source/core/src/ads`.
- **UI**: placement and break detection in `hooks/app` + `components/ads`, behind a new platform adapter `ads.*`, the
  established pattern for a host-specific concern.
- **SDK**: only in the React Native host (`platforms/native/host` + `routes`).
- **Desktop**: gets only the no-op adapter.

## Phases (outline for /speckit-tasks)

1. **Foundations**:
   - packages + `app.config.js` + `ads.config.json` (switch off) + config gate test;
   - core `src/ads` + `config/ads.ts` + tests;
   - `ads` catalogue area;
   - host `ads-sdk.ts` port + `ads-service.ts` skeleton (`status`) + protocol event;
   - adapters `ads.native.ts` / `ads.electron.ts`;
   - Desktop forbidden-reference checks.
   - **M0 device gate**: a test banner and a test interstitial on the reference Android phone in a development build
     (new architecture), before any UI work.
2. **US1, banner (P1)**:
   - `PhoneAdSlot` on hub / collections list / collection page;
   - `adsStore` placement + hide-first;
   - `AdBannerOverlay`, plus hide on navigation / keyboard / background;
   - < 320 dp rule; offline + retry wait.
3. **US2, consent (P1)**: `ads.prepare` (UMP → ATT → SDK init), non-personalised requests, "Privacy & ad choices" in
   More, debug geography in development.
4. **US4, threshold (P2)**: usage record wired to boot / foreground events, threshold gate before `prepare`, banner
   start date.
5. **US3, interstitial (P2)**: `adBreakTracker`, decision + cap, preload on Library, show after session flush, host
   audio guard, muted video.
6. **US5, iOS from configuration (P3)**: empty iOS ids → sample app id + off; iOS plugin values (SKAdNetwork ids, purpose
   strings); build check on a Mac later.
7. **Polish**:
   - docs: CLAUDE.md "Phone ads (spec 023)" section + `docs/implementation_plan/mobile_ads.md`;
   - privacy policy / Play data safety / App Store privacy text (outside the repo, release gate);
   - `npm run check`; manual quickstart M0–M14;
   - turn the switch on only after the release gate.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Native overlay positioned from a rectangle the page declares | FR-003 (no ad in the WebView) while the slot sits inside the WebView's layout, above the WebView's own tab bar | Moving the tab bar and slot to native views: rewrites spec 013's phone chrome and splits one layout across two renderers (R3) |
| Hide-first on every navigation, with sequence numbers | FR-008 / FR-010: never one frame of banner over the next screen or a layer | Relying on the page alone to say "hide": a route change paints before an async message lands, and a dropped message would leave a banner over the Reader (R4) |
| Root `app.config.js` | The ad SDK needs its app id in the native manifest at build time, and FR-026 needs empty ids to still build | Hand-editing `app.json` per build: error-prone, and an empty id crashes the SDK at start (R9) |
