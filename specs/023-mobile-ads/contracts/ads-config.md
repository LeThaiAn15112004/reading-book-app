# Contract: ad configuration, builds and Desktop exclusion

## `source/app/platforms/native/ads/ads.config.json` (committed)

```json
{
  "enabled": false,
  "android": { "appId": "", "bannerId": "", "interstitialId": "" },
  "ios":     { "appId": "", "bannerId": "", "interstitialId": "" },
  "policy":  {},
  "debug":   {}
}
```

- These are AdMob public ids (they ship inside the app), not secrets.
- `policy` takes the `AdPolicy` fields of data-model.md; anything invalid falls back to the default.
- `debug.geography` (`"eea"` / `"not_eea"`) is used only in development builds.
- **Gate**: `source/app/platforms/native/tests/ads-config.test.ts`. Ads were turned on by the user's decision on
  2026-12-09 (023 closed): the committed file holds `"enabled": true`, the real AdMob ids (never the sample / test
  ones), `"policy": {}` and `"debug": {}`; the test fails on anything else. A shortened policy or a debug geography for
  a device run stays local. Turning ads off again is a reviewed edit of that test and this file.

## Root `app.config.js`

Expo loads it with `app.json` as its input (`({ config }) => …`). It must:

1. **Read and validate** `ads.config.json`. An id of the wrong shape counts as empty.
2. **Add** `["react-native-google-mobile-ads", {...}]` with:
   - `androidAppId` / `iosAppId`: the configured app id, or Google's public sample app id when empty:
     - Android: `ca-app-pub-3940256099942544~3347511713`;
     - iOS: `ca-app-pub-3940256099942544~1458002511`;
   - `delayAppMeasurementInit: true`;
   - the default SKAdNetwork list.
3. **Add** `["expo-tracking-transparency", { "userTrackingPermission": "<English purpose string>" }]`.
4. **Add** the top-level `locales` map, `locales.vi` → `./source/app/platforms/native/ads/locales/vi.json` (Vietnamese
   purpose string as an `Info.plist` key). Check the key and the file's shape against the installed SDK 58 docs before
   writing it: the Expo config key is the top-level `locales`, not `ios.locales`.
5. **Set** `extra.ads = { enabled, android, ios, policy, debug, appIdIsSample: { android, ios } }`.
6. **Leave** every other key of `app.json` unchanged. A test (`tests/app-config.test.ts`) runs the function on the real
   `app.json` and checks:
   - the plugins list still holds every existing plugin;
   - empty ids → sample ids + `appIdIsSample`;
   - a malformed id → treated as empty.

## Ids by build

| Build | Ad unit ids used | App id in the native manifest |
|---|---|---|
| Development (`__DEV__`), any platform | `TestIds.BANNER`, `TestIds.INTERSTITIAL` only | the configured one, or the sample |
| Release, platform ids complete | the configured ids | the configured one |
| Release, platform ids missing (e.g. iOS today) | none: the platform's ads are off (`reason: 'no_ids'`) | the sample (the SDK starts and stays idle) |
| Expo Go | none (`reason: 'platform'`; the native module is absent) | n/a |

## Desktop exclusion (FR-002, SC-007)

- **`check:build-split`**: the Desktop renderer bundle (`dist/`) contains none of `google-mobile-ads`, `ca-app-pub-`,
  `googleads`, `AdsConsent`, `tracking-transparency`, `expo-network`.
- **`check:desktop-package`**: `app.asar` contains none of them, and no `react-native-google-mobile-ads`,
  `expo-tracking-transparency` or `expo-network` folder.
- **`check:boundaries`**: a new rule allows imports of `react-native-google-mobile-ads`, `expo-tracking-transparency`
  and `expo-network` only from `source/app/platforms/native/{host,routes}/**`, with a negative test. The shared UI and
  the WebView bridge import only `@app/platforms/ads`.
- **`electron-builder.json5`** and the Main package-deps allowlist do not change. The three packages are dependencies of
  the Expo host only, and `check:package-deps` proves they are not shipped.
