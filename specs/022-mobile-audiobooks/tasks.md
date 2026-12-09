---

description: "Task list for 022 — Audiobooks on the phone"
---

# Tasks: 022 — Audiobooks on the phone

**Input**: Design documents from `specs/022-mobile-audiobooks/` (spec.md, plan.md, research.md R1–R14, data-model.md,
contracts/host-audio-service.md, quickstart.md)

**Prerequisites**: plan.md, spec.md (US1–US4), research.md, data-model.md, contracts/

**Tests**: requested by the plan ("Testing": core vitest, Mobile vitest, Kotlin JVM unit tests, Desktop spikes unchanged,
device checks D1–D10). Test tasks are written before the code they cover in each phase.

**Organization**: by user story. US1 and US2 are both P1; US2's native work builds on the Foundational phase, not on
US1's screens, so it can be developed in parallel — but US2 is verified on a device THROUGH US1's player screen (its
sleep sheet, media-session push and permission hint plug into it), so the first release candidate is US1 + US2 together.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1 … US4 (spec.md); Setup, Foundational and Polish tasks carry none
- Paths are from the repository root. Abbreviations used below: `NATIVE` = `source/app/platforms/native`,
  `MODULE` = `source/app/platforms/native/modules/audio-player`, `KT` =
  `MODULE/android/src/main/java/expo/modules/readmate/audioplayer`, `KT_TEST` =
  `MODULE/android/src/test/java/expo/modules/readmate/audioplayer`, `CORE` = `source/core/src`,
  `CORE_TESTS` = `source/core/tests`, `I18N` = `source/core/src/i18n/catalogue/{en,vi}`

## Rules that hold for every task

- Desktop behaviour MUST NOT change (FR-001, SC-007): after any task touching a shared file, `npm run spike:audio:store`
  and `npm run spike:audio:main` stay green. A Main-process file change is recorded in
  `source/scripts/desktop-main-changes.json`.
- No path and no audio bytes cross `postMessage`; every `bookId` is validated as a UUID (contract host-audio-service).
- The RN host imports none of the core (OD-1); core stays pure (R1–R3: no `music-metadata`, DOM or React in `CORE`).
- The UI imports `@app/platforms/audioElement` without suffix (R12); both adapter files export the same names.
- Every new interface text goes through the i18n catalogue (`useT()` / `getT()`), English and Vietnamese, glossary of
  spec 012 (no "bạn"); user data (titles, authors, chapter names, Note texts) is passed as params, never translated.
- No ad in anything this spec adds; every touch target ≥ 48 dp (FR-009, FR-017).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: the two missing design contracts, the empty native module and the WebView-side parser dependency.

