# Readmate Mobile (`source/app/platforms/native`)

The phone app is a thin React Native host around a WebView. The WebView runs the **same React UI as Desktop**
(`source/app/`), built for the browser by Vite, with a Mobile implementation of `window.api` (the
"Mobile Bridge") in place of Electron's preload + IPC. Spec: `specs/008-shared-core-architecture/` (architecture and
contracts); feature map: `docs/implementation_plan/mobile_webview.md`.

```
React Native host (this folder)                  WebView (this folder + source/app/)
├── routes/index.tsx   WebView, boot values      ├── main.ts                sets __READMATE_HOST__, builds window.api
├── host/rpc.ts        host-services dispatcher  │                          (create-api.ts), then imports @app/main
├── host/sql-service   expo-sqlite (sql.*)       ├── bridge/*               window.api groups (library, overlay, import,
├── host/file-service  picker, staging, books/   │                          txt, app); unavailable.ts for the rest
├── host/app-service   app.info, system bars …   ├── stores/*               SQLite stores on the host's sql.* service
└── host/local-server  starts modules/local-server├── db/*                   Mobile schema baseline + migrations
                                                 └── source/app (screens, components, hooks: unchanged;
                                                       phone branches behind isMobileHost())
modules/local-server/  Kotlin + Swift loopback
                       HTTP server (UI + book bytes)
modules/audio-player/  Kotlin: Media3 audiobook player (MediaSessionService) + Android TTS queue (Read Aloud)
plugins/with-loopback-cleartext.js   release builds allow cleartext to 127.0.0.1 only
```

- **One channel for messages, one for bytes.** Small JSON requests go over `postMessage` (`contracts/host-services.md`);
  book bytes and covers come from the loopback server on `127.0.0.1` with a per-launch token (`decisions/local-file-server.md`).
  No real file path ever reaches the UI.
- **Copy-based library.** An imported book is copied into app storage (`books/{uuid}/file`); the user's file is never
  referenced or written.
- **First release**: EPUB, PDF, TXT (read-only), Markdown; bookmarks, highlights and notes; reading position and
  appearance. Cloud, URL import, annotation transfer and audiobook ZIP / transcription are hidden on the phone and
  answer `NOT_AVAILABLE_ON_PLATFORM` in the bridge (`contracts/mobile-bridge.md`); later specs added the phone reader
  tools (020-*) and single-file audiobooks (022).
- **Audiobooks (spec 022)**: an audio book is imported like any book (copied, digested natively, probed by the native
  player, tags / chapters / cover read from ranges of the copy) and played by `modules/audio-player`: one Media3
  `ExoPlayer` in a `MediaSessionService`, reading `books/{uuid}/file` directly — no audio byte and no path crosses the
  WebView. The shared player store drives it through the `@app/platforms/audioElement` adapter (`NativeAudioElement`,
  host service `audio.*`, event `audio`); it keeps playing in the background, on the lock screen and in the
  notification, has its own sleep timer, and writes a position checkpoint (`audio-checkpoint.json`) that the WebView
  reconciles into SQLite. After a WebView reload the UI re-attaches to the running session. Map:
  `docs/implementation_plan/mobile_audiobooks.md`; contracts: `specs/022-mobile-audiobooks/contracts/`.
- **Phone UI**: Library and Settings are Desktop's screens with phone CSS (`source/app/styles/phone.css`) and small branches;
  the Reader is a separate Mobile Reader (`source/app/screens/Reader/phone/`) on the same core hooks
  (`contracts/phone-ui.md`).

## Commands (from the repository root)

| Command | What |
|---|---|
| `npm run build:web` | Build the WebView UI into `web-dist/` (Vite, `vite.native.config.ts`; pdf.js legacy build on Mobile) |
| `npm run dev:web` | Same, watching |
| `npm run dev:mobile` | `expo start` — Expo Go: the UI comes from Metro over the LAN, books in 1 MiB chunks (≤ 20 MB per book). Development only |
| `npm run android` | `npm run build:web` then `expo run:android` — the native build with the local server, packaging the freshly built WebView UI (needs the Android SDK and JDK 17+) |
| `npm run mobile:typecheck`, `npm run mobile:typecheck:web` | Host and WebView TypeScript |
| `npm run mobile:test` | vitest: host services, bridge, stores, migrations against Desktop's contract fixtures |
| `npm run mobile:lint` | ESLint (this folder keeps its own Expo config) |

Also: `npm run check:boundaries` (dependency rules R1–R3, R5–R9, R11, R12), `npm run check:build-split`.

## Android build notes (Windows)

- Build one or two ABIs while developing: `cd android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a,x86_64`.
  With all four ABIs and parallel Gradle, CMake/ninja on Windows can fail with `manifest 'build.ninja' still dirty after
  100 tries` or a locked `*_timing.txt`; `--no-parallel` avoids both (see `specs/008-shared-core-architecture/m5-results.md`).
- Kotlin unit tests of the local server: `./gradlew :local-server:testDebugUnitTest`; of the audiobook player
  (checkpoint file, sleep timer, headset skip mapping): `./gradlew :audio-player:testDebugUnitTest`.
- `modules/audio-player` declares `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and `WAKE_LOCK` for
  background playback. `POST_NOTIFICATIONS` is deliberately not requested: a media-session notification is exempt on
  Android 13+, and with notifications turned off the player shows a hint instead (research R7).
- Kotlin sources must not contain a lone carriage return inside a string literal (Windows editors can insert one before
  an escaped `\r\n`); the compiler then reports `Expecting '"'`.

## Ads (spec 023)

The phone shows Google AdMob ads (a Library banner and a rare interstitial); see
`docs/implementation_plan/mobile_ads.md`. Notes for running them:

- **A development build is required** (`npm run android`): `react-native-google-mobile-ads` is a native module, so in
  Expo Go `host/ads-sdk.ts` finds nothing and every ad call answers "not available" — the app works, without ads.
- The switch and ids are in `ads/ads.config.json`. It is committed with `"enabled": false` and placeholder ids
  (`"xxx"`). To see ads locally, set `"enabled": true` (never commit it): a development build then uses Google's
  **test unit ids** whatever ids are configured; a release build needs real ids for its platform. Invalid ids make
  `app.config.js` use Google's sample app ids. Rebuild after any change (`app.config.js` is read at build time).
- To skip the 3-day threshold while testing, add a local `policy` override (for example
  `"policy": { "thresholdUsedDays": 1, "thresholdElapsedDays": 0, "interstitialWaitDays": 0, "naturalBreakMinForegroundMs": 60000 }`), and
  `"debug": { "geography": "eea" }` to test the consent form outside the EEA.
- `EXPO_PUBLIC_ADS_M0=1 npm run android` turns on the M0 harness (development builds only): a test banner at the
  bottom, consent, and a test interstitial 10 s after start, with a small log. Record results in
  `specs/023-mobile-ads/m0-results.md`.

## iOS

The Swift side of the local server and every host module are written for iOS, but nothing has been built or run on iOS
yet (M6, a separate task). What is unproven is listed in `specs/008-shared-core-architecture/ios-readiness.md`.
