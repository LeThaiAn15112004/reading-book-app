# Research: 027 — Audiobooks on iPhone

Facts found in the code on 2026-12-11 (they shape every decision below):

- `modules/audio-player/ios/AudioPlayerModule.swift` is a 30-line stub: every function throws
  `NOT_AVAILABLE_ON_PLATFORM`, and it has no `probeFile`. `ReadAloudModule.swift` in the same pod is real (spec 020-6:
  `AVSpeechSynthesizer`, `AVAudioSession`, `MPNowPlayingInfoCenter`) — the precedent for session / lock-screen code.
- `modules/zip-extract/expo-module.config.json` lists `"platforms": ["android"]`; there is no `ios/` folder.
- The iOS app already declares `UIBackgroundModes: audio` (`app.json`, `ios/ReadmateReader/Info.plist`); deployment
  target iOS 18.2; the pod is `static_framework`, Swift 5.9.
- The host services are platform-neutral TypeScript: `host/audio-service.ts` and `host/zip-service.ts` validate every
  argument and call the native modules through `audio-player-port.ts` / `zip-ports.ts`; `zip.available` is
  `extract !== null && probe !== null`. File copy, hashing and free space go through `expo-file-system` and already work
  on iOS (text books import there).
- `host.native.ts` `isFeatureAvailable` is a static set with no platform input; the WebView learns the platform only
  from the host handshake (`boot.platform`, used today for purchases).
- `PHONE_AUDIO_PLAYBACK_STATUS` (core `audio/audio-formats.ts`) is ONE table for "the phone" (all `pending`); the
  phone import refuses a non-`verified` format in release builds (`bridge/import-audio.ts`).
- Today on iPhone: picking an audio file copies it, `audio.probe` throws `NOT_AVAILABLE_ON_PLATFORM` and the import is
  refused as not playable; the Audiobook ZIP entry exists when the local feature switch is on, and `zip.*` refuses.

## R1 — Playback engine on iPhone

**Decision**: implement the existing `ReadmateAudioPlayer` JS face (contract `host-audio-service.md` + spec 026
`multi-track-playback.md`) in Swift with ONE `AVPlayer` owned by a singleton `AudioPlayerController`, mirroring the
Android controller's state machine (none → opening → ready ⇄ playing → ended / error), session id, attach rule and
events. Another chapter of the same book is loaded with `replaceCurrentItem(with:)` on the SAME player and the same
Now Playing / remote-command setup (the Android "swap on the same session" fix that brought the chapter gap to 0.26 s).

**Rationale**: the JS side (host service, bridge `NativeAudioElement`, shared store) is already written against this
face; matching it means zero TypeScript change for playback. `AVPlayer` plays local files with pitch-preserving rate
(`audioTimePitchAlgorithm = .timeDomain`), works in the background with the `audio` mode, and is what Read Aloud's
neighbours (Now Playing) expect.

**Alternatives**: `AVQueuePlayer` with the next chapter pre-queued (gapless) — rejected for now: the WebView decides the
next chapter (`trackCommand`, Notes jumps, end-of-track rules), so a native queue would duplicate that rule; revisit
only if the gap misses SC-005. `AVAudioEngine` / `AVAudioPlayerNode` — more control, but must re-implement seeking in
VBR MP3, rate with pitch, and long files; no gain. Playing in the WebView `<audio>` — rejected by spec 022 (suspended in
the background).

## R2 — Audio session, interruptions and route changes

**Decision**: category `.playback`, mode `.spokenAudio`, no `mixWithOthers` (the book is the main audio); activate on
`play`, deactivate with `.notifyOthersOnDeactivation` on close. `interruptionNotification`: `.began` → pause and remember
"was playing"; `.ended` with `.shouldResume` and "was playing" → play. `routeChangeNotification` with
`.oldDeviceUnavailable` → pause (never continue on the loudspeaker). Read Aloud and the audiobook share one session: the
existing Android rule "Read Aloud suspends the audiobook session" (`suspendSessionForReadAloud` /
`restoreSessionAfterReadAloud`) is ported as two calls the iOS Read Aloud controller makes.

