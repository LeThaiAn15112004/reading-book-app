# Research: 022 — Audiobooks on the phone

All Technical Context unknowns are resolved below. Items marked **Device check** are decided, but their behaviour is
confirmed on the reference phones by the tasks named in [quickstart.md](./quickstart.md); a failing check changes the
implementation, not the decision.

## R1 — Who plays the audio

**Decision**: a new local Expo module `modules/audio-player` (Kotlin) built on AndroidX Media3: one `ExoPlayer` inside a
`MediaSessionService` (foreground service type `mediaPlayback`). The RN host talks to it through the module's JS API; the
WebView drives it through host requests (contract `host-audio-service.md`).

**Rationale**:
- Media3's `MediaSessionService` is Android's documented way to keep playing in the background: the service runs in the
  foreground with `foregroundServiceType="mediaPlayback"` and needs `FOREGROUND_SERVICE` +
  `FOREGROUND_SERVICE_MEDIA_PLAYBACK`; it produces the media notification from the session by itself, and custom
  notification buttons (our skip back / forward) are set with `setMediaButtonPreferences` for the notification
  controller (developer.android.com/media/media3/session/background-playback).
- We need native code anyway for things no ready module documents: a sleep timer that fires with JS paused (R4), a
  progress checkpoint written with JS paused (R3), skip lengths chosen by the reader, headset next / previous mapped to
  skip, and chapter titles in the notification.
- Same pattern as the existing autolinked `modules/local-server` (Kotlin + Swift + JVM unit tests).

