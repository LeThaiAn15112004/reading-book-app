# 023 — Device results (M0 gate and manual runs)

Template written with the implementation (T023). Every run below needs the reference Android phone (or a Mac for M12)
and has **not** been run yet: the implementation was done without a device. Fill one block per run; keep failed runs
too (with the date), do not overwrite them.

Ids: the committed `source/app/platforms/native/ads/ads.config.json` holds the placeholder `"xxx"` for every id and
`"enabled": false`. `"xxx"` is not a valid AdMob id, so the build uses Google's **sample app ids** and, in a development
build, Google's **test unit ids**; a release build stays without ads (`reason: 'no_ids'`). For M0–M11 set
`"enabled": true` locally (never commit it) and, for a shortened threshold, a local `policy` override.

## Run header (copy per run)

| Field | Value |
|---|---|
| Date | |
| Device / model | |
| Android version / security patch | |
| Android System WebView version | |
| Build type (development / release, internal testing) | |
| Commit | |
| Local config (`enabled`, ids real / test, policy overrides, debug geography) | |

## Run 2026-12-09 — user acceptance (023 closed)

| Field | Value |
|---|---|
| Date | 2026-12-09 |
| Device / model | the user's Android phone (model not recorded) |
| Build type | development build |
| Commit | `b5eb387` (the fix below) and later |
| Local config | `enabled: true`, real AdMob ids, `policy` shortened (`thresholdUsedDays: 1`, `thresholdElapsedDays: 0`, `interstitialWaitDays: 0`) |
| Result | **Accepted by the user**: "mobile ads ok", 023 closed. The per-check rows below were not filled in one by one. |

Finding on the first launch (fixed): red screen "MobileAds.initialize() must be called prior to setting app muted
state." — `prepare()` called `setAppMuted(true)` before `initialize()`, as the contract said. The Android SDK throws
on its own thread, outside the JS `try`. Fixed in `b5eb387`: configuration → `initialize()` → `setAppMuted(true)`;
contract, tasks and the fake SDK updated.

## M0 — SDK gate (T024; blocks US1)

Development build (`npm run android`) with `EXPO_PUBLIC_ADS_M0=1` and a local `"enabled": true`. The harness
(`host/AdBannerOverlay.tsx` → `AdsM0Harness`) prepares consent, shows a test banner at the bottom and shows a test
interstitial 10 s after start; its log lines are drawn under the banner.

| Check | Pass / fail | Notes |
|---|---|---|
| The app starts with the sample app id (no crash at launch) | | |
| New architecture (RN 0.88) is on and the SDK module loads | | |
| Consent info + form run (`consent info: …` lines) | | |
| Test banner loads (`banner loaded`) | | |
| Test interstitial loads (`interstitial loaded`) | | |
| Test interstitial shows (`interstitial shown`) and closes (`interstitial closed`) | | |
| Android Back closes the interstitial | | |

If anything fails: stop and revisit research R1 before US1.

## US1 — banner (T033: M1–M5, M13)

| Run | Pass / fail | Notes |
|---|---|---|
| M1 placement (hub, collections list, collection page; Now playing bar) | | |
| M2 rotation, < 320 dp, large font | | |
| M3 never on another screen / layer, not one frame (60 fps recording) | | |
| M4 airplane mode, network back | | |
| M5 invalid unit / no fill, retry 60 s → 120 s … | | |
| M13 SC-003 launch median difference ≤ 100 ms (10 + 10 cold launches) | | |

## US2 — consent (T038: M6, M7)

| Run | Pass / fail | Notes |
|---|---|---|
| M6 EEA: no request before the answer; refuse → non-personalised; More → "Privacy & ad choices" | | |
| M7 not EEA: no form, no "Privacy & ad choices" row | | |

## US3 — interstitial (T045: M9, M10, M11)

| Run | Pass / fail | Notes |
|---|---|---|
| M9 read ≥ minimum, Back → saved, then interstitial; again at once → none | | |
| M10 audiobook playing, reminder open, failed opening, removed book → none | | |
| M11 Back closes it → Library; background + return → no new one | | |

## US4 — threshold (T048: M8)

| Run | Pass / fail | Notes |
|---|---|---|
| M8 real policy, fresh install: nothing on day 1; clock moved back counts nothing | | |

## US5 — iOS readiness and Android release build (T051; M12 later)

| Run | Pass / fail | Notes |
|---|---|---|
| Android release build with Android ids only (`npx expo prebuild` + release): builds, manifest has the real Android app id, iOS untouched | | |
| M12 iOS (on a Mac, later): release with empty iOS ids → no request; development → test ads; ATT once after consent | | open until a Mac is available |

## Network log (M14)

| Case | Pass / fail | Notes |
|---|---|---|
| (a) committed config, 2 min of use: no Google ad host contacted | | |
| (b) `enabled: true`, before the threshold: none | | |
| (c) EEA before the answer: only the consent tool's own requests | | |
