# Quickstart: validating 023 — Ads on the phone app

Contracts: [host-ads-service.md](./contracts/host-ads-service.md), [ad-placement-ui.md](./contracts/ad-placement-ui.md),
[ads-config.md](./contracts/ads-config.md). Data and rules: [data-model.md](./data-model.md).

## Automated (every change)

From the repository root:

```sh
npm run sdk:test          # source/core/tests/ads/*: record, threshold, clock back, cap, break, visibility, policy
npm run mobile:test       # host ads service (fake SDK), config gate (enabled=true, real ids, policy/debug empty), app.config.js output
npm run check             # incl. boundaries rule for ad packages, build-split + desktop-package forbidden ad references
```

Expected:
- every check is green;
- `grep -c "Banner 320" source/app/platforms/native/web-dist/assets/*.js` = 0 (spec 013 check, still valid);
- `grep -rlE "google-mobile-ads|ca-app-pub-|AdsConsent" source/app/platforms/electron/dist` returns nothing.

## Device setup (manual runs)

- **Build**: an Android **development build** (`npm run android`), not Expo Go: the ad module is native. Use the
  reference phone of spec 022.
- **Config**: in a local, uncommitted edit of `ads.config.json`, set `"enabled": true` and shorten the clocks with
  `policy`:
  - `thresholdUsedDays: 1`, `thresholdElapsedDays: 0`, `interstitialWaitDays: 0`;
  - `interstitialMinGapForegroundMs: 120000`, `naturalBreakMinForegroundMs: 60000`.

  Revert the edit before committing (the gate test fails otherwise).
- **Ids**: development builds use Google's test ids whatever the file says. Never tap live ads of the app.
- **Consent runs**: set `debug.geography: "eea"` and clear the app's data between runs.

## Manual runs

| Id | Steps | Expected |
|---|---|---|
| M0 | Fresh development build, ads enabled, shortened threshold, open the Library | A "Test Ad" banner appears in the slot; a test interstitial can be preloaded and shown from a test break (SDK works on RN 0.88 new architecture) |
| M1 | Library hub, collections list, open a collection; repeat with an audiobook session (Now playing bar, once spec 022 US4 exists) | Banner centred, 320 × 50, in the 50 dp slot; 8 dp above the slot and 8 dp below it (to the Now playing bar, or to the tab bar when there is none); the list ends above it; banner and Now playing bar never overlap and keep their full tap areas; the list does not move when the app starts and the slot appears |
| M2 | Rotate, split screen to < 320 dp wide, large font / display size | < 320 dp: slot empty, same height; content never covered; banner never clipped or scaled |
| M3 | From the Library: open a book (each format), the audiobook player, More and a section page, the Add books picker, a sheet, the book menu, the keyboard (search), a toast, the import card expanded, select mode | No banner on any of them, not even for one frame during the transition (record the screen at 60 fps); the banner returns on the Library |
| M4 | Airplane mode, open the Library; turn the network back on | Slot empty, same height, no request in the debug log; the banner loads after the network returns |
| M5 | Use an invalid unit id (local edit) or force no fill | Nothing shown, no message; the next try waits 60 s, then 120 s… (log) |
| M6 | Fresh install, EEA debug geography | No ad request before the consent answer (SDK debug log, SC-004); refuse → requests are non-personalised; More → "Privacy & ad choices" reopens the form |
| M7 | Fresh install, not EEA | No consent form; banner after the threshold; no "Privacy & ad choices" row |
| M8 | Fresh install with the real threshold (3 / 3 days), launch on day 1 | No banner, no consent form, no request; with the clock moved back, the record does not count a day or shorten anything (SC-009) |
| M9 | Read a book ≥ the minimum time, go back | Position saved, then a test interstitial (muted if video); close it → Library, same state; go back again at once → none (gap) |
| M10 | Start an audiobook, leave the player while it plays; open a book from a reminder notification; let an opening fail; remove the open book | No interstitial in any of them |
| M11 | Show an interstitial, press Back, and also send the app to the background and return | Back closes the ad and lands on the Library; return from background shows no new interstitial |
| M12 | (Later, on a Mac) iOS build with empty iOS ids; then with test ids in development | Release: builds, runs, no request, nothing shown; development: test ads; the ATT prompt appears once, after consent, in the language iOS uses for the app |
| M13 | SC-003: cold-launch the app 10 times with ads off and 10 times with ads on (threshold passed, consent settled), timing launch → first book cover painted (`READMATE_TIMING`-style log or screen recording) | Median difference ≤ 100 ms |
| M14 | FR-001 / FR-005 / SC-004: with a proxy or the device's network log, (a) committed config (`enabled: false`): launch, use the app 2 min; (b) `enabled: true`, fresh install before the threshold; (c) EEA geography, before answering the form | No request to Google ad hosts (`googleads.g.doubleclick.net`, `pagead2.googlesyndication.com`, `googleadservices.com`, …) in (a) and (b); in (c) only the consent tool's own requests until the answer |

## Release gate (before committing `"enabled": true`)

1. Research R18 checklist done: privacy policy, Play data safety (advertising ID / `AD_ID`), App Store privacy (before
   an iOS release), AdMob console settings, `app-ads.txt`.
2. M0–M11, M13 and M14 pass on the reference Android phone with the real ids in a release build installed through
   internal testing, with the phone registered as an AdMob test device (`testDeviceIdentifiers` in a local config, or
   in the AdMob console) so its requests are never counted as live traffic; never tap ads.
3. Update the gate test and `ads.config.json` in one reviewed commit.

### Release gate checklist (T057)

The switch stayed `false` while the feature was built. **2026-12-09: the user turned it on in the repository and
closed 023** (commits `1fc38c4`, then the gate commit). The items below were not ticked at that time; they still have to
be done before a store release with ads.

- [ ] Privacy policy text on the external GitHub Pages site: the app shows ads from Google AdMob; the device's advertising
      identifier may be used (personalised ads only with consent, ATT on iOS); books, notes and reading are never sent.
- [ ] Play Console data safety: "Device or other IDs" (advertising ID) collected and shared for advertising; the
      `com.google.android.gms.permission.AD_ID` permission declared (added by the SDK's manifest).
- [ ] App Store privacy details (before an iOS release): Identifiers → Device ID, used for third-party advertising;
      tracking declared only when ATT allows it.
- [ ] AdMob console: both apps registered (Android, iOS), real app ids and unit ids in `ads.config.json` (local, then
      the reviewed commit); banner refresh 60 s; interstitial allows image + video; maximum ad content rating G;
      `app-ads.txt` published on the developer site.
- [ ] The reference phone registered as a test device (`testDeviceIdentifiers` / AdMob console) for M0–M14 with real ids.
- [ ] M0–M11, M13, M14 recorded in `m0-results.md`; M12 recorded or explicitly deferred to the first iOS release.