**Rationale**: these are the system's own signals for FR-009; `.spokenAudio` lets iOS pause rather than duck for
navigation prompts. **Alternatives**: `.playAndRecord` — no microphone needed; `mixWithOthers` — would let music play
over the book.

## R3 — Lock screen, Control Center, headphones

**Decision**: `MPNowPlayingInfoCenter` (title, artist = author, album / chapter title, artwork from the book's cover
file, elapsed, duration, rate — refreshed on every state change and seek, not on a timer) and `MPRemoteCommandCenter`:
`play`, `pause`, `togglePlayPause`, `skipBackward` / `skipForward` with `preferredIntervals` = the session's skip
lengths, `changePlaybackPosition` (seek). `nextTrack` / `previousTrack`: single-file → skip forward / back (Android
headset rule); multi-chapter → emit `trackCommand { next | previous }` when `trackNav` allows, as Android does.
The iOS lock screen shows skip buttons (they win over next / previous when both are enabled); headphones and AirPods
still deliver next / previous.

**Rationale**: the system's only public API for these surfaces. `labels` from `setSessionInfo` are accepted and ignored
on iOS (the system draws its own localised buttons) — no contract change.

## R4 — Background, sleep timer, termination, checkpoints

**Decision**: the sleep timer runs natively in the controller (`DispatchSourceTimer` on the main queue; "end of
chapter" = a boundary time observer at the chapter end, `addBoundaryTimeObserver`). Checkpoints use the Android format
and file (`{Documents}/audio-checkpoint.json`, one entry per book, `trackFile` for multi-chapter), written with
`Data.write(options: .atomic)` every 5 s while playing (if moved ≥ 1 s, periodic time observer) and at once on pause,
seek, rate, end, sleep, close, `UIApplication.didEnterBackgroundNotification` and `willTerminateNotification`. `time`
events only when `applicationState == .active`.

**Rationale**: a playing app is not suspended, so in-process timers fire; a paused app in the background can be
suspended and then killed without notice, so the checkpoint must already be on disk when it goes to the background
(FR-010). The WebView already replays checkpoints (`takeCheckpoints` / `ackCheckpoint`).

**Alternatives**: `beginBackgroundTask` to finish work — only used for the checkpoint write itself, not to keep playing.

## R5 — Playability probe without playing sound

**Decision**: `probe(bookId)` / `probeFile(rel)` open the file as an `AVURLAsset`, require an audio track whose
`isPlayable` is true, then decode the first ≥ 0.2 s with `AVAssetReader` (linear PCM output) within 3 s; duration from
the asset (`load(.duration)`; 0 = unknown). No `AVAudioSession` activation, no sound, no effect on other apps' audio.

**Rationale**: same meaning as Android's throw-away player (the file really decodes on THIS phone), but without
interrupting what the user is listening to and deterministic on the Simulator. **Alternatives**: a muted `AVPlayer`
— needs an active session (would stop the user's music during an import); `AVAudioFile` — needs a PCM-convertible
container and fails on some M4B.

## R6 — Formats on iPhone

**Decision**: the phone format status becomes per platform (`PHONE_AUDIO_PLAYBACK_STATUS.android` = today's table
unchanged, `.ios` = new table, all `pending` until checked; OGG and Opus-in-OGG `unsupported` on iOS unless the R5 probe
and a playback run prove otherwise). Acceptance stays content-based (`decideAudioFormat`); the iOS release build
refuses non-`verified` formats with the existing "not verified" message, and the probe refuses what does not decode.

**Rationale**: AVFoundation decodes MP3, AAC (M4A / M4B / ADTS), WAV and FLAC; Ogg containers are not a documented
AVFoundation format. A shared table would wrongly mark Android-verified formats as playable on iPhone (or the reverse).
**Alternatives**: transcoding OGG on import — out of scope (no FFmpeg on the phone).

## R7 — ZIP extraction in Swift

**Decision**: a new iOS side of `ReadmateZipExtract` with the same `extractEntry` / `cancel` face: read the local header
from the archive with `FileHandle` (bounded reads), stored (method 0) entries copied in 256 KiB buffers, deflated
(method 8) entries inflated with Apple's `Compression` framework (`compression_stream`, `COMPRESSION_ZLIB` = raw
DEFLATE) in buffers; CRC-32 with an in-module table (zlib polynomial), SHA-256 with `CryptoKit.SHA256` incrementally;
`limit` prefix mode, `INTEGRITY` / `NO_SPACE` (`ENOSPC` / `NSFileWriteOutOfSpaceError`) / `CANCELLED` / `PATH_DENIED`
/ `READ_FAILED` codes; paths resolved under `{Documents}` and restricted to `zip-import/`, `books/`, `staging/` after
`standardizingPath` + `resolvingSymlinksInPath`. Runs on a background queue; cancel flag checked between buffers.
`expo-module.config.json` gains `"apple"`, with a small podspec.

**Rationale**: no third-party dependency; memory bounded by the buffer size whatever the track size (SC-003 of 026);
identical results to the Kotlin extractor so `zip-service.ts` needs no change. **Alternatives**: `ZIPFoundation` —
a dependency that also parses the central directory, which the core already does (one rule set, FR-014);
`libz` via a bridging module map — works but `Compression` is a system framework already usable from Swift.

## R8 — Availability gate on iPhone (FR-002, FR-021)

**Decision**: one core switch `features.iosAudiobooksEnabled` (committed `false`, release gate test like
`audiobook-zip-gate.test.ts`). The bridge computes `audiobooksOnThisPhone = platform === 'android' ||
features.iosAudiobooksEnabled || DEV` at the handshake and sets it on the `host` adapter
(`setPhonePlatformFeatures`, the pattern of `setPurchasesHost`); `isFeatureAvailable('audiobooks')` and a new
`isFeatureAvailable('audiobookZipImport')` read it. Where it is off: the import refuses audio files before copying with
"Audiobooks are not available on iPhone yet" (new catalogue text, en + vi), the Audiobook ZIP entry is not shown and a
picked `.zip` gets the same message, and the `audio` / `zipImport` bridge groups answer `NOT_AVAILABLE_ON_PLATFORM`.
Android: unchanged (always on, ZIP still behind `audiobookZipImportEnabled`).

**Rationale**: no audiobook screen can be reached and fail (SC-010); development builds can test on the Simulator;
a release can only turn it on by a visible commit that the gate test documents.

## R9 — Verification without a physical iPhone

**Decision**: checks run on the iOS Simulator (iPhone 16 on the iOS 18.6 runtime — closest to the 18.2 deployment target — and on iOS 26.2) through `npm run ios`, driven with the
simulator tools; results in `device-results.md` with one of "verified on Simulator" / "not verified on hardware" per
criterion (FR-021). The Simulator covers import, probe, formats, player, chapters, auto-advance (app in background:
`xcrun simctl` home), progress and checkpoints (terminate with `simctl terminate`), Notes, ZIP preview / import /
refusals / cancel / sweep, and Now Playing info (readable from the Simulator's Control Center). Not covered: lock
screen behaviour on a device, headphones / Bluetooth, calls, silent switch, memory limits of a real device, restart.

## R10 — Tests

**Decision**: TypeScript: core tests for the per-platform format table and the iOS switch gate; `mobile:test` for the
bridge gate (iOS off → audio import refused before copy, `zipImport` unavailable; iOS on → unchanged paths) and a
contract-parity test that the Swift module's exported function names equal the Android ones (read from both source
files). Swift: an XCTest target is not set up in the project; the pure parts (CRC-32, header parsing, path check,
checkpoint merge) are written as small functions and checked by a standalone `swift` script under
`modules/*/ios/tests/` run by `npm run ios:native-checks` on the Mac (not in CI, which is Ubuntu).
