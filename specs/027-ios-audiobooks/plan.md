# Implementation Plan: 027 — Audiobooks on iPhone

**Branch**: `027-ios-audiobooks` (work stays on the current branch until the user decides) | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/027-ios-audiobooks/spec.md`

## Summary

Bring spec 022 (single-file audiobooks) and spec 026 (audiobook ZIP import, multi-chapter playback) to iPhone by writing
the iOS side of the two native modules the Android build already has — `ReadmateAudioPlayer` (AVPlayer + audio session
+ Now Playing / remote commands + native sleep timer + checkpoint file) and `ReadmateZipExtract` (Compression-framework
inflate + CRC-32 + SHA-256) — with exactly the Android JS face, so the host services, bridge, shared UI and core rules
stay unchanged. Two small TypeScript changes: the phone format table becomes per platform, and an iPhone availability
gate (`features.iosAudiobooksEnabled`, committed off; development builds on) keeps release builds from offering
audiobooks on iPhone until a physical-device check passes (FR-021). Verification on the iOS Simulator only.

## Technical Context

**Language/Version**: Swift 5.9 (iOS modules, deployment target iOS 18.2); TypeScript (bridge / core, existing)

**Primary Dependencies**: Expo SDK 57 modules API (`ExpoModulesCore`), AVFoundation, MediaPlayer, Compression,
CryptoKit — all system frameworks; no new npm or CocoaPods dependency

**Storage**: unchanged Mobile SQLite schema; files under the app Documents folder (`books/`, `zip-import/`,
`staging/`, `audio-checkpoint.json`)

**Testing**: vitest (`npm run sdk:test`, `npm run mobile:test`) for the TypeScript parts and the Swift/Kotlin
face-parity test; a standalone `swift` check script for the pure Swift helpers (Mac only, not CI); manual Simulator
runs per `quickstart.md`

**Target Platform**: iPhone, iOS 18.2+ (Simulator iOS 18.6 / 26.2 for checks); Android and Desktop unchanged

**Project Type**: mobile app host (Expo + WebView) — native modules only

**Performance Goals**: chapter gap < 1 s; preview of 20 × 25 MB ZIP < 10 s; import < 2 min (spec SC-005, SC-006)

**Constraints**: memory bounded by buffers (never a whole track in memory); no sound during import probes; checkpoint on
disk before the app can be suspended; no path crosses to the WebView; Android answers byte-identical

**Scale/Scope**: 2 Swift modules (≈ 700 + 200 lines estimated), ~5 TypeScript files touched, 1 new catalogue text

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so the project rules of `CLAUDE.md` are the gates:

| Gate | Status |
|---|---|
| Dependency rules R1–R3, R5–R9, R11–R13 (`check:boundaries`) | Pass — Swift lives in `platforms/native/modules/**`; core change is pure data/config; the host adapter change stays in `host.native.ts` |
| `check:build-split` / `check:desktop-package` (no native code in the Desktop bundle) | Pass — no Desktop file changes |
| Book files never mutated; no path to the WebView | Pass — same contracts; modules take ids / relative paths validated by the host |
| Feature switch committed off + release gate test (as `audiobook-zip-gate`, transcription gate) | Pass — `iosAudiobooksEnabled` + `ios-audiobooks-gate.test.ts` |
| i18n: every new text in en + vi, glossary | Pass — one new message |
| `desktop-main-changes.json` | N/A — no Main file changes |

Post-design re-check: still passes (no contract change on Android; no new IPC channel; no migration).

## Project Structure

### Documentation (this feature)

```text
specs/027-ios-audiobooks/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── ios-audio-player-module.md
│   ├── ios-zip-extract-module.md
│   └── phone-platform-availability.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
source/app/platforms/native/modules/
├── audio-player/
│   ├── ios/AudioPlayerModule.swift        # REWRITE: real module (was the NOT_AVAILABLE stub)
│   ├── ios/AudioPlayerController.swift    # NEW: AVPlayer, state machine, swap, session, interruptions (R1, R2)
│   ├── ios/NowPlaying.swift               # NEW: MPNowPlayingInfoCenter + MPRemoteCommandCenter (R3)
│   ├── ios/AudioProbe.swift               # NEW: AVAssetReader probe (R5)
│   ├── ios/CheckpointWriter.swift         # NEW: same JSON as Android (R4)
│   ├── ios/SleepTimer.swift               # NEW (R4)
│   ├── ios/ReadAloudModule.swift          # + suspend / restore the audiobook session around Read Aloud (R2)
│   └── AudioPlayer.podspec                # description + frameworks (AVFoundation, MediaPlayer)
└── zip-extract/
    ├── expo-module.config.json            # + "apple"
    ├── ZipExtract.podspec                 # NEW
    └── ios/ZipExtractModule.swift, ios/ZipEntryExtractor.swift   # NEW (R7)

source/core/src/audio/audio-formats.ts     # PHONE_AUDIO_PLAYBACK_STATUS per platform (R6)
source/core/src/config/features.ts         # + iosAudiobooksEnabled (R8)
source/core/src/i18n/catalogue/{en,vi}/main-messages.ts   # + import.audiobooksNotOnThisPhone
source/core/tests/audio/audio-formats.test.ts, tests/config/ios-audiobooks-gate.test.ts
source/app/platforms/host.native.ts   # setPhonePlatformFeatures; 'audiobooks' / 'audiobookZipImport' per platform
source/app/platforms/native/bridge/index.ts, import-audio.ts, import.ts # gate + platform-aware format status
source/app/platforms/native/tests/ios-audiobook-gate.test.ts, native-module-parity.test.ts
ios/ (generated by prebuild; pods re-installed)                         # no hand edits expected
```

**Structure Decision**: native work only inside the existing Expo local modules (autolinked from
`source/app/platforms/native/modules`), mirroring the Android file split; TypeScript changes limited to the format
table, the availability gate and tests.

## Phases

- **A — Gate + single-file player (US1, US2)**: per-platform formats, iOS switch + gate, `AudioProbe`, controller,
  session, Now Playing, sleep, checkpoints. Exit: quickstart checks 1–5.
- **B — Multi-chapter (US3)**: chapter swap on the same player, `trackNav` / `trackCommand`, `trackFile` checkpoints.
  Exit: quickstart check 6 (playback part).
- **C — ZIP (US4)**: Swift extractor, `probeFile`, podspec / config. Exit: quickstart checks 6–7.
- **D — Notes and removal (US5)**: no new native code expected (shared stores + `closeIfBook`); Exit: check 8, then 9.

## Risks

| Risk | Mitigation |
|---|---|
| Simulator hides real-device behaviour (memory, Bluetooth, interruptions) | FR-021: release gate stays off; results say "not verified on hardware" |
| Chapter gap with `replaceCurrentItem` above 1 s | measure in phase B; fallback: preload the next item when `trackNav.hasNext` (AVQueuePlayer) without moving the rule out of the WebView |
| Read Aloud and audiobook sharing one AVAudioSession | explicit suspend / restore as on Android; quickstart check during phase A |
| Disk space for iOS builds (≈ 10 GB free on this Mac) | clean DerivedData before the first build |

## Complexity Tracking

No violations.
