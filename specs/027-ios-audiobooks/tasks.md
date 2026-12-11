# Tasks: 027 — Audiobooks on iPhone

**Input**: Design documents from `specs/027-ios-audiobooks/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included — research R10 asks for core / `mobile:test` tests (format table, gate, bridge gate, Swift–Kotlin
face parity) and a Mac-only Swift check script. Device checks are manual Simulator runs (quickstart.md), recorded in
`device-results.md` as "verified on Simulator" / "not verified on hardware" (FR-021).

**Organization**: by user story (spec.md). Paths are from the repository root. `N` = `source/app/platforms/native`,
`AP` = `N/modules/audio-player`, `ZE` = `N/modules/zip-extract`.

Before writing any Swift module code, read the Expo SDK 57 modules docs (`N/AGENTS.md`:
https://docs.expo.dev/versions/v57.0.0/).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1 … US5 from spec.md

---

## Phase 1: Setup

**Purpose**: a working iOS development build on the Simulator before any feature work.

- [X] T001 Free disk space for iOS builds (delete `~/Library/Developer/Xcode/DerivedData/ReadmateReader-*` and `ios/build`; need ≥ 15 GB free, quickstart prerequisites) and record the free space in `specs/027-ios-audiobooks/device-results.md` (create it with a header: date, Xcode 26.2, Simulator iPhone 16 iOS 18.6 / 26.2, "no physical iPhone — FR-021")
- [X] T002 Build and launch the current app on the iPhone 16 / iOS 18.6 Simulator with `npm run ios` and record in `specs/027-ios-audiobooks/device-results.md` the baseline: picking an MP3 is refused today ("does not play"), the Audiobook ZIP entry state with the local ZIP switch on
- [X] T003 [P] Add the system frameworks to `AP/AudioPlayer.podspec` (`s.frameworks = 'AVFoundation', 'MediaPlayer'`) and replace its description "iOS answers NOT_AVAILABLE_ON_PLATFORM (spec 022)" with "Native audiobook player and Read Aloud (Android Media3, iOS AVFoundation)"
- [X] T004 [P] Create `ZE/ZipExtract.podspec` (name `ZipExtract`, iOS 18.2, Swift 5.9, `static_framework`, dependency `ExpoModulesCore`, frameworks `Compression`, `CryptoKit`, `source_files = 'ios/**/*.swift'`, same fields as `AP/AudioPlayer.podspec`) and change `ZE/expo-module.config.json` to `"platforms": ["apple", "android"]` with `"apple": { "modules": ["ZipExtractModule"], "podspecPath": "ZipExtract.podspec" }`
- [X] T005 Create the Swift check runner: `N/scripts/ios-native-checks.mjs` (runs `swift` on every `N/modules/*/ios/tests/*.swift` file concatenated with the pure source files it names in a `// sources:` first line, exits non-zero on failure) and the root `package.json` script `"ios:native-checks": "node source/app/platforms/native/scripts/ios-native-checks.mjs"` (Mac only; not added to `npm run check`)

---

## Phase 2: Foundational (blocking)

**Purpose**: the per-platform format table and the iPhone availability gate (FR-002, FR-021). Nothing on iPhone may be
offered before these exist.

- [X] T006 [P] Write the failing core tests in `source/core/tests/audio/audio-formats.test.ts`: `PHONE_AUDIO_PLAYBACK_STATUS.android` equals today's table (every key `pending`); `PHONE_AUDIO_PLAYBACK_STATUS.ios` has every `AUDIO_FORMAT_KEYS` key, `ogg` and `opus` are `unsupported`, the others `pending`; `phoneAudioPlaybackStatus(format, platform)` returns `undefined` for `aiff`, `toString`, `null`; `phoneImportableAudioFormats({ allowPending: true, platform: 'ios' })` never contains `ogg`, `opus`, `aiff`; with `allowPending: false` both platforms return `[]`
- [X] T007 Make `PHONE_AUDIO_PLAYBACK_STATUS` per platform in `source/core/src/audio/audio-formats.ts`: type `PhonePlatform = 'android' | 'ios'`, `PhoneAudioPlaybackStatus = 'verified' | 'pending' | 'unsupported'`, `android` = the current table unchanged, `ios` per data-model ("`unsupported` for ogg, opus"); `phoneAudioPlaybackStatus(format, platform)` and `phoneImportableAudioFormats({ allowPending, platform })` ("`unsupported` is never importable (not even in development builds)"); export from `source/core/src/audio/index.ts`; update every caller (`N/bridge/import-audio.ts`) — T006 passes
- [X] T008 [P] Add `iosAudiobooksEnabled: boolean` to `FeatureFlags` and the defaults in `source/core/src/config/features.ts` (committed value `false`, comment pointing to the gate test) and create the release gate `source/core/tests/config/ios-audiobooks-gate.test.ts` (same pattern as `audiobook-zip-gate.test.ts`: fails if the committed default is `true`)
- [X] T009 [P] Add the catalogue text `import.audiobooksNotOnThisPhone` to `source/core/src/i18n/catalogue/en/main-messages.ts` ("Audiobooks are not available on iPhone yet. Nothing was added.") and the same key in `source/core/src/i18n/catalogue/vi/main-messages.ts` ("Sách nói chưa dùng được trên iPhone. Không có gì được thêm." — check wording against `specs/012-app-ui-i18n/contracts/glossary.md`, no "bạn")
- [X] T010 Add `setPhonePlatformFeatures({ platform, audiobooks, audiobookZipImport })` to `source/app/platforms/host.native.ts` per `contracts/phone-platform-availability.md`: before the call, iOS reads `false` for `'audiobooks'` and `'audiobookZipImport'`, Android `true`; `isFeatureAvailable` reads the stored values for those two features; nothing else in `MOBILE_UNAVAILABLE` changes
- [X] T011 Call it from `N/bridge/index.ts` at the handshake (next to `setPurchasesHost`): `audiobooks = boot.platform === 'android' || features.iosAudiobooksEnabled || Boolean(import.meta.env?.DEV)`, `audiobookZipImport = audiobooks && features.audiobookZipImportEnabled`; build the `zipImport` group and pass the ZIP port to `createImportGroup` only when `audiobookZipImport`; when `audiobooks` is false, the `audio` group is `unavailableGroup('audio')`
- [X] T012 In `N/bridge/import-audio.ts`, refuse an audio file BEFORE copying it when audiobooks are off on this phone (`unsupported_format`, message `main.messages.import.audiobooksNotOnThisPhone`, nothing written); use `phoneAudioPlaybackStatus(decision.format, platform)` with the handshake platform; an `unsupported` status refuses with the existing `audioNotAccepted` text even in development builds
- [X] T013 In `N/bridge/import.ts`, refuse a `.zip` picked in "Add file" with the same message when `audiobookZipImport` is off on this phone (instead of answering `audiobook_zip`)
- [X] T014 [P] Write `N/tests/ios-audiobook-gate.test.ts` (vitest, `fake-host.ts` with `platform: 'ios'` and `'android'`): iOS + switch off + non-DEV → audio import refused before any `files.*` copy call, `zipImport` group unavailable, `.zip` in Add file refused, `isFeatureAvailable('audiobooks') === false`; iOS + switch on → same calls as Android; Android → identical results to today (run the existing `import-audio.test.ts` / `multi-chapter-audiobook.test.ts` unchanged)
- [X] T015 [P] Write `N/tests/native-module-parity.test.ts`: read `AP/android/.../AudioPlayerModule.kt` and `AP/ios/AudioPlayerModule.swift` (and later `ZE/android/.../ZipExtractModule.kt` vs `ZE/ios/ZipExtractModule.swift` when the Swift file exists), extract `AsyncFunction("name")` / `Function("name")` and `Events(...)` names, and assert the sets are equal (fails today: iOS lacks `probeFile`)
- [ ] T016 Run `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run lint`, `npm run check:boundaries`; then a Release Simulator build (`npx expo run:ios --configuration Release`) and record quickstart check 1 (gate) in `device-results.md`

**Checkpoint**: iPhone release builds offer no audiobook entry; Android unchanged; development builds reach the (still stubbed) native player.

---

## Phase 3: User Story 1 — Add a single audiobook on iPhone and listen (Priority: P1) 🎯 MVP

**Goal**: import a single audio file on iPhone and play it in the shared player with seek, skip, speed, chapters and resume.

**Independent Test**: quickstart checks 2 and 3 — MP3 with chapters and M4B import; play, seek, skip, speed, chapter; terminate, reopen: resumes.

### Tests for User Story 1

- [X] T017 [P] [US1] Write `AP/ios/tests/checkpoint-checks.swift` (`// sources: ../CheckpointWriter.swift`): one entry per book (latest wins), `updatedAt` strictly increasing, `trackFile` kept, unreadable file reads as empty and is rewritten, `ack` removes only on a matching `updatedAt`, the 5 s / ≥ 1 s interval rule; compare the JSON keys with the Android `CheckpointWriter.kt` field names
- [X] T018 [P] [US1] Write `AP/ios/tests/probe-path-checks.swift` (`// sources: ../AudioPaths.swift`): `bookFile(bookId)` = `{Documents}/books/{bookId}/file`; `probeFile` rejects `..`, absolute paths, symlinks leaving `{Documents}/zip-import/`, non-regular files; `trackFile` accepts only basenames matching `^[0-9]{1,4}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$`

### Implementation for User Story 1

- [X] T019 [P] [US1] Create `AP/ios/AudioPaths.swift`: Documents root via `FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)`, `bookFile`, `trackFile` (basename rule of T018), `probeFile` (resolve `standardizingPath` + `resolvingSymlinksInPath`, must stay under `zip-import/`, regular file) — errors `NOT_FOUND`
- [X] T020 [P] [US1] Create `AP/ios/CheckpointWriter.swift` per data-model "Playback checkpoint file": `{Documents}/audio-checkpoint.json`, entries `{ bookId, positionSeconds, durationSeconds|null, playbackRate, updatedAt (ISO, strictly increasing per write), trackFile|null }`, `Data.write(options: .atomic)`, `onTick` (5 s / moved ≥ 1 s), `writeNow`, `read`, `ack(bookId, updatedAt)` — T017 passes
- [X] T021 [P] [US1] Create `AP/ios/AudioProbe.swift` per research R5: `AVURLAsset`, audio track `isPlayable`, `AVAssetReader` linear-PCM output decoding ≥ 0.2 s of audio within 3 s on a background queue, duration from `load(.duration)` (0 = unknown); never touches `AVAudioSession`; result `{ durationSeconds }` or `NOT_PLAYABLE`
- [X] T022 [US1] Create `AP/ios/AudioPlayerController.swift` (main-thread singleton) per research R1 and data-model "Native session": one `AVPlayer`, `audioTimePitchAlgorithm = .timeDomain`, states `opening | ready | playing | paused | ended | error`, `open` (same `bookId` + `trackFile` → attach `{ sessionId, durationSeconds, attached: true, snapshot }`; another book → end the old session with `replaced` after its checkpoint), `play`, `pause`, `seek` (clamped), `setRate`, `setVolume(volume, muted)`, `setSessionInfo` (skip lengths, metadata, chapters; `labels` validated by the host and ignored), `close`, `closeIfBook`, `state()` (`notificationsEnabled: true`), events `state` / `time` (≈ 4/s, only while `applicationState == .active`) / `ended` / `error` / `sessionEnded`, with the same payload keys as `AudioPlayerController.kt`; checkpoints through T020 on every rule of research R4
- [X] T023 [US1] Rewrite `AP/ios/AudioPlayerModule.swift`: the full JS face of `AP/index.ts` (`probe`, `probeFile`, `open`, `play`, `pause`, `seek`, `setRate`, `setVolume`, `setSessionInfo`, `setSleep`, `close`, `state`, `takeCheckpoints`, `ackCheckpoint`, `closeIfBook`, event `onAudioEvent`) delegating to T019–T022, errors as coded exceptions (`NOT_FOUND`, `NOT_PLAYABLE`, `NO_SESSION`, `INVALID_ARGUMENT`) per `contracts/ios-audio-player-module.md`; remove `NotAvailableException` — T015 passes for `ReadmateAudioPlayer`
- [ ] T024 [US1] Build on the Simulator (`npm run ios`), run quickstart checks 2–3 with the format fixtures (`xcrun simctl addmedia` or Files), and record per format "plays / pauses / resumes / seeks on Simulator" or the refusal in `device-results.md`; set `PHONE_AUDIO_PLAYBACK_STATUS.ios` entries that passed to `verified` ONLY if the user agrees (Simulator-only evidence) — otherwise leave `pending`

**Checkpoint**: a development build plays single-file audiobooks on the Simulator with the app open.

---

## Phase 4: User Story 2 — Keep listening with the iPhone locked (Priority: P1)

**Goal**: background playback, Now Playing / Control Center / headphones, interruptions, sleep timer, resume after termination.

**Independent Test**: quickstart checks 4–5 on the Simulator; hardware-only parts recorded "not verified on hardware".

### Implementation for User Story 2

- [X] T025 [P] [US2] Create `AP/ios/AudioSessionGlue.swift` per research R2: category `.playback`, mode `.spokenAudio`, no `mixWithOthers`; activate before `play`, deactivate with `.notifyOthersOnDeactivation` on close; `interruptionNotification` (`.began` → pause + remember was-playing; `.ended` with `.shouldResume` and was-playing → play); `routeChangeNotification` `.oldDeviceUnavailable` → pause; notify the controller
- [X] T026 [P] [US2] Create `AP/ios/NowPlaying.swift` per research R3: `MPNowPlayingInfoCenter` (title, artist = author, chapter title, artwork from the book's cover file, elapsed, duration, rate — refreshed on state change and seek, not on a timer); `MPRemoteCommandCenter` `play`, `pause`, `togglePlayPause`, `skipBackward` / `skipForward` with `preferredIntervals` = the session's skip lengths, `changePlaybackPosition`, `nextTrack` / `previousTrack` = skip forward / back for a single-file book; all handlers removed on close
- [X] T027 [P] [US2] Create `AP/ios/SleepTimer.swift` per research R4: `off | at(epochMs) | position(seconds)`; `at` with a main-queue `DispatchSourceTimer`, `position` with `addBoundaryTimeObserver`; on fire: pause, write the checkpoint, emit `sleepFired { positionSeconds }`
- [X] T028 [US2] Wire T025–T027 into `AP/ios/AudioPlayerController.swift` and `AP/ios/AudioPlayerModule.swift` (`setSleep` parses `{ kind: 'off' } | { kind: 'at', atEpochMs } | { kind: 'position', seconds }`); write the checkpoint on `UIApplication.didEnterBackgroundNotification` and `willTerminateNotification` (wrapped in `beginBackgroundTask`)
- [X] T029 [US2] Port the Read Aloud hand-over in `AP/ios/ReadAloudModule.swift`: before Read Aloud speaks, call `AudioPlayerController.suspendSessionForReadAloud()` (pause the book, hand Now Playing / remote commands to Read Aloud); after it stops, `restoreSessionAfterReadAloud()` (Android names, `AudioPlayerController.kt` lines 272–285)
- [ ] T030 [US2] Run quickstart checks 4–5 on the Simulator (Home → background playback 5 min, Control Center Now Playing controls and scrub, sleep "1 min" in the background, `xcrun simctl terminate booted com.anle.readmate` then reopen → resume ≤ 5 s, Read Aloud then audiobook); record each line, and list SC-002, SC-004 and the hardware parts of SC-001 / SC-003 as "not verified on hardware" in `device-results.md`

**Checkpoint**: US1 + US2 = the P1 MVP on the Simulator.

---

## Phase 5: User Story 3 — Multi-chapter audiobook on iPhone (Priority: P2)

**Goal**: chapter after chapter with a gap < 1 s, previous / next chapter from app and system controls, resume in the right chapter.

**Independent Test**: a 3-chapter fixture book (`N/tests/audio-fixtures.ts` shape, inserted with the development bridge) plays across a boundary in the background; reopen resumes in chapter 2 at the saved second.

### Implementation for User Story 3

- [X] T031 [US3] In `AP/ios/AudioPlayerController.swift`, implement the same-book chapter swap per research R1: when the session's `bookId` equals the `open` request's and `trackFile` differs, `replaceCurrentItem(with:)` on the SAME player, keep Now Playing and remote commands, new `sessionId`, `startSeconds` seek before play, result `{ sessionId, durationSeconds: null, attached: false, snapshot }` (Android `swapTrack`)
- [X] T032 [US3] Add `trackNav { hasPrevious, hasNext }` to `setSessionInfo` in the controller and `AP/ios/NowPlaying.swift`: for a multi-chapter session `nextTrack` / `previousTrack` emit `trackCommand { command: 'next' | 'previous' }` when allowed (single-file keeps the skip mapping of T026); checkpoints carry `trackFile`
- [ ] T033 [US3] Run the multi-chapter part of quickstart check 6 with a fixture book: auto-advance gap measured from `state`/`ended` event timestamps (log them with `os_log` category `ReadmateAudio`), Control Center next / previous, terminate + reopen in chapter 2; record in `device-results.md`; if the gap is ≥ 1 s, apply the plan's risk fallback (preload the next item) and re-measure

**Checkpoint**: multi-chapter playback works on the Simulator independently of ZIP import.

---

## Phase 6: User Story 4 — Import an audiobook ZIP on iPhone (Priority: P2)

**Goal**: the shared ZIP preview, background import, refusals and cleanup on iPhone, byte-identical to Android.

**Independent Test**: quickstart checks 6–7 with `Test Book MP3.zip`, `Spoken Book.zip`, `Unsafe.zip`.

### Tests for User Story 4

- [X] T034 [P] [US4] Write `ZE/ios/tests/zip-extract-checks.swift` (`// sources: ../ZipEntryExtractor.swift ../Crc32.swift ../ZipPaths.swift`): CRC-32 of "123456789" = `0xCBF43926`; stored and deflated entries of a ZIP built in the test (with `/usr/bin/zip`) give the bytes and SHA-256 of the source files; wrong CRC / wrong size / bad local signature / method ≠ entry method → `INTEGRITY`; `limit` writes a prefix without the CRC check; paths outside `zip-import/`, `books/`, `staging/` or through a symlink → `PATH_DENIED`; cancel between buffers → `CANCELLED` and no output file

### Implementation for User Story 4

- [X] T035 [P] [US4] Create `ZE/ios/Crc32.swift` (table-driven, polynomial `0xEDB88320`, incremental) and `ZE/ios/ZipPaths.swift` (Documents-relative resolution, allowed roots `zip-import/`, `books/`, `staging/`, symlink-resolved, `PATH_DENIED`)
- [X] T036 [US4] Create `ZE/ios/ZipEntryExtractor.swift` per `contracts/ios-zip-extract-module.md`: local header (`0x04034b50`, method equal to `entry.method`, own name / extra lengths), stored copy or raw-DEFLATE inflate with `compression_stream` (`COMPRESSION_ZLIB`) in 256 KiB buffers, size == `entry.size` and CRC == `entry.crc32` (skipped when `limit` < size), `CryptoKit.SHA256` over written bytes, errors `INTEGRITY` / `NO_SPACE` / `CANCELLED` / `PATH_DENIED` / `READ_FAILED`, partial output removed on any error — T034 passes
- [X] T037 [US4] Create `ZE/ios/ZipExtractModule.swift` (`Name("ReadmateZipExtract")`, `AsyncFunction("extractEntry")` on a serial background queue with a cancel flag per `cancelId`, `AsyncFunction("cancel")` returning whether the id was running, result `{ size, sha256 }`); extend T015 to the ZIP module pair; update the comment in `ZE/index.ts` ("`null` … on iOS (not built)") to "`null` in Expo Go or a native build made before the module"
- [ ] T038 [US4] Re-run `npx pod-install` / `npm run ios` and confirm `zip.available` is `true` on the Simulator (development build); run quickstart checks 6–7: preview of `Test Book MP3.zip` (1, 2, 10; `__MACOSX` ignored; cover), import, `Spoken Book.zip`, `Unsafe.zip` refused with the Android message, cancel of a large ZIP leaves `zip-import/` empty, terminate during an import → next launch shows the "did not finish" notice and no half book; compare `{ size, sha256 }` of each extracted track with the Android emulator run (contract parity); record in `device-results.md`

**Checkpoint**: ZIP import works end to end on the Simulator.

---

## Phase 7: User Story 5 — Notes and removal on iPhone (Priority: P3)

**Goal**: Notes (single and multi-chapter) and removal work on iPhone through the shared stores.

**Independent Test**: quickstart check 8.

- [ ] T039 [US5] Run quickstart check 8 on the Simulator: Notes in two chapters, cross-chapter jump to the exact second, edit / delete / search; remove the playing multi-chapter book → `closeIfBook` stops playback, Now Playing cleared, `{Documents}/books/{bookId}` gone; remove a single-file book; record in `device-results.md` and fix any iOS-only difference in `AP/ios/AudioPlayerController.swift` (`closeIfBook` must clear Now Playing and deactivate the session)

---

## Phase 8: Polish & cross-cutting

- [X] T040 [P] Update `CLAUDE.md` (Mobile app section: iOS now has the audio-player and zip-extract modules, the `iosAudiobooksEnabled` switch and its gate; remove "iOS is not built yet" where it concerns audiobooks) and `specs/026-mobile-audiobook-zip-import/spec.md` FR-023 (pointer to spec 027)
- [X] T041 [P] Update `docs/implementation_plan/` audiobook phone map (the file spec 022 / 026 used) with the iOS module files and research R1–R8 decisions
- [ ] T042 Run `npm run check` (whole gate) and `npm run ios:native-checks`; fix failures
- [ ] T043 Re-run the spec 026 Android run-2 table on the emulator (quickstart check 9, SC-009) and record "Android unchanged" in `device-results.md`
- [ ] T044 Final summary in `device-results.md`: every SC with "verified on Simulator" or "not verified on hardware", the formats proposed for `verified` on iOS, and the statement that `iosAudiobooksEnabled` stays `false` (FR-021) until a physical-iPhone run

---

## Dependencies & Execution Order

- Setup (T001–T005) → Foundational (T006–T016) → user stories.
- US1 (T017–T024) before US2 (T025–T030): US2 wires into the controller of T022.
- US3 (T031–T033) needs US1's controller; independent of US2 except that its background check reuses T025.
- US4 (T034–T038) needs US3 for playback of the imported book; the extractor (T034–T037) can be written in parallel with US1–US3.
- US5 (T039) needs US1 (single-file) and US3 + US4 (multi-chapter).
- Polish after the stories that are delivered.

## Parallel Examples

- Phase 1: T003 and T004 together.
- Phase 2: T006, T008, T009 together; then T014 and T015 together after T010–T013.
- US1: T017, T018, T019, T020, T021 together, then T022 → T023 → T024.
- US2: T025, T026, T027 together, then T028 → T029 → T030.
- US4: T034 and T035 together while US1–US3 are in progress.

## Implementation Strategy

1. **MVP = Phases 1–4 (US1 + US2)**: single-file audiobooks with background listening on the Simulator, release builds still gated.
2. Add US3 (multi-chapter) → US4 (ZIP) → US5 (Notes / removal), checking each on the Simulator.
3. `iosAudiobooksEnabled` stays `false` in every commit; turning it on is a separate decision after a physical-iPhone run (FR-021).
