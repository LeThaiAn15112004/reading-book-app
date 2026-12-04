# Data Model: 023 — Ads on the phone app

No SQLite change. Everything below is either committed configuration, one WebView storage key, host memory, or the
consent tool's own storage. Pure types and rules live in `source/core/src/ads/` (no provider names, no ids, `now` and
`today` passed in).

## AdsConfig (committed, `source/app/platforms/native/ads/ads.config.json` → `extra.ads`)

| Field | Type | Rule |
|---|---|---|
| `enabled` | boolean | THE switch (FR-001). Committed `false` until the release gate (research R18); a gate test fails on `true`. |
| `android` / `ios` | `{ appId, bannerId, interstitialId }`, strings | May be empty (FR-026). `appId` matches `ca-app-pub-<16 digits>~<10 digits>`; unit ids match `ca-app-pub-<16 digits>/<10 digits>`. Anything else counts as empty. |
| `policy` | `Partial<AdPolicy>` | Optional overrides (FR-014 "without code changes"); validated by `resolveAdPolicy`. |
| `debug.geography` | `'eea' \| 'not_eea' \| undefined` | Development builds only (UMP debug geography); ignored in release. |
| `appIdIsSample` (added by `app.config.js`) | `{ android: boolean, ios: boolean }` | True when the empty id was replaced by Google's sample app id. |

**Availability per platform and format** (host, contract `host-ads-service.md`):
- in development: available when `enabled` (test ids always);
- in release: available when `enabled && !appIdIsSample[platform] && unitId !== ''`.

## AdPolicy (core `config/ads.ts` defaults + `ads/ad-policy.ts`)

| Field | Default | Range accepted from config | Source |
|---|---|---|---|
| `thresholdUsedDays` | 3 | 1–30 | FR-017 |
| `thresholdElapsedDays` | 3 | 0–30 | FR-017 |
| `interstitialWaitDays` | 7 | 0–60 | FR-018 |
| `interstitialMinGapForegroundMs` | 20 min | 5–240 min | FR-014 |
| `interstitialMaxPerDay` | 4 | 0–20 (0 = none) | FR-014 |
| `naturalBreakMinForegroundMs` | 5 min | 1–60 min | FR-012 (clarified 5 min) |
| `retryFirstMs` / `retryMaxMs` | 60 s / 30 min | 30 s–10 min / 1–120 min | FR-016 (applied by the host) |
| `bannerWidthDp` / `bannerHeightDp` / `slotGapDp` | 320 / 50 / 8 | fixed, not configurable | FR-006a, FR-009 |

`resolveAdPolicy(overrides)`: each field outside its range, or of the wrong type, falls back to its default; it never
throws. The test values of a development build (shortened clocks, quickstart) come in through the same overrides.

## AdUsageRecord (WebView storage key `readmate.adUsage.v1`, core `ads/usage-record.ts`)

| Field | Type | Meaning |
|---|---|---|
| `v` | `1` | Version. An unknown version → treated as a fresh record created today (only ever delays ads). |
| `firstLaunchDay` | `YYYY-MM-DD` | Local day of the first launch seen. Set once, never changed. |
| `usedDayCount` | integer ≥ 1 | Distinct local days with a foreground. |
| `lastUsedDay` | `YYYY-MM-DD` | The last counted day. |
| `maxSeenAt` | ms epoch | The highest clock value ever seen (clock-backwards guard). |
| `bannersStartedDay` | `YYYY-MM-DD \| null` | The day the first banner actually loaded (first `{ kind: 'banner', state: 'loaded' }` event); the FR-018 wait starts here. |
| `foregroundMs` | integer | Total foreground time while the record existed (for the 20-minute gap). |
| `lastInterstitialAtForegroundMs` | integer \| null | `foregroundMs` when the last interstitial closed. |
| `interstitialDay` / `interstitialsToday` | `YYYY-MM-DD \| null` / integer | The daily cap counter. It is reset when the local day differs. |
| `slotReservedHint` | boolean | Whether the slot was reserved the last time `status()` answered. Read synchronously at start so the first Library paint already has the slot (FR-007, SC-002); corrected when `status()` answers. Default `false`. |

**Transitions** (pure, `now` + `today` in, new record out):
- `onForeground(record, now, today)`:
  - if `now < maxSeenAt`: only `maxSeenAt` is kept; nothing else changes (no day counted, nothing shortened);
  - else: when `today > lastUsedDay`, `usedDayCount += 1` and `lastUsedDay = today`; `maxSeenAt = now`.
- `addForegroundTime(record, ms)`: `ms` is clamped to 0…(time since the last tick, max 60 s per tick), then added to
  `foregroundMs`.
