# Audiobooks on iPhone (spec 027)

Spec, plan, research and results: `specs/027-ios-audiobooks/` (`device-results.md` holds what was checked on the
Simulator and what is "not verified on hardware"). The iPhone reuses the phone audiobook stack of specs 022 / 026
unchanged — the shared UI, core, bridge and host services (`host/audio-service.ts`, `host/zip-service.ts`) do not branch
per platform; only the two native modules gained an iOS side with the SAME JS face as Android
(`native/tests/native-module-parity.test.ts` compares the function and event names).

## Switch and availability

- `features.iosAudiobooksEnabled` (core `config/features.ts`) is `false` in every commit until a run on a PHYSICAL
  iPhone (FR-021; gate `source/core/tests/config/ios-audiobooks-gate.test.ts`). Android never reads it.
- At the bridge handshake (`native/bridge/index.ts`), `audiobooksHere = android || iosAudiobooksEnabled || DEV`
  (`MobileApiOptions.developmentBuild` overrides DEV in tests). It sets `setPhonePlatformFeatures` (`host.native.ts`:
  `audiobooks` / `audiobookZipImport` availability) and `setPhoneAudioPlatform` (`bridge/import-audio.ts`). Where it is
  off: the picker offers no audio format and no `.zip`, a picked audio file / ZIP is refused with
  `main.messages.import.audiobooksNotOnThisPhone` before anything is copied, and the `audio` / `zipImport` groups answer
  `NOT_AVAILABLE_ON_PLATFORM` (`native/tests/ios-audiobook-gate.test.ts`).
- Formats per phone platform: core `PHONE_AUDIO_PLAYBACK_STATUS.{android,ios}`; iOS has `ogg` / `opus` `unsupported`
  (AVFoundation has no Ogg container), refused even in development builds. Everything else stays `pending` until a
  real-device run (T024: Simulator evidence alone does not mark a format `verified`).

## Native modules (`source/app/platforms/native/modules/`)

| File | Role (research ref) |
|---|---|
| `audio-player/ios/AudioPlayerModule.swift` | JS face `ReadmateAudioPlayer`, errors as coded exceptions |
| `audio-player/ios/AudioPlayerController.swift` | one `AVPlayer` per process; attach / replace / same-book chapter swap with `replaceCurrentItem` (R1); state, events (`time` only while active), checkpoints, sleep timer, Read Aloud hand-over |
| `audio-player/ios/AudioSessionGlue.swift` | `.playback` / `.spokenAudio`, interruptions (resume only with `.shouldResume`), headphones unplugged → pause (R2) |
| `audio-player/ios/NowPlaying.swift` | `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter`: skip intervals = reader's lengths, scrub, next / previous = `trackCommand` when a chapter file exists in that direction, else a skip (R3) |
| `audio-player/ios/CheckpointWriter.swift`, `SleepTimer.swift` | Android's checkpoint file / keys and sleep rules, Foundation only (R4) |
| `audio-player/ios/AudioProbe.swift` | `AVAssetReader` decodes ≥ 0.2 s within 3 s, no audio session touched (R5) |
| `audio-player/ios/AudioPaths.swift` | Documents-relative files; chapter basename rule; `probeFile` only under `zip-import/` |
| `zip-extract/ios/ZipExtractModule.swift`, `ZipEntryExtractor.swift`, `Crc32.swift`, `ZipPaths.swift` | `ReadmateZipExtract`: one entry per call, raw DEFLATE via Compression (`COMPRESSION_ZLIB`), size / CRC / SHA-256, `PATH_DENIED` outside `zip-import/`, `books/`, `staging/` (R7) |

Read Aloud (`ReadAloudModule.swift`) calls `AudioPlayerController.shared.suspendSessionForReadAloud()` before it takes the
lock screen and `restoreSessionAfterReadAloud()` after it ends (the Android names).

## Checks

- `npm run ios:native-checks` (Mac only, not CI): `modules/*/ios/tests/*.swift` compiled with their `// sources:` and run
  — checkpoint file + sleep rules, player paths, ZIP extractor (stored / deflated, prefixes, damaged archives, paths,
  cancel).
- `npm run mobile:test`: `ios-audiobook-gate.test.ts`, `native-module-parity.test.ts`; core `sdk:test`:
  `audio/audio-formats.test.ts` (per-platform table), `config/ios-audiobooks-gate.test.ts`.
- Simulator runs: `specs/027-ios-audiobooks/quickstart.md`, results in `device-results.md`.