**Alternatives considered**:
- **`<audio>` in the WebView** (Desktop's way): Android may suspend the WebView with the screen off, the host reloads the
  WebView when its renderer dies (host-services lifecycle), and there is no media session / lock-screen integration.
  Rejected — it cannot meet FR-012 – FR-016.
- **`expo-audio` (SDK 58)**: plays in the background with its plugin (`enableBackgroundPlayback`, a media playback
  foreground service; "otherwise, the audio will stop after approximately 3 minutes of background playback") and has
  `setActiveForLockScreen(active, metadata, options)`; but its documentation does not describe receiving the control
  presses, setting the seek length, resuming after a transient focus loss, or anything that runs while JS is paused.
  Android `playbackRate` is limited to 0.1–2.0 (enough for our `PLAYBACK_RATES`). Rejected as the engine for the
  undocumented gaps; reconsider if a later SDK documents them.
- **`react-native-track-player`**: outside Expo's pinned set (decision `expo-native-modules.md`), New Architecture
  status to be proven, and still no native sleep timer / checkpoint of ours. Rejected.

## R2 — Reading title, author, cover, duration and chapters on the phone

**Decision**: read them in the WebView with **`music-metadata`** (the parser Desktop uses) over a **random-access
tokenizer backed by ranged reads of the local server** (`GET /books/{id}` with `Range`, already `206` / `416`). Only the
bytes the parser asks for are fetched — ID3 headers at the start of an MP3, the `moov` box of an M4B wherever it is —
never the whole file (same principle as spec 016's ranged EPUB reading, `bridge/ranged-book.ts`). The tokenizer is
`@tokenizer/range`-style (MIT, by the `music-metadata` author); if it does not bundle cleanly for the WebView, a ~100-line
random-access `ITokenizer` on top of `ranged-book.ts` is written instead (same contract). The **duration** used for the
Library comes from the native probe (R8), which also proves the file plays; `music-metadata` runs with
`duration: false` like Desktop.

**T005 outcome** (2026-12-04): `@tokenizer/range` is NOT added. `bridge/audio-details.ts` subclasses `strtok3`'s
`AbstractTokenizer` (the tokenizer library `music-metadata` is built on, installed with it) over `readRange` with a
256 KB read-ahead window — about 60 lines. `npm run build:web` bundles `music-metadata`'s browser entry (`lib/core.js`,
parsers in lazy chunks) with no Node built-in (`fs`, `stream`, `path`, `buffer`). Measured in `tests/bridge-audio.test.ts`:
a 12.5 MB MP3 is read < 1.3 MB (its ID3 tag and the first frames), an M4B with its `moov` after 16 MB of `mdat` < 1 MB.
Main's externals are unchanged.

**Which side decides the format** (analysis 2026-12-03): acceptance is decided ONLY on the parser's `{ container, codec }`
through the core table, exactly as Desktop decides it. The native probe does not report a container or codec to be
compared (ExoPlayer names formats by MIME type, `music-metadata` by its own container names, and no mapping between the
two is needed): it only proves that the file plays and gives the duration.

The acceptance table (container AND codec per format) and the chapter mapping (ID3 `CHAP`/`CTOC` seconds; MP4 `chpl`
in `timeScale` units, end left to `normalizeChapters`) move from Desktop's `audio.adapter.ts` / `audio-chapters.ts` into
pure core modules (`audio/audio-probe.ts`, `audio/audio-chapters-map.ts`) used by both hosts, so both apps accept the
same files and see the same chapters.

**Alternatives considered**: Android `MediaMetadataRetriever` natively (title / artist / duration / embedded picture,
but no chapters and different tag handling than Desktop); streaming the whole file through the parser (reads up to 2 GB
for an M4B whose `moov` is at the end); parsing in the RN host (OD-1: the host imports none of the core, and the parser
needs the bytes there too).

## R3 — Saving the position when the WebView does not run

**Decision**: two writers, one rule set.
1. In the foreground the shared store saves as today (every 5 s while playing, at once on pause / seek / end / rate /
   scope / leaving), through `overlay.saveAudioProgress` → core `audioProgressPatch` → core `updateAudioProgress`.
2. The native player keeps a **checkpoint**: `{documents}/audio-checkpoint.json` (one entry per book touched since the
   last reconciliation: position, duration, rate, `updatedAt`), written atomically (temp + rename) every 5 s while
   playing if the position moved by ≥ 1 s, and at once on pause, seek, rate change, end, sleep, session end,
   `onTaskRemoved` and service destroy.
3. The WebView **reconciles** (`bridge/audio-checkpoint.ts`): at boot (before the Library's first list), on every
   `lifecycle` foreground event and before the player loads a book, it takes the checkpoints, saves each one that is
   newer than the stored `audioProgress.updatedAt` through the same overlay store (core rules), then acknowledges them.

**Rationale**: FR-011 and SC-003 need ≤ 5 s lost even when the app is killed with the screen off and the WebView never
runs again first. The checkpoint is written by the process that is certainly alive (the playing service); the core
rules stay in one place (the WebView), so OD-1 holds and Kotlin carries no copy of the JSON-patch rules.

**Alternatives considered**: Kotlin writing SQLite directly (a second connection to the expo-sqlite file and a Kotlin
copy of the rules); the RN host writing SQLite (needs core, breaks OD-1; and RN JS timers in the background are not a
guarantee either).

## R4 — Sleep timer with the screen off

**Decision**: the timer runs in the native service: `setSleep({ kind: 'at', atEpochMs })` (minutes) or
`{ kind: 'position', seconds }` (end of chapter: the store sends the chapter's end) or `{ kind: 'off' }`. When it fires,
the service pauses, writes the checkpoint and emits `sleepFired`; the store then clears its sleep state. The store keeps
`sleepEndsAt` for the countdown it shows. Desktop keeps its `setTimeout` path (the element has no `setSleep`).

**Alternatives**: the store's `setTimeout` (throttled / frozen in a hidden WebView); Android `AlarmManager` (needs an
exact-alarm permission for minute precision; the service is running anyway while playing).

## R5 — System controls and headset buttons

**Decision**: Media3 session on the service player.
- Notification / lock screen: metadata title = book title, artist = author, subtitle / album = current chapter title,
  artwork = the book's cover file (read natively from `covers/{id}.png`); buttons: skip back, play / pause, skip
  forward (custom command buttons via `setMediaButtonPreferences`, icons with the seconds), seek bar where the system
  shows one. The service computes the current chapter from the chapter list the WebView sent (no JS needed).
- Media buttons (wired / Bluetooth): play / pause toggles; next / previous are mapped to skip forward / back (a
  forwarding player turns `seekToNext*` / `seekToPrevious*` into `seekForward` / `seekBack` with the reader's lengths).
- Swiping the paused notification away ends the session (FR-018) and emits `sessionEnded`.
- Foreground / background is known natively through `ProcessLifecycleOwner` (`androidx.lifecycle:lifecycle-process`):
  `time` events are sent only while the app is in the foreground.
- Button labels of the notification come from the WebView (`setSessionInfo.labels`), so they follow the app language
  (FR-021); `audio.state` reports `notificationsEnabled` for the R7 hint.

**Device check**: the button layout on the reference phones' Android versions (T-device-controls).

## R6 — Interruptions

**Decision**: `ExoPlayer.Builder.setAudioAttributes(AudioAttributes(USAGE_MEDIA, CONTENT_TYPE_SPEECH), handleAudioFocus
= true)` and `setHandleAudioBecomingNoisy(true)`. ExoPlayer then pauses on a permanent focus loss (another app),
pauses on a transient loss (a call) and resumes when focus comes back, and pauses when headphones are unplugged or a
Bluetooth audio device disconnects — with speech content it pauses instead of ducking. **Device check**: a call and a
Bluetooth disconnect on both reference phones (SC-005).

## R7 — Notification permission

**Decision**: never ask for `POST_NOTIFICATIONS` for this feature. Android 13+: "Notifications related to media sessions
are exempt from this behavior change." (developer.android.com/about/versions/13/changes/notification-permission). If a
reference phone still hides the controls with the permission off, the player shows a one-line hint (spec edge case).

## R8 — Which formats the phone offers

**Decision**: core `audio-formats.ts` gets a **phone** playback status per format (`verified` / `pending`), separate
from Desktop's Chromium status. The phone picker and import accept an audio format only when it is `verified` there
(FR-003); all start `pending` and are flipped by the device verification task once a real encoder-made file of that
format plays, pauses, resumes and seeks through the native player on both reference phones. Every import also runs a
native **probe** (`audio.probe { bookId }`: prepare the file in a throw-away ExoPlayer, read the duration and the track
format, release) after the copy and before the row is written; a failure removes the copy and refuses the import with
its reason, so no unplayable book is ever added (SC-006). AIFF stays refused by the shared acceptance table.

Probe detail (analysis 2026-12-03): "prepared" is not enough for the spec's "fails to start playing" edge case, so the
throw-away player is prepared, then played at volume 0 WITHOUT audio focus until its position has advanced by ≥ 0.2 s
(or 3 s pass → `NOT_PLAYABLE`), then released. It returns `{ ok: true, durationSeconds }` only.

Development builds (analysis 2026-12-03): a release build accepts only `verified` formats. A development build
(`import.meta.env.DEV` in the WebView) also accepts `pending` ones, because the device verification of D2 has to import
real files to verify them; FR-003 states this exception. Nothing else differs between the two builds.

## R9 — How the shared store reaches the native player

**Decision**: a platform adapter `@app/platforms/audioElement` with `createAudioElement()` and `audioSource(bookId,
trackId?)`. Desktop: `new Audio()` and the `rb-audio://` URL (exactly today's code). Phone: `NativeAudioElement`, an
`EventTarget` implementing the `HTMLMediaElement` subset the store uses (contract `native-audio-element.md`): it opens a
native session when `src` is set, mirrors native state, dispatches the same events in the same order (`loadedmetadata`,
`durationchange`, `timeupdate`, `seeking` / `seeked`, `waiting` / `canplay`, `playing`, `pause`, `ratechange`, `ended`,
`error`), drops events of an older session id (as the store drops events of a retired element), and resyncs from
`audio.state` on every foreground. Optional extensions (`setSleep`, `setSessionInfo`) are feature-detected by the store
and by `phoneMediaSession.ts`; Desktop's element simply has none.

**Alternatives**: rewriting the store around a new `PlaybackEngine` interface (large diff in the most delicate Desktop
file, re-verification of every multi-track rule); a second phone-only store (forbidden by phone-ui.md: no copy of logic).

## R10 — Phone player screen

**Decision**: `screens/AudioBook/phone/MobileAudioBookScreen.tsx`, lazy-loaded by `ReaderRoute` on the Mobile host for
audio formats (the format lookup now runs before the host branch). It composes the shared pieces (timeline, controls,
Notes card / menu) in a single-column phone layout: cover, title / author, chapter name, timeline with Note marks,
large controls (skip back, play / pause, skip forward), a row for speed, sleep, chapters, Notes. Chapters, Notes, speed
and sleep open as bottom sheets registered with `useBackClose`. It never disposes the session on unmount (the phone
keeps listening, FR-017); `endAudioSession()` ends it. Waiting / errors use `ReaderOpeningScreen` (spec 017).

## R11 — The WebView reloads while playing

**Decision**: the native session survives a WebView reload (renderer death, host reload). At boot the bridge asks
`audio.state`; if a session exists, the Now playing bar shows it, and opening that book makes the store **attach** to
the running session (`NativeAudioElement` with `src` of the same book adopts it instead of reopening — no restart, no
gap). Opening another book replaces it (FR-018).

## R12 — Large files

**Decision**: nothing new in the byte path: the picker's native copy and digest (spec 016) already never pass bytes
through JS; the probe and the player open `books/{id}/file` natively by id; details read only the ranges the parser asks
for. Free space is checked before copying (existing `NO_SPACE`). SC-001 is measured on the mid-range phone.

## R13 — Duration and marker in the phone Library

**Decision**: the probe's duration is stored as an optional `durationSeconds` in the book's `metadata_json` (parsed and
written by core `books-json`; Desktop ignores it and never writes it). Phone grid / list items of an audio book show an
audiobook marker (icon + text label, not colour only) and the duration (`formatPlaybackTime`); listening progress comes
from `audioProgress` as for "Continue reading". Desktop's Library is unchanged.

**Listening summary and "Read again"** (analysis 2026-12-03): the Library's `lastReadAt` / progress come from
`reading_state_json.updatedAt` + `lastReadLocation` (core `sessionSummaryFromState`), which an audio progress save does
not write, so an audiobook would never reach the `recent` chip or Continue Reading. A new pure core function
`audioSessionSummaryFromState(state)` derives `{ lastReadAt: audioProgress.updatedAt, progressPercent: percent,
label }` for audio rows, and the phone's DTO mapping (`bridge/dto.ts`) uses it for audio formats only. Likewise core
`restartReading` resets the text position only; the phone's `library.restartBook` of an audio row also patches
`audioProgress` to position 0 (core `audioProgressPatch`) in the same transaction. Desktop's statements and DTO mapping
are not touched (FR-001).

## R14 — Feature gates

**Decision**: `audiobooks` becomes available on the phone. Two new `AppFeature`s keep what stays Desktop-only out of the
phone UI: `audiobookZipImport` (Import menu entry, `.zip` in "Add file") and `audiobookTranscription` (Transcribe entry,
Transcript tab). `miniPlayer` (floating window, tray, Desktop bar, `navigator.mediaSession` bridge, shortcuts) stays
Desktop-only. The phone keeps every other audio API answering as today where it does not apply (`getTracks` → `[]`,
`removeAudiobook` / `zipImport` / `transcription` / `miniPlayer` → `NOT_AVAILABLE_ON_PLATFORM`).