- `thresholdPassed(record, policy, today)`: `usedDayCount >= thresholdUsedDays` AND
  `daysBetween(firstLaunchDay, max(today, day(maxSeenAt))) >= thresholdElapsedDays`.
- `markBannersStarted(record, today)`: sets `bannersStartedDay` once; called on the first banner `loaded` event.
- `setSlotReservedHint(record, reserved)`: stores the last answer of `bannerSlotReserved`.
- `onInterstitialShown(record, today)`: updates the day counter and `lastInterstitialAtForegroundMs`.

**Validation on load**: wrong types, dates in the future of `maxSeenAt`, or negative numbers → that field falls back to
its safest value (the one that delays ads), never to one that starts ads earlier.

## Entitlement (core `ads/entitlement.ts`)

`'free' | 'premium' | 'special'`. `currentEntitlement()` returns `'free'` in this release (FR-019).

| Value | Banner | Interstitial | Consent / ATT |
|---|---|---|---|
| `free` | per FR-006 | per FR-012–FR-018 | asked when required |
| `premium` | none | none after leaving a book | asked when required (other placements may exist later) |
| `special` | none | none | never asked |

## ConsentState (host; owned by UMP, read through `ads.status` / `ads.prepare`)

| Field | Type | Meaning |
|---|---|---|
| `status` | `'unknown' \| 'required' \| 'not_required' \| 'obtained'` | UMP consent status. |
| `canRequestAds` | boolean | The only gate for any request (FR-005, FR-020). |
| `personalised` | `boolean \| null` | false → every request is non-personalised; null = not known yet → treated as false. |
| `privacyOptionsRequired` | boolean | Shows "Privacy & ad choices" in More (FR-022). |
| `tracking` | `'not_applicable' \| 'not_determined' \| 'granted' \| 'denied'` | ATT on iPhone (FR-021); `not_applicable` on Android. |

## BannerPlacement (page → host, `ads.setBanner`)

| Field | Type | Rule |
|---|---|---|
| `seq` | integer, increasing per page load | The host ignores any message whose `seq` ≤ the last hide's `seq`. |
| `visible` | boolean | From core `bannerVisible(...)`. |
| `rect` | `{ x, y, width, height }` CSS px (= dp), finite, ≥ 0 | Required when `visible`. `height` must be 50 ± 1; `width < 320` → the host shows nothing. |

**Core rules** (`ads/banner-visibility.ts`):
- `bannerSlotReserved({ available, thresholdPassed, entitlement })`: true when ads are available on this platform, the
  threshold has passed and the entitlement allows a banner. Then the slot is 50 dp whether the ad loaded, failed or is
  offline (FR-007). Otherwise the slot has height 0 in user builds; the development placeholder remains under
  `import.meta.env.DEV`.
- `bannerVisible({ reserved, canRequestAds, screen, selecting, layersOpen, blockers, opening })`: all of these must
  hold:
  - `reserved`;
  - `canRequestAds`;
  - `screen ∈ { libraryHub, collectionsList, collectionPage }`;
  - `!selecting`, `layersOpen === 0`, `blockers === 0`;
  - `!opening`.

## InterstitialDecision (core `ads/interstitial-decision.ts`)

Input:
- `record`, `policy`, `now`, `today`, `entitlement`, `canRequestAds`;
- `{ foregroundMsInBook, leftBy: 'back' | 'removed' | 'failed', destination: 'top-level' | 'other', audioPlaying,
  readAloudSpeaking, layerOpen }`.

Output: `{ show: true } | { show: false, reason }`. The reasons are checked in this order:

| Reason | When |
|---|---|
| `entitlement` | not `free` |
| `no_consent` | `!canRequestAds` |
| `threshold` | the threshold has not passed |
| `wait_days` | fewer than `interstitialWaitDays` since `bannersStartedDay` |
| `not_a_break` | `leftBy !== 'back'`, or `destination !== 'top-level'`, or `foregroundMsInBook < naturalBreakMinForegroundMs` |
| `busy` | `audioPlaying`, or `readAloudSpeaking`, or `layerOpen` |
| `gap` | `foregroundMs − lastInterstitialAtForegroundMs < interstitialMinGapForegroundMs` |
| `daily_cap` | `interstitialsToday >= interstitialMaxPerDay` on `today` |

`shouldPreload(record, policy, today, entitlement, canRequestAds)`: true when only `not_a_break` and `gap` could still
block (so a loaded ad is ready at the next break). This keeps preloading — and its request — rare.

## Host retry state (memory, `host/ads-service.ts`)

Per format: `{ failures: number, nextTryAt: ms | null }`. After a failure, `nextTryAt = now + min(retryFirstMs ×
2^(failures−1), retryMaxMs)`; a success resets it. While offline nothing is attempted and the wait is not consumed.