- [X] T001 [P] Write `specs/022-mobile-audiobooks/contracts/native-audio-element.md`: the exact `HTMLMediaElement` subset
  `source/app/screens/AudioBook/logic/audioPlayerStore.ts` uses today (list every property / method / event the store
  reads, found by reading the store: `src`, `currentTime`, `duration`, `paused`, `ended`, `playbackRate`,
  `preservesPitch`, `volume`, `muted`, `readyState`, `error`, `play()`, `pause()`, `load()`, `removeAttribute('src')`,
  `addEventListener` / `removeEventListener`, events `loadedmetadata`, `durationchange`, `timeupdate`, `seeking`,
  `seeked`, `waiting`, `canplay`, `playing`, `pause`, `ratechange`, `ended`, `error` — correct the list to what the store
  really uses), the event ORDER the store relies on, the session-id drop rule, the foreground resync rule, and the
  optional phone extensions `setSleep(option)`, `setSessionInfo(info)` and `onSleepFired` / `onSessionEnded` hooks that
  the store and `phoneMediaSession.ts` feature-detect (Desktop's element has none).
- [X] T002 [P] Write `specs/022-mobile-audiobooks/contracts/phone-audiobook-ui.md`: phone player layout (cover, title /
  author, chapter name, timeline with Note marks, skip back / play-pause / skip forward, row: speed, sleep, chapters,
  Notes, listening options), the bottom sheets and their `useBackClose` layers (Back closes the innermost first), the
  "Now playing" bar (FR-017: where it shows, where it never shows, height reserved, separation from `AdSlot`), the
  feature gates (`audiobooks` on; `audiobookZipImport`, `audiobookTranscription`, `miniPlayer` off), and the reason for
  each phone-only store (only UI state: open sheet, bar visibility) as `specs/008-shared-core-architecture/contracts/phone-ui.md` requires.
- [X] T003 Scaffold the local Expo module next to `NATIVE/modules/local-server` (same layout):
  `MODULE/expo-module.config.json` (android `expo.modules.readmate.audioplayer.AudioPlayerModule`, ios `AudioPlayerModule`),
  `MODULE/index.ts` (typed `requireNativeModule('ReadmateAudioPlayer')` wrapper, no logic),
  `MODULE/android/build.gradle` (copy `local-server`'s, add `androidx.media3:media3-exoplayer`,
  `androidx.media3:media3-session` at one pinned version, `androidx.lifecycle:lifecycle-process` for foreground
  detection (research R5), `junit` for tests), `MODULE/ios/AudioPlayerModule.swift`
  (every function rejects with `NOT_AVAILABLE_ON_PLATFORM`) and `MODULE/AudioPlayer.podspec`. Confirm it autolinks through
  `expo.autolinking.nativeModulesDir` with `npm run android` (empty module builds).
- [X] T004 Declare the playback service in `MODULE/android/src/main/AndroidManifest.xml` (merged into the app manifest):
  permissions `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK`; `<service
  android:name=".AudioPlayerService" android:exported="true" android:foregroundServiceType="mediaPlayback">` with the
  `androidx.media3.session.MediaSessionService` intent filter. Do NOT request `POST_NOTIFICATIONS` (research R7). Verify
  the merged manifest of `npm run android` contains them; only if manifest merging cannot express it, add a config plugin
  `NATIVE/plugins/with-audio-player-service.js` and list it in `app.json` `plugins`.
- [X] T005 [P] Make `music-metadata` (already a root dependency) bundle for the WebView: add the random-access ranged
  tokenizer (`@tokenizer/range`, MIT) to `package.json` if it bundles under `vite.native.config.ts`; build with
  `npm run build:web` and check the bundle contains no Node built-in (`fs`, `stream`) — if it does not bundle cleanly, note
  in research R2 that T028 writes its own tokenizer instead and drop the dependency. Run
  `node source/scripts/desktop-package-deps.mjs --write` only if Main's externals changed (they should not).
  _Done (outcome in research R2): `@tokenizer/range` not added; `bridge/audio-details.ts` subclasses `strtok3`'s
  `AbstractTokenizer`; the WebView bundle has no Node built-in; Main's externals unchanged._
- [ ] T006 [P] Choose the two reference phones (spec Assumptions: one recent mid-range, one older lower-end Android
  phone the app supports) and fill the "Reference phones" table of `specs/022-mobile-audiobooks/quickstart.md` (model,
  Android version, date). Every device task below measures on these two phones and names them in its results.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the shared rules in core, the feature gates, the `audioElement` seam in the shared store, and a native
player that can open / play / pause / seek a book by id. Every story needs these.

**⚠️ CRITICAL**: no user-story work starts before this phase is complete.

### Core rules (moved from Desktop, behaviour-identical)

- [X] T007 [P] Write `CORE_TESTS/audio/audio-probe.test.ts` first: for every format of `AUDIO_FORMATS`, the accepted
  `{ container, codec }` pairs Desktop's `source/app/platforms/electron/adapters/audio.adapter.ts` accepts today, plus
  refusals (AIFF with its own reason code, extension / container mismatch, unknown codec). Copy the cases from what the
  adapter accepts now so the move is proven identical.
- [X] T008 [P] Write `CORE_TESTS/audio/audio-chapters-map.test.ts` first: ID3 `CHAP` / `CTOC` in seconds, MP4 `chpl` in
  `timeScale` units with the end left open (for `normalizeChapters`), empty / missing tags → `[]`; inputs are plain
  objects shaped like `music-metadata`'s output (no import of the package in core).
- [X] T009 [P] Create `CORE/audio/audio-probe.ts`: move the container + codec acceptance table and its decision function
  out of `audio.adapter.ts` (pure; input `{ extension, container, codec }`, output accepted format or a refusal code);
  export from `CORE/audio/index.ts`. Makes T007 pass.
- [X] T010 [P] Create `CORE/audio/audio-chapters-map.ts`: move the parser-chapters → raw `AudioChapterDto[]` mapping out of
  `source/app/platforms/electron/audio/audio-chapters.ts` (pure, plain-object input); export from `CORE/audio/index.ts`.
  Makes T008 pass.
- [X] T011 Point Desktop at the moved rules: `source/app/platforms/electron/adapters/audio.adapter.ts` and
  `source/app/platforms/electron/audio/audio-chapters.ts` import from `@core` and keep only the `music-metadata` calls;
  record both Main files in `source/scripts/desktop-main-changes.json` ("moved to core, behaviour-identical, spec 022");
  run `npm run spike:audio:main`, `npm run spike:audio:store`, `npm run check:desktop-baseline` — all green, unchanged
  output. (depends on T009, T010)
- [X] T012 [P] Add the phone status table to `CORE/audio/audio-formats.ts`: `PHONE_AUDIO_PLAYBACK_STATUS:
  Record<audioFormat, 'verified' | 'pending'>` with EVERY format `pending` (data-model "Phone playback status"; AIFF is
  not in it — refused by the probe table), `phoneAudioPlaybackStatus(format)` and `phoneImportableAudioFormats({
  allowPending })` (= formats whose phone status is `verified`; `allowPending: true` also returns `pending` ones — used
  only by development builds, see T026). Tests in `CORE_TESTS/audio/audio-formats.test.ts` (extend): all start pending,
  release list empty, dev list = every phone format, AIFF never.
- [X] T013 [P] Add the optional `durationSeconds` key to `CORE/persistence/books-json.ts` (`BookMetadataJson`, parse +
  serialize): kept only when "> 0 and finite, else absent" (data-model); Desktop never writes it and ignores it. Tests in
  `CORE_TESTS/persistence/books-json.test.ts` (create or extend): valid kept, `0` / negative / `NaN` / `Infinity` /
  string dropped, round trip, a Desktop row without it unchanged.
- [X] T014 [P] Add audio contract fixtures to `CORE_TESTS/contracts/fixtures.ts` (there are none today): listening
  progress (save → get, merge-patch keeps omitted keys, `percent` mirrored, a `trackId` refused on a single-file book, a
  non-audio book refused) and single-file Notes (save → read, order, at most 500 = `MAX_AUDIO_BOOKMARKS`, a `trackId`
  refused, a failed read is an error and never an empty list), with expected results taken from Desktop's current
  behaviour; run them against Desktop's stores through `CORE_TESTS/contracts/contract-runner.ts` so they are proven
  BEFORE the phone stores are written to them (T026, T060).

### Feature gates

- [X] T015 Split the gates in `source/app/platforms/host-types.ts`: add `'audiobookZipImport'` and
  `'audiobookTranscription'` to `AppFeature`; in `source/app/platforms/host.electron.ts` both are available (Desktop
  unchanged); in `source/app/platforms/host.native.ts` add both to `MOBILE_UNAVAILABLE` (keep `'audiobooks'` unavailable
  for now — T044 flips it once the phone player exists; `'miniPlayer'` stays unavailable).
- [X] T016 [P] Gate the Desktop-only audio entries on the new features (no Desktop change, both are available there):
  the "Audiobook ZIP" entry of `source/app/components/import/ImportMenu.tsx` and `.zip` in the "Add file" extensions on
  `isFeatureAvailable('audiobookZipImport')`; the Transcribe entry and Transcript tab in
  `source/app/screens/AudioBook/AudioBookScreen.tsx` / `components/AudioSidebar.tsx` on
  `isFeatureAvailable('audiobookTranscription')` (in addition to the existing `features.audiobookTranscriptionEnabled`).
  (depends on T015)

### The `audioElement` seam (research R9)

- [X] T017 Create the adapter pair: `source/app/platforms/audioElement-types.ts` (`AudioElementLike` = the subset of
  `contracts/native-audio-element.md` + optional `setSleep?`, `setSessionInfo?`), `source/app/platforms/audioElement.electron.ts`
  (`createAudioElement()` = `new Audio()`, `audioSource(bookId, trackId?)` = the exact `rb-audio://local/…` URL builder now
  at `audioPlayerStore.ts:209`) and `source/app/platforms/audioElement.native.ts` (same exports; `createAudioElement()`
  returns `new NativeAudioElement()` from T023, `audioSource(bookId)` returns `readmate-audio:{bookId}` — an opaque token
  the element parses, never a URL that loads bytes; a `trackId` throws, the phone has no multi-track books). Register the
  concern in `npm run check:platform-adapters`' list if it has one. (depends on T001)
- [X] T018 Switch `source/app/screens/AudioBook/logic/audioPlayerStore.ts` to the seam: `new Audio()` (line ~468) →
  `createAudioElement()`, the local URL builder → `audioSource()` from `@app/platforms/audioElement`; type the element as
  `AudioElementLike`. Nothing else changes in this task. Run `npm run spike:audio:store`, `npm run spike:audio:main`,
  `npm run typecheck`, `npm run check:build-split` (no `audioElement.native` in the Desktop bundle). (depends on T017)

### Native player core (open / play / pause / seek, no system integration yet)

- [X] T019 [P] Write `NATIVE/tests/host-audio-service.test.ts` first, on a fake `AudioPlayerPort`: argument validation
  (`bookId` must be a UUID → `INVALID_ARGUMENT`; numbers finite; `rate` within core `PLAYBACK_RATES` bounds; `volume` 0–1),
  `audio.open` / `play` / `pause` / `seek` / `setRate` / `setVolume` / `close` / `state` / `probe` (result `{ ok: true,
  durationSeconds }` only) forwarded, stale
  `sessionId` → `NO_SESSION`, port events re-emitted as host event `audio` `{ v: 1, event: 'audio', payload: { sessionId,
  type, … } }` (contract host-audio-service, "Requests" and "Host event `audio`").
- [X] T020 Implement the Kotlin player core in `KT/AudioPlayerService.kt` (a `MediaSessionService` owning ONE
  `ExoPlayer` and its `MediaSession`) and `KT/AudioPlayerModule.kt` (Expo module functions `probe`, `open`, `play`,
  `pause`, `seek`, `setRate`, `setVolume`, `close`, `state` + events `onAudioEvent`): `open` resolves
  `{documents}/books/{bookId}/file` itself (missing → `NOT_FOUND`), ends any other session first, returns a new UUID
  `sessionId` and the duration once prepared; same `bookId` as the running session → attach (returns its `sessionId`,
  nothing restarts); `seek` clamps to the duration; `setRate` keeps pitch (`PlaybackParameters(rate, 1f)`); `probe`
  prepares the file in a throw-away `ExoPlayer` (no audio focus), plays it at volume 0 until the position has advanced
  ≥ 0.2 s (3 s timeout), returns `{ ok: true, durationSeconds }` or `NOT_PLAYABLE`, and always releases it — it never
  reports or decides the format (research R2, R8); state machine of data-model "Listening session" (`none →
  opening → ready(paused) ⇄ playing → ended`, `error`). Emit `state` on every change, `time` ~4 / s while playing,
  `ended`, `error { code }`, `sessionEnded { reason }`. (depends on T003, T004)
- [X] T021 Implement `NATIVE/host/audio-service.ts`: the `audio.*` dispatcher of T019 over an `AudioPlayerPort`
  interface, with the real port wrapping `MODULE/index.ts`; register it in `NATIVE/host/rpc.ts` and
  `NATIVE/host/host-runtime.ts`; add `'audio'` to `HostEventName` and the `audio` payload types in
  `NATIVE/host/protocol.ts`. Makes T019 pass. (depends on T019, T020)
- [X] T022 [P] Write `NATIVE/tests/native-audio-element.test.ts` first, against `NATIVE/tests/fake-host.ts` (extend it
  with an `audio` service + event emitter): setting `src` opens a session; native `state` / `time` / `ended` / `error`
  become the DOM events in the order of `contracts/native-audio-element.md`; `play()` returns a promise that settles on
  the next `playing` / `error`; `currentTime =` → `seeking` then `seeked`; events of an older `sessionId` are dropped;
  a host `lifecycle` foreground event triggers an `audio.state` resync; `src` of the book already playing natively
  attaches without a restart (research R11); `removeAttribute('src')` + `load()` closes.
- [X] T023 Implement `NativeAudioElement` in `NATIVE/bridge/native-audio-element.ts` (an `EventTarget` implementing
  `AudioElementLike` over the host client of `NATIVE/bridge/host-client.ts`), imported by
  `source/app/platforms/audioElement.native.ts`. Makes T022 pass. (depends on T017, T021, T022)
- [X] T024 Prove the seam end-to-end with a fake host: `NATIVE/tests/audio-player-store-native.test.ts` loads the REAL
  `audioPlayerStore` with `audioElement.native` and the fake host: load → `ready` at the restored position, play, seek,
  rate, end of book, `endAudioSession()` closes the native session; a book longer than 24 h (e.g. 26 h 03 min) keeps
  correct times, timeline fraction and saved position (spec edge case). (depends on T018, T023)

**Checkpoint**: core rules shared by both hosts; Desktop spikes unchanged; the shared store plays a book by id through
the native player in tests (and on a device from a debug call). User stories can start.

---

## Phase 3: User Story 1 — Add an audiobook and listen to it (Priority: P1) 🎯 MVP

**Goal**: "+" → pick an audio file → it appears in the Library (cover, title, author, duration, audiobook marker) →
opens in the phone player → play / seek / skip / speed / chapters / Book–Chapter scope → reopening resumes.

**Independent Test**: spec US1 — on a reference phone import an MP3 with chapter marks and an M4B, see both in the
Library, play / seek / skip / change speed / open a chapter, close the app, reopen the book: it resumes at the last
heard position (minus rewind on resume). An AIFF and a renamed non-audio file are refused, nothing left in storage.

### Tests for User Story 1 ⚠️ (write first, they must fail)

- [X] T025 [P] [US1] Write `NATIVE/tests/import-audio.test.ts`: phone import of an audio file on the fake host — copy →
  digest → duplicate check (same content already in the Library → existing duplicate handling) → `audio.probe` →
  details / cover / chapters → row with `file_format` from the parser's container + codec accepted by core
  `audio-probe`, `metadata_json.durationSeconds`
  from the probe, title from tags else the file name without extension, authors from artists / artist, description
  `Album: {album}` when present, genres ≤ 8, cover PNG ≤ 4 MB via `files.writeCover` else none (generated cover);
  refusals AIFF, container / codec not accepted, `NOT_PLAYABLE`, `pending` format in a release build, `NO_SPACE`: each
  leaves no row, no copy and no cover; a cancel during copy, probe or details reading leaves nothing, and the final
  "Saving" step is not cancellable (FR-005, spec 016); a cover that is JPEG is stored as PNG, one over 4 MB after
  conversion or one that does not decode → no stored cover.
- [X] T026 [P] [US1] Write `NATIVE/tests/overlay-audio-progress.test.ts`: `overlay.saveAudioProgress` /
  `getAudioProgress` on the phone store through core `audioProgressPatch` + `updateAudioProgress` (restricted to audio
  rows), `percent` mirrored, a `trackId` refused, a non-audio book refused — the phone store passes the audio progress
  fixtures of T014 through the contract runner, like Desktop.
- [X] T027 [P] [US1] Write `NATIVE/tests/bridge-audio.test.ts`: `audio.getChapters` reads only the requested ranges
  (count bytes served by the fake local server: an MP3's ID3 header, an M4B's `moov` at the END of the file, never the
  whole file), maps through core `audio-chapters-map`, returns `[]` for a file without marks; `audio.getTracks` → `[]`;
  every audio API not on the phone (`removeAudiobook`, multi-track, `zipImport`, `transcription`, `miniPlayer`) still
  answers `NOT_AVAILABLE_ON_PLATFORM`.

### Implementation for User Story 1

- [X] T028 [P] [US1] Create `NATIVE/bridge/audio-details.ts`: a random-access `ITokenizer` over ranged reads of the
  local server (reuse `NATIVE/bridge/ranged-book.ts`; `@tokenizer/range` if T005 kept it) and
  `readAudioDetails(bookId)` → `{ container, codec, title?, artists?, album?, genres?, picture?, rawChapters }` with
  `music-metadata` `parseFromTokenizer(…, { duration: false })` — never the whole file.
- [X] T029 [P] [US1] Create `NATIVE/bridge/audio.ts`: the phone `audio` bridge group — `getChapters(bookId)` (T028 +
  core `audio-chapters-map`; the store still runs `normalizeChapters` against the real duration: all or nothing),
  `getTracks` → `[]`; leave Notes methods answering `NOT_AVAILABLE_ON_PLATFORM` until T061, and every other method as in
  T027. Replace `unavailableGroup('audio')` in `NATIVE/bridge/index.ts` / `NATIVE/create-api.ts` with it. Makes T027
  pass. (depends on T028)
- [X] T030 [US1] Accept audio extensions in the phone picker: `NATIVE/host/file-service.ts` `IMPORTABLE_EXTENSIONS`
  gains the audio extensions (the host does not import core: list them literally with a comment pointing to
  `CORE/audio/audio-formats.ts`) and the matching MIME types for `expo-document-picker`; the WebView asks only for
  `phoneImportableAudioFormats({ allowPending: import.meta.env.DEV })` + text formats (T012), so a release build offers no
  `pending` format and a development build offers them for the device verification of T078. AIFF / `.aif` never offered.
- [X] T031 [US1] Add the audio branch to `NATIVE/bridge/import.ts` (inside the spec 016 queue, steps shown with
  progress): after the native copy + digest + duplicate check → `audio.probe { bookId }` (proves it plays, gives the
  duration) → `readAudioDetails` → core `audio-probe` acceptance on the PARSER's `{ extension, container, codec }` only
  (research R2: the probe never decides the format) → cover (embedded picture drawn into a canvas and exported as PNG;
  ≤ 4 MB through `files.writeCover`, else none → generated cover) → persist the row with `durationSeconds`. Copy, probe
  and details reading are cancellable (the job's abort signal is checked between steps and a cancel removes the copy);
  the final "Saving" step is not (spec 016). ANY refusal removes the copy and cover (`files.removeBook`) and reports a code + params that the
  renderer translates (reasons: `aiff_not_supported`, `format_not_supported`, `not_playable`, `format_not_verified`).
  Makes T025 pass. (depends on T021, T028, T030, T013)
- [X] T032 [P] [US1] Accept audio rows in `NATIVE/stores/library-store.ts` (list / get / insert keep audio
  `file_format`, `durationSeconds` read through core `books-json`) and make `NATIVE/bridge/library.ts`
  `openBookContent` for an audio book a preflight only: check the copy exists (missing → the same `missing_file` code the
  opening screen already handles), return an empty buffer — never read the audio bytes.
- [X] T033 [US1] Implement audio progress in `NATIVE/stores/overlay-store.ts` and `NATIVE/bridge/overlay.ts`
  (`saveAudioProgress`, `getAudioProgress`, and audio progress included in what `getSessionState` returns) with core
  `CORE/db/overlay` / `CORE/db/audio` statements and core `audioProgressPatch` — no phone copy of the rules. Makes T026
  pass.
- [X] T034 [P] [US1] Listening summary for the Library (research R13): add pure `audioSessionSummaryFromState(state)` to
  `CORE/db/library/codec.ts` (next to `sessionSummaryFromState`) → `{ lastReadAt: audioProgress.updatedAt,
  progressPercent: percent (0–100), lastReadLocation: a non-empty label }` or `undefined` when there is no
  `audioProgress`; tests in `CORE_TESTS/db/library-codec.test.ts` (create or extend). Use it in
  `NATIVE/bridge/dto.ts` for audio formats ONLY, so a listened audiobook appears in the `recent` chip and in Continue
  Reading with its listening progress; `NATIVE/tests/stores.test.ts` gets the case. Desktop's
  `source/app/platforms/electron/ipc/library.ipc.ts` mapping is not touched (FR-001).
- [X] T035 [US1] "Read again" for audiobooks on the phone (research R13): `restartBook` in
  `NATIVE/stores/library-store.ts` of an audio row runs core `restartReading` AND an `updateAudioProgress` patch with
  `positionSeconds: 0` (core `audioProgressPatch`, keeping `playbackRate`) in the SAME transaction; core
  `restartReading` itself is unchanged (Desktop untouched). Test in `NATIVE/tests/stores.test.ts`: after "Read again"
  the player opens at 0 s (not counting rewind on resume), status `reading`. (depends on T033)
- [X] T036 [P] [US1] Add the import refusal and progress texts to `I18N/import.ts` (refusal reasons of T031, "Reading
  audio details…", "Checking that it plays…") and the audiobook marker / duration label texts to `I18N/library.ts`;
  render the T031 codes in `source/app/components/import/importQueueText.ts`.
- [X] T037 [US1] Show audiobooks in the phone Library: audiobook marker (icon + text label, not colour only) and
  duration (`formatPlaybackTime` from `metadata_json.durationSeconds`, nothing when absent) on grid items of
  `source/app/screens/Library/phone/MobileLibraryHub.tsx` and rows of `MobileBookList.tsx`; listening progress in
  `PhoneContinueCarousel.tsx` from the summary of T034, and "Read again" through `library.restartBook` (T035);
  audiobooks match the existing filter chips. Desktop Library untouched. (depends on T032, T034, T035, T036)
- [X] T038 [P] [US1] Limit the phone book menu for audiobooks in
  `source/app/screens/Library/components/book/PhoneBookSheet.tsx` to the Desktop audiobook actions (remove, collections,
  favorite, details); no "Import / Export annotations", no text-only entries.
- [X] T039 [P] [US1] Create the phone player texts in `I18N/audiobook-player.ts` (new keys under a `phone` group: play,
  pause, skip back / forward with seconds, speed, chapters, Book / Chapter scope, listening options, "No chapters",
  remaining time) — en and vi with the same shape.
- [X] T040 [US1] Create `source/app/screens/AudioBook/phone/MobileAudioBookScreen.tsx` (lazy, like
  `screens/Reader/phone/MobileReaderScreen.tsx`): one column — cover (`BookCover`), title / author, current chapter name,
  the shared `AudioTimeline` (draggable, elapsed + remaining, Book / Chapter scope switch from the store), large controls
  skip back / play-pause / skip forward (≥ 48 dp, lengths from `skipLengths.ts`), and a row for speed, chapters, listening
  options (sleep and Notes buttons are added by T055 / T064). Calls `audioPlayerStore.load(bookId)` and drives only the
  store; NEVER disposes the session on unmount (research R10; `endAudioSession()` ends it). Back leaves the screen.
  (depends on T018, T039)
- [X] T041 [P] [US1] Create the phone sheets in `source/app/screens/AudioBook/phone/components/`:
  `PhoneChaptersSheet.tsx` (chapter list, current marked, tap → chapter start; none → "No chapters", never guessed),
  `PhoneSpeedSheet.tsx` (core `PLAYBACK_RATES`), `PhoneListeningOptionsSheet.tsx` (skip lengths, rewind on resume, mute —
  the same `listeningPrefsStore`); each a bottom sheet registered with `useBackClose`; open-sheet state in
  `source/app/screens/AudioBook/phone/logic/phoneAudioSheetStore.ts` (zustand, UI state only — reason written in
  `contracts/phone-audiobook-ui.md`). (depends on T040)
  _Done: the three sheets live in one file, `source/app/screens/AudioBook/phone/components/PhoneAudioSheets.tsx`
  (`PhoneChaptersSheet`, `PhoneSpeedSheet`, `PhoneListeningOptionsSheet`), each a `MobileSheet` (its own `useBackClose`)._
- [X] T042 [US1] Route audio books to the phone player in `source/app/screens/ReaderRoute.tsx`: look up the format
  BEFORE the host branch; on the Mobile host lazy-load `MobileAudioBookScreen` for `isAudioFormat`, else
  `MobileReaderScreen`; both through `ReaderOpeningScreen` (spec 017: audiobook preflight = T032, errors and actions per
  cause). Desktop branch unchanged. (depends on T040)
- [X] T043 [P] [US1] Phone styles for the player and sheets in `source/app/styles/phone.css` (rules under
  `[data-mobile-host]`, theme tokens only, 48 dp targets, safe-area insets).
- [X] T044 [US1] Turn the feature on: remove `'audiobooks'` from `MOBILE_UNAVAILABLE` in
  `source/app/platforms/host.native.ts`; check no Desktop-only audio entry appears on the phone (ZIP, Transcribe,
  Transcript tab, mini-player, shortcuts — FR-022). (depends on T016, T031, T042)
- [ ] T045 [US1] Device check on the mid-range reference phone (development build): quickstart D1 — 300 MB MP3 with
  chapters and 1.5 GB M4B import; playable ≤ 60 s after picking (SC-001); cover, title, author, duration, chapters;
  play / seek / skip / speed / chapter / scope; close the app, reopen → resumes. Record the figures in
  `docs/implementation_plan/mobile_audiobooks.md` (create it; filled further by T079).

**Checkpoint**: US1 works on its own while the app is in the foreground (MVP).

---

## Phase 4: User Story 2 — Keep listening with the screen off (Priority: P1)

**Goal**: background / screen-off playback with lock-screen and notification controls, headset buttons, interruptions,
a native sleep timer, and a native checkpoint so a killed app loses ≤ 5 s.

**Independent Test**: spec US2 — 60 min screen off without a gap; lock-screen / notification / Bluetooth buttons; a
call pauses and resumes; disconnecting the headset pauses; a 15-min sleep timer with the screen off; force-stop and
reopen resumes within 5 s.

### Tests for User Story 2 ⚠️ (write first, they must fail)

- [X] T046 [P] [US2] Kotlin JVM tests in `KT_TEST/SleepTimerTest.kt`: `at(epochMs)` fires once at its time on an injected
  clock, `position(seconds)` fires when the position reaches it (also after a seek past it → fires at once, before it →
  rescheduled), `off` cancels, a new `open` cancels the old timer.
- [X] T047 [P] [US2] Kotlin JVM tests in `KT_TEST/CheckpointWriterTest.kt`: file shape `{ "v": 1, "entries": [ { bookId,
  positionSeconds, durationSeconds, playbackRate, updatedAt } ] }` (data-model), one entry per book (latest wins), written
  every 5 s while playing ONLY if moved ≥ 1 s, at once on pause / seek / rate / end / sleep / close, atomic (temp +
  rename; a crash between leaves the previous file valid), `ack(bookId, updatedAt)` removes only a matching entry,
  unreadable file → treated as empty and rewritten.
- [X] T048 [P] [US2] Kotlin JVM tests in `KT_TEST/SkipMappingTest.kt`: next / previous (`seekToNext*`,
  `seekToPrevious*`, headset `KEYCODE_MEDIA_NEXT` / `PREVIOUS`) → seek forward / back by the session's lengths, clamped
  to `0 … duration`; play / pause toggles; the current chapter title for a position from the chapter list sent by the
  WebView.
- [X] T049 [P] [US2] Write `NATIVE/tests/audio-checkpoint.test.ts`: reconciliation saves an entry only if its `updatedAt`
  is newer than the stored `audioProgress.updatedAt` (through the overlay store of T033, core rules), acknowledges every
  entry it handled with the same `updatedAt`, acknowledges and drops entries of books that no longer exist, runs at
  boot before the Library's first list, on each `lifecycle` foreground event and before the player loads a book, and
  never runs twice at the same time.

### Implementation for User Story 2

- [X] T050 [US2] Media session behaviour in `KT/AudioPlayerService.kt`: `setAudioAttributes(AudioAttributes(USAGE_MEDIA,
  AUDIO_CONTENT_TYPE_SPEECH), handleAudioFocus = true)` and `setHandleAudioBecomingNoisy(true)` (research R6: pause on
  permanent loss, resume after transient loss only if it was playing, pause on unplug / Bluetooth disconnect, never
  continue on the loudspeaker); foreground service of type `mediaPlayback` while a session exists; swiping the PAUSED
  notification away ends the session (`sessionEnded { reason: 'dismissed' }`, checkpoint first); `time` events only
  while the app is in the foreground, known through `ProcessLifecycleOwner` (no work while paused in the background).
  (depends on T020)
- [X] T051 [US2] Notification and lock screen in `KT/AudioPlayerService.kt` + `KT/SkipForwardingPlayer.kt`: metadata
  title = book title, artist = author, subtitle = current chapter title (computed natively from the chapter list),
  artwork = `{documents}/covers/{bookId}.png` when `hasCover`; custom buttons skip back / play-pause / skip forward via
  `setMediaButtonPreferences` with icons showing the seconds and labels from `setSessionInfo` (`labels { skipBack,
  skipForward, play, pause }`, translated by the WebView — FR-021); a `ForwardingPlayer` maps next / previous to skip
  forward / back. Add `setSessionInfo` (`skipBackSeconds`, `skipForwardSeconds`, `metadata`, `chapters`, `labels`; each
  label a non-empty string ≤ 80 chars, as `contracts/host-audio-service.md` says) to the module and the host service.
  Makes T048 pass. (depends on T050)
- [X] T052 [US2] Native sleep timer in `KT/SleepTimer.kt` + `setSleep` in the module and the host service (`{ kind:
  'off' } | { kind: 'at', atEpochMs } | { kind: 'position', seconds }`): when it fires — pause, write the checkpoint,
  emit `sleepFired { positionSeconds }`. Makes T046 pass. (depends on T020)
- [X] T053 [US2] Checkpoint in `KT/CheckpointWriter.kt` writing `{documents}/audio-checkpoint.json` on the rules of
  T047, also from `onTaskRemoved` and `onDestroy`; module + host service methods `takeCheckpoints` (read only) and
  `ackCheckpoint { bookId, updatedAt }`. Makes T047 pass. (depends on T020)
- [X] T054 [US2] Phone extensions of the element and the store: `NativeAudioElement.setSleep` / `setSessionInfo`
  (forwarded) and `sleepFired` / `sessionEnded` hooks (`NATIVE/bridge/native-audio-element.ts`); in
  `audioPlayerStore.ts`, when the element has `setSleep`, the sleep option is sent to it (minutes → `at`, end of chapter →
  `position` = the chapter's end) instead of the `setTimeout` / `sleepChapterEnd` path, `sleepEndsAt` still drives the
  countdown, and `sleepFired` clears the sleep state and saves the position. Desktop's element has no `setSleep` → its
  path is untouched (run `npm run spike:audio:store`). Extend T022 / T024 tests for both. (depends on T052, T023)
- [X] T055 [P] [US2] Phone sleep sheet `source/app/screens/AudioBook/phone/components/PhoneSleepSheet.tsx` (minutes
  choices of Desktop's ListeningMenu + "End of chapter" + off, countdown) and its button in `MobileAudioBookScreen.tsx`;
  texts in `I18N/audiobook-player.ts`. (depends on T040, T054)
- [X] T056 [US2] Create `source/app/screens/AudioBook/logic/phoneMediaSession.ts`: while the store holds a book and the
  element has `setSessionInfo`, push title / author / `hasCover` / chapters (`[ { startSeconds, title } ]`) / skip
  lengths / translated button labels on load, on chapter-list change, on skip-length change and on app-language change
  (labels follow the language; titles and chapter names are never translated). Started by `MobileAudioBookScreen` and
  by the session attach of T070; never imported on Desktop (feature-detected; check `npm run check:build-split`).
  (depends on T051, T054)
- [X] T057 [US2] Create `NATIVE/bridge/audio-checkpoint.ts` (`reconcileAudioCheckpoints()`) and call it at boot before
  the Library's first list (`NATIVE/main.ts` / bridge boot), on every `lifecycle` foreground event, and from the audio
  bridge before the player loads a book. Makes T049 pass. (depends on T033, T053)
- [X] T058 [US2] Notification-permission hint (research R7): `audio.state` also reports `notificationsEnabled`
  (`NotificationManagerCompat.areNotificationsEnabled()`); the player shows a one-line hint with where to turn the
  controls on ONLY when it is false and a session exists; playback never waits for it and the app never asks for
  `POST_NOTIFICATIONS`. Text in `I18N/audiobook-player.ts` (the field is already in the contract). (depends on T050,
  T040)
  _Done (T046–T053): the Kotlin pieces (`SleepTimer`, `CheckpointWriter`, `SkipMapping`, `SkipForwardingPlayer`, the
  controller's media session / focus / noisy / foreground rules) landed with the foundations and are shared with Read
  Aloud (020-6); `:audio-player:testDebugUnitTest` 31 / 31 on 2026-12-09. T054: native hooks + sleep in
  `audioPlayerStore.ts` (Desktop `spike:audio:store` 73 / 73 unchanged). T055: `PhoneSleepSheet.tsx` +
  `phone/logic/sleepCountdown.ts`. T056: `logic/phoneMediaSession.ts`. T057: `bridge/audio-checkpoint.ts` (boot in
  `startMobileBridge`, lifecycle `active`, `overlay.getAudioProgress`). T058: `readAudioHostState()` in the
  `audioElement` adapter + the hint line._
- [ ] T059 [US2] Device checks on BOTH reference phones (quickstart D3–D7, D10): 60 min screen off without a gap 10 / 10
  (SC-002); lock-screen / notification / Bluetooth buttons ≤ 1 s, next / previous = skip (SC-004); call → pause ≤ 1 s,
  resume ≤ 2 s; another app → stays paused; unplug → pause, never loudspeaker (SC-005); 15-min sleep timer screen off
  within 5 s; force-stop / restart → resumes within 5 s 10 / 10 (SC-003); notification permission off → still plays.
  Record results in `docs/implementation_plan/mobile_audiobooks.md`; a failure changes the implementation (research
  intro), not the decision.

**Checkpoint**: US1 + US2 — the phone is a usable audiobook player in the foreground and in the background.

---

## Phase 5: User Story 3 — Notes while listening (Priority: P2)

**Goal**: add a Note at the current second (optional text), see it on the timeline and in the list, search / filter by
chapter, edit, delete, jump; at most 500 per book; same storage shape as Desktop's single-file Notes.

**Independent Test**: spec US3 — add three Notes (one with text), timeline marks + list, chapter filter, search, edit,
delete, jump; close and reopen: still there; the 501st is refused with a message.

### Tests for User Story 3 ⚠️

- [X] T060 [P] [US3] Write `NATIVE/tests/audio-notes.test.ts`: `audio.getBookmarks` / `saveBookmarks` on the phone store
  with core `readAudioBookmarks` / `planAudioBookmarksSave` (`owned = null`) / `patchAudioBookmarks`; a `trackId`
  refused; at most 500 (`MAX_AUDIO_BOOKMARKS`, Desktop's single-file rule); a failed read is reported as an error, never
  as an empty list; the phone store passes the single-file Notes fixtures of T014 through the contract runner.

### Implementation for User Story 3

- [X] T061 [US3] Implement Notes in `NATIVE/stores/overlay-store.ts` and the phone `audio` bridge group
  (`NATIVE/bridge/audio.ts`: `getBookmarks`, `saveBookmarks`) on core `CORE/db/audio` statements + the core rules above.
  Makes T060 pass. (depends on T029, T033)
- [X] T062 [P] [US3] Phone Notes texts in `I18N/audiobook-player.ts` (Add Note, search placeholder, chapter filter "All
  chapters", "500 Notes is the limit for one book", empty states) — en and vi.
- [X] T063 [US3] Create `source/app/screens/AudioBook/phone/components/PhoneNotesSheet.tsx`: search + chapter filter
  (core `app-models/audio-note-filter.ts` + the existing session-only `audioNoteFilterStore`), the shared `NoteCard`s,
  tap → `goToPosition`, edit / delete through the shared `AudioNoteMenu` / `audioNoteMenuStore` (opened as a phone sheet,
  `useBackClose`), a flat list (no track groups: single-file only). (depends on T061, T062)
- [X] T064 [US3] Add Note in `MobileAudioBookScreen.tsx`: a button that adds a Note at the current second through the
  store's existing add path (with its chapter), offers the text at once or later, and shows the limit message when the
  store refuses the 501st (nothing lost); Note marks on the shared `AudioTimeline` from `audioPlayerStore.notes` (one
  list for timeline and sheet); a Notes button opening T063. (depends on T063)
  _Done: the Note card moved unchanged from `AudioSidebar.tsx` to `components/AudioNoteCard.tsx` (shared by Desktop's
  sidebar and the phone); the Note menu is the shared `useNoteMenuStore` drawn as `PhoneNoteMenuSheet` (also opened by
  the timeline markers); the 501st Note is refused by the phone screen with the limit message (the store's single-file
  path stays Desktop's)._
- [ ] T065 [US3] Device check quickstart D9 on a reference phone: add / search / filter / edit / delete / jump, reopen →
  persisted.

**Checkpoint**: US1 – US3 work independently.

---

## Phase 6: User Story 4 — Keep listening while using the rest of the app (Priority: P3)

**Goal**: one listening session across the app; a "Now playing" bar above the tab bar on Library, Collections and
More (never in the text reader); the session ends only when FR-018 says.

**Independent Test**: spec US4 — start playback, go to Library / Collections / More (bar shown, play / pause works, tap
reopens the player), open an EPUB (no bar, system controls still work), open another audiobook (takes over), remove the
playing book (stops, controls gone, copy / cover / progress / Notes removed).

### Tests for User Story 4 ⚠️

- [X] T066 [P] [US4] Write `NATIVE/tests/audio-session.test.ts`: opening another audiobook saves the first position and
  replaces the native session (`sessionEnded 'replaced'`); removing the playing book ends the session first
  (`'removed'`), then removes copy, cover, progress, Notes and its checkpoint entry; `sessionEnded 'dismissed'` from the
  notification ends the store's session without calling `audio.close` again; after a WebView reload `audio.state`
  reports the running session and opening that book attaches with no restart (research R11).

### Implementation for User Story 4

- [X] T067 [US4] End paths in the store and bridge: in `audioPlayerStore.ts` a `sessionEnded` hook from the element ends
  the session WITHOUT closing natively again (reason `dismissed` / `replaced` / `removed`); in `NATIVE/bridge/library.ts`
  `removeBook` of an audiobook calls `endAudioSession()` when it is the playing book, then the host closes any native
  session of that `bookId` (`reason 'removed'`) and drops its checkpoint entry before `files.removeBook`
  (`NATIVE/host/file-service.ts` → audio port `closeIfBook(bookId)`, "Host-internal" in the contract). Makes T066
  pass. (depends on T054, T053)
- [X] T068 [P] [US4] "Now playing" texts in `I18N/audiobook-player.ts` (bar label "Now playing", play / pause
  accessible names with the book title as a param).
- [X] T069 [US4] Create `source/app/components/audio/PhoneNowPlayingBar.tsx`: cover, title, play / pause (≥ 48 dp);
  tapping outside the button navigates to `/reader/{bookId}` (player at the current position); shown only on the Mobile
  host, only while the store holds a session, only on the Library, Collections and More routes (never `/reader/*`); mount
  it in `source/app/App.tsx` just above `PhoneNav`, reserve its height so content is never covered (CSS variable consumed
  by the phone screens in `source/app/styles/phone.css`), clearly separated from `AdSlot`; no ad in it. Desktop's
  `MiniPlayerBar` untouched. (depends on T068)
- [X] T070 [US4] Re-attach after a WebView reload: `source/app/screens/AudioBook/phone/logic/attachNativeSession.ts`
  runs at phone boot: if `audio.state` reports a session, `audioPlayerStore.load(bookId)` adopts it (the
  `NativeAudioElement` attach path of T023 — no restart, no gap) and `phoneMediaSession` starts, so the bar of T069 shows
  it. Called from the phone boot in `source/app/screens/boot.ts` (Mobile host only). (depends on T023, T056, T069)
  _Done: the host's `files.removeBook` runs `beforeRemoveBook` = the audio port's `closeIfBook` before removing the
  files (validation stays synchronous; a failure never stops the removal), so the bridge alone ends the session; the
  Library screen still calls `endAudioSession()` first. "Now playing" is lazy on the Mobile host, in the flow between the
  content and the tab bar (the content shrinks, never covered); the boot attach adopts the running session in
  `App.tsx` (lazy import, Mobile only)._
- [ ] T071 [US4] Device check quickstart D8 on a reference phone: bar on Library / Collections / More, absent in the EPUB
  reader, play / pause from the bar follows in the system controls, one tap returns to the player, another audiobook
  takes over, removing the playing book stops it and clears the controls.

**Checkpoint**: all four stories work independently.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T072 [P] i18n completeness: `npm run i18n:inventory` lists no literal left in the new files; the vi catalogue
  follows `specs/012-app-ui-i18n/contracts/glossary.md` (`CORE_TESTS/i18n/glossary-anchors.test.ts` passes); no
  `i18n-pending` marker left (release gate `CORE_TESTS/i18n/i18n-release-gate.test.ts`).
- [X] T073 [P] Accessibility pass on the phone player, sheets and bar: every control ≥ 48 dp, accessible names with the
  book title as a param, the audiobook marker is icon + text, the timeline slider announces elapsed / total, focus /
  Back order of the sheets, reduced motion respected.
  _Done (T072): `i18n:inventory` 0 literals, `tests/i18n` 76/76, no `i18n-pending`. (T073): Book / Chapter radios and
  the timeline Note markers raised to 48 dp on the phone (the marker's dot unchanged); every other control was already
  ≥ 48 dp except the shared `MobileSheet` Close (44 px, spec 019's, unchanged here)._
- [X] T074 [P] Update contracts: `specs/008-shared-core-architecture/contracts/host-services.md` (the `audio` service +
  event, the checkpoint file), `contracts/mobile-bridge.md` (`audio` group on the phone, what stays unavailable),
  `contracts/phone-ui.md` (phone audiobook player, Now playing bar, `phoneAudioSheetStore` reason).
- [X] T075 [P] Update `NATIVE/README.md` (the `audio-player` module, its Kotlin tests command, permissions) and the
  "Mobile app" section of `CLAUDE.md` (audiobooks on the phone: native Media3 player, `audioElement` adapter, checkpoint,
  phone status table, the two new feature gates).
- [X] T076 Complete `docs/implementation_plan/mobile_audiobooks.md`: file map of this feature, decisions R1–R14 in short,
  device results of T045 / T059 / T065 / T071 / T078.
  _Done (T076): the map, decisions and rules are written; its "Device results" table is left for T006 / T045 / T059 /
  T065 / T071 / T078 / T079 to fill._
- [ ] T077 Run the gates: `npm run check` (typecheck incl. Mobile host + WebView, lint, `sdk:test`, `mobile:test`,
  boundaries, platform-adapters, builds, build-split), `npm run check:desktop-baseline`, `npm run spike:audio:store`,
  `npm run spike:audio:main`, and `cd android && ./gradlew :audio-player:testDebugUnitTest`; all green, Desktop spikes'
  output unchanged (SC-007).
  _Run 2026-12-09, NOT all green (left open): green — `typecheck` (incl. Mobile host + WebView), `lint`, `sdk:test`
  1775/1775, `check:boundaries`, `spike:audio:store` 73/73, `spike:audio:main` 60/60, `:audio-player:testDebugUnitTest`.
  Not green, none from 022: `check:single-install` (a leftover worktree `.claude/worktrees/022-mobile-audiobooks` with its
  own `node_modules`), `mobile:test` 2 failures in `ads-config` / `app-config` (commit `1fc38c4` set
  `ads.config.json` `enabled: true`), `check:desktop-baseline` 2/25 (the i18n release gate timed out under load — passes
  alone; migration 031 of spec 020-5). The steps after `check:boundaries` (store / secrets / paths / adapters, builds,
  `check:build-split`) were stopped by the system for low memory and must be run again._
- [ ] T078 Device verification per format (quickstart D2, FR-003, SC-006), on BOTH reference phones with a development
  build: for each of MP3, M4A, M4B, AAC, WAV, FLAC, OGG, Opus, an encoder-made file imports, plays, pauses, resumes and
  seeks through the native player; flip ONLY the passing formats to `verified` in `PHONE_AUDIO_PLAYBACK_STATUS`
  (`CORE/audio/audio-formats.ts`), update `CORE_TESTS/audio/audio-formats.test.ts`, record failures with their reason.
  A release build offers only `verified` formats.
- [ ] T079 Run the whole device quickstart once more on a release build (`npm run android` release variant) on both
  reference phones (D1–D10) and the moderated first-use test of SC-008 (4 of 5 users import and start listening in under
  1 minute without help); record results in `docs/implementation_plan/mobile_audiobooks.md`.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none. T003 → T004. T006 must be done before the first device task (T045).
- **Foundational (Phase 2)**: after Setup. Blocks every story.
  - Core: T007 → T009, T008 → T010, (T009, T010) → T011; T012, T013, T014 independent.
  - Gates: T015 → T016.
  - Seam: T001 → T017 → T018.
  - Native: (T003, T004) → T020; T019 + T020 → T021; T022 + T017 + T021 → T023; (T018, T023) → T024.
- **US1 (Phase 3)**: after Foundational. Tests T025–T027 first. T028 → T029; T030 + T028 + T021 + T013 → T031; T032,
  T033, T034 independent; T033 → T035; (T034, T035, T036) → T037; T039 → T040 → T041, T042; T044 after T016, T031,
  T042; T045 last.
- **US2 (Phase 4)**: after Foundational (independent of US1's screens; T055, T056, T058 need T040 of US1 for their
  phone UI). Tests T046–T049 first. T020 → T050 → T051; T020 → T052, T053; T052 + T023 → T054; T051 + T054 → T056;
  T033 + T053 → T057; T059 last.
- **US3 (Phase 5)**: after Foundational (incl. T014) + T029, T033 (US1 bridge / overlay) and T040 (player screen).
  T060 → T061 →
  T063 → T064 → T065.
- **US4 (Phase 6)**: after US1 (player + routing) and T053 / T054 / T056 of US2. T066 → T067; T068 → T069 → T070 → T071.
- **Polish (Phase 7)**: after the stories to ship. T078 (format flip) is the release gate of FR-003 — no format is
  offered in a release build before it.

### User story dependencies

- **US1 (P1)**: Foundational only — the MVP.
- **US2 (P1)**: Foundational for the native parts; its phone UI pieces (sleep sheet, permission hint, media-session push)
  plug into US1's `MobileAudioBookScreen`, so US2 is verified on a device through US1's screen (not on its own).
- **US3 (P2)**: US1's audio bridge group, overlay store and player screen.
- **US4 (P3)**: US1 + the session hooks of US2 (`sessionEnded`, checkpoint, `phoneMediaSession`).

### Within each story

Tests first (must fail) → stores / bridge → UI → turning on → device check.

---

## Parallel Examples

### Foundational

```text
T007 audio-probe tests   T008 chapters-map tests   T012 phone status table   T013 durationSeconds key   T014 fixtures
T019 host audio service tests T022 NativeAudioElement tests (then T020 Kotlin core in parallel with T015–T018)
```

### User Story 1

```text
T025 import-audio tests   T026 overlay progress tests   T027 bridge-audio tests
T028 audio-details   T032 library store/preflight   T034 listening summary   T036 texts   T039 player texts   T038 book sheet
```

### User Story 2 (alongside US1 once Phase 2 is done)

```text
T046 SleepTimerTest   T047 CheckpointWriterTest   T048 SkipMappingTest   T049 checkpoint reconciliation tests
then T052 sleep timer  ‖  T053 checkpoint writer  ‖  T050 → T051 media session / notification
```

### User Story 3 / 4

```text
T060 Notes tests ‖ T062 Notes texts          T066 session tests ‖ T068 Now playing texts
```

---

## Implementation Strategy

### MVP first (US1)

1. Phase 1 + Phase 2 (Desktop spikes green after T011 and T018).
2. Phase 3 (US1) in a development build: pending formats are importable there only, so T045 can run.
3. **Stop and validate** US1 on the mid-range phone (T045).

### Incremental delivery

1. US1 → foreground listening (MVP, dev build).
2. US2 → background listening, system controls, sleep, checkpoint — the minimum for a release (an audiobook that stops
   with the screen off is not usable, spec US2).
3. T078 flips the verified formats → first release candidate (US1 + US2).
4. US3 → Notes. 5. US4 → Now playing bar and session across the app. 6. Polish (T072–T079).

### Parallel team strategy

After Phase 2: developer A on US1 (WebView import, Library, player screen), developer B on US2's Kotlin service and
checkpoint (T046–T053); they meet at T054 / T056. US3 and US4 follow on the player screen.

---

## Notes

- Commit and push after each finished task or logical group (repository rule).
- Development builds accept `pending` phone formats (T030) only so the device verification T078 can run; release
  builds never do (FR-003, research R8).
- `contracts/host-audio-service.md` already lists `labels` (`setSessionInfo`), `notificationsEnabled` (`audio.state`),
  the probe's `{ ok, durationSeconds }` result and the host-internal `closeIfBook`; a further change made while
  implementing is written back into it in the same task.
- `.specify/feature.json` must point at `specs/022-mobile-audiobooks` before `/speckit-implement` runs for this feature.
- E2E stays manual-only (CLAUDE.md); nothing here adds or runs Desktop E2E.
