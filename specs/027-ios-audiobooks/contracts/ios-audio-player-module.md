# Contract: `ReadmateAudioPlayer` on iOS

The iOS module MUST expose exactly the JS face typed in `source/app/platforms/native/modules/audio-player/index.ts`
(same function names, argument order, result shapes, event payloads and error codes) as specified by
`specs/022-mobile-audiobooks/contracts/host-audio-service.md` and `specs/026-mobile-audiobook-zip-import/contracts/multi-track-playback.md`.
No TypeScript caller changes. A parity test reads the function names of `AudioPlayerModule.kt` and
`AudioPlayerModule.swift` and fails if they differ.

## iOS-specific meaning (everything else: as Android)

| Function / event | iOS rule |
|---|---|
| `probe(bookId)` / `probeFile(rel)` | research R5: decode ≥ 0.2 s with `AVAssetReader` within 3 s, no audio session; `NOT_FOUND` if the file is missing or (probeFile) outside `{Documents}/zip-import/` after resolving `..` and symlinks; `NOT_PLAYABLE` otherwise; `durationSeconds` 0 = unknown |
| `open` | resolves `{Documents}/books/{bookId}/file` or `…/tracks/{trackFile}` (basename re-checked, regular file inside the folder) else `NOT_FOUND`; attach / replace / same-book chapter swap on the same `AVPlayer` (R1) |
| `play` | activates the audio session (R2) first |
| `setRate` | `.timeDomain` pitch algorithm; rate applied while playing and remembered while paused |
| `setSessionInfo.labels` | accepted, validated by the host, not shown (system buttons are localised by iOS) |
| `setSessionInfo.trackNav` | enables `nextTrack` / `previousTrack` → `trackCommand` (R3) |
| `setSleep` | native timer / boundary observer (R4); fires `sleepFired` after pausing and writing the checkpoint |
| `state()` | `notificationsEnabled` is always `true` (no notification permission is involved on iOS) |
| `close` / `closeIfBook` | checkpoint, clear Now Playing, disable remote commands, deactivate the session |
| event `time` | only while `UIApplication.shared.applicationState == .active` |
| event `error.code` | `AVError` name or `NOT_PLAYABLE` / `NOT_FOUND` |

All functions run on the main queue (the controller is main-thread confined); `probe*` do their decoding off the main
queue and resolve on it.
