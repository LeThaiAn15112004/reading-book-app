---

description: "Task list for 020-6 — Read Aloud on the phone (EPUB)"
---

# Tasks: 020-6 — Read Aloud on the phone (EPUB)

**Input**: Design documents from `specs/020-phone-reader-tools/020-6-read-aloud/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/host-read-aloud.md](contracts/host-read-aloud.md),
[contracts/phone-read-aloud-ui.md](contracts/phone-read-aloud-ui.md), [quickstart.md](quickstart.md). 020-1 and spec 022
(the `modules/audio-player` native module) are shipped.

**Tests**: written first, and they must fail before their implementation:
- pure rules in core (vitest);
- the host `readAloud` service and the bridge engine in the Mobile suite (vitest);
- the native queue in Kotlin JVM unit tests.

The phone UI has no test runner. It is checked by typecheck / lint, the FR-023 trial and the device pass in
quickstart.md.

**Organization**: the spec has ONE story (US1, P1). Phase 2 builds the shared pieces. US1 is delivered in four
increments, and each one ends at a checkpoint that can be tested on its own:
- **A**: read in the foreground, then the FR-023 trial;
- **B**: no-voice dialog;
- **C**: background, notification, focus;
- **D**: navigation by hand, audiobook interplay.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task). **[Story]**: US1.
- Paths are from the repository root:
  - Phone reader = `source/app/screens/Reader/phone/`;
  - Mobile host = `source/app/platforms/native/`;
  - Kotlin = `source/app/platforms/native/modules/audio-player/android/src/main/java/expo/modules/readmate/audioplayer/`;
  - EPUB renderer = `source/app/components/reader/renderers/epub/`.
- Rules for every task:
  - Desktop behaviour is unchanged (parent FR-017): Desktop's `readAloudStore`, `ReadAloudMenu` and `webSpeechEngine`
    are not edited, except T006's re-export.
  - The RN host imports no core (OD-1): any bound is a literal copy with a comment naming its core source.
  - Never copy the computer's segmentation / cursor / follow logic: call the renderer api.
  - New interface text in English AND Vietnamese (no "bạn").

---

## Phase 1: Setup

- [X] T001 Run `npm run sdk:test`, `npm run mobile:test`, `npm run mobile:typecheck:web`, `npm run typecheck` and `npm run lint` from the repository root and record any failure that exists before the change (do not fix unrelated ones).
  - **Result (2026-12-06, on `a8ced70`, which already holds part of the Phase 2 / increment A work marked `[X]`
    below)**: `sdk:test` 1638 / 1638 (120 files), `mobile:typecheck:web`, `typecheck` and `lint` pass. `mobile:test`
    420 / 422: `tests/ads-config.test.ts` ("ads stay off until the release gate …") and `tests/app-config.test.ts`
    ("extra.ads holds enabled, …") fail. Cause: the working copy has a local-only
    `source/app/platforms/native/ads/ads.config.json` with `enabled: true` and real ids (not committed). Not related
    to 020-6; not fixed.
- [X] T002 Run `cd android && ./gradlew :audio-player:testDebugUnitTest` once to confirm the Kotlin unit tests of spec 022 build on this machine (record the time and peak memory seen; plan: 4–6 GB for Gradle).
  - **Result (2026-12-06)**: `BUILD SUCCESSFUL in 2m 43s` (72 tasks, 9 executed; Gradle 9.4.1). Peak memory of all
    `java` processes (Gradle + Kotlin daemons), sampled every second: about 5.0 GB — inside the plan's 4–6 GB.
    Suites: `CheckpointWriterTest` 9, `SkipMappingTest` 3, `SleepTimerTest` 6 (spec 022), and the already present
    `ReadAloudQueueTest` 7, `ReadAloudFocusDecisionTest` 4 — 29 / 29 pass.

---

## Phase 2: Foundational (blocks every increment)

### Tests first (must fail before their implementation)

- [X] T003 [P] Create `source/core/tests/app-models/phone-read-aloud.test.ts` covering data-model.md "Core rules":
  - `readAloudItemKey(3, 12) === '3:12'`; `parseReadAloudItemKey('3:12')` → `{ spineIndex: 3, index: 12 }`; `'3'`, `'a:1'`, `'-1:2'`, `'123456:1'` → `null` (pattern `^\d{1,5}:\d{1,6}$`);
  - `itemsFromSection({ spineIndex: 2, lang: 'en', segments: ['A.', '', 'B.'], startIndex: 1, endIndex: 3 }, 1)` → one item `{ key: '2:2', text: 'B.' }` (empty / non-speakable segments dropped, keys keep the original index);
  - `lookaheadNeed(0) === 20000`, `lookaheadNeed(15000) === 5000`, `lookaheadNeed(25000) === 0`;
  - `nextReadAloudRate`: 0.75 → 1 → 1.25 → 1.5 → 2 → 0.75; `1.1` snaps to `1` and then gives `1.25`;
  - `voiceDecision`: `('available', false) → 'speak'`; `('missingData', false) → 'ask'`; `('notSupported', true) → 'speakDefault'`;
  - `readAloudReducer`: `itemStarted` of the current session sets `cursor`; any event with another `sessionId` returns the same state object; `state paused/focusLost` sets status `paused`; `ended` returns status `idle` with `sessionId` and `cursor` `null`;
  - `restartAfterNavigation('playing') === 'restart-playing'`, `('paused') === 'restart-paused'`, `('idle') === 'none'`;
  - `READ_ALOUD_RATES` equals `[0.75, 1, 1.25, 1.5, 2]`.
- [X] T004 [P] Extend `source/core/tests/app-models/phone-reader-tools.test.ts`:
  - `toolsForFormat('epub')` lists `speech` in group `navigate`;
  - `toolsForFormat('pdf' | 'txt' | 'md')` does not list it (FR-019a);
  - `phoneTool('speech').kind === 'action'` and `hasOptions === false`.

  Extend `source/core/tests/app-models/phone-reader-chrome.test.ts`:
  - `layer-open 'readAloudVoice'` then Back (`tap-middle`) closes it;
  - `tool-pick` / `tool-clear` never touch it.
- [X] T005 [P] Create `source/app/platforms/native/tests/host-read-aloud-service.test.ts` on a new fake port `source/app/platforms/native/tests/fake-read-aloud-port.ts`, covering contracts/host-read-aloud.md "Requests":
  - **valid calls**: `start` with a valid `StartArgs` reaches the port unchanged and returns `{ sessionId }`;
  - **refused with `INVALID_ARGUMENT`, nothing reaching the port**:
    - `bookId` not a UUID;
    - `lang` not matching `/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/` or longer than 35 chars;
    - `voice` not `'language' | 'default'`;
    - `rate` not one of `0.75 | 1 | 1.25 | 1.5 | 2`;
    - `items` empty or more than 2 000;
    - a `key` not matching `/^\d{1,5}:\d{1,6}$/`;
    - a `text` empty or longer than 1 000 chars (one bad item refuses the whole call);
    - `chapterTitle` over 200 chars;
    - `metadata.title` empty or over 500 chars;
    - `metadata.author` over 500;
    - any `labels.*` empty or over 80 chars;
  - **`append`**: a port answer pushing the queue over 200 000 characters becomes `INVALID_ARGUMENT`;
  - **`NO_SESSION`**: from the port, passed through;
  - **errors**: port errors with `code` `NO_SESSION`, `INVALID_ARGUMENT`, `ENGINE_UNAVAILABLE` or `NOT_AVAILABLE_ON_PLATFORM` keep their code (so the native "over 200 000 queued characters" refusal reaches the WebView as `INVALID_ARGUMENT`), and anything else becomes `INTERNAL`;
  - **events**: native events are relayed as host event `readAloud` with the payload unchanged.
- [X] T006 [P] Create `source/app/platforms/native/tests/read-aloud-engine.test.ts` on `fake-host.ts`:
  - **requests**: each engine method calls `readAloud.<method>` with the given args;
  - **stale sessions**: a `readAloud` event whose `sessionId` is not the current one is not delivered to the listener;
  - **`ended`**: after it, the current session is cleared;
  - **foreground**: `lifecycle { state: 'active' }` triggers one `readAloud.state` call and delivers its snapshot to the `onResync` listener;
  - **missing module**: a `NOT_AVAILABLE_ON_PLATFORM` answer of `engine()` resolves `{ available: false, missingModule: true }`.
- [X] T007 [P] Create `source/app/platforms/native/modules/audio-player/android/src/test/java/expo/modules/readmate/audioplayer/ReadAloudQueueTest.kt` (JUnit):
  - **current item**: `ReadAloudQueue` with items a, b, c → `current() == a`;
  - **advancing**: `advance()` → b;
  - **queued characters**: `queuedCharsAfterCurrent()` counts only the items after the current one;
  - **`append`**: adds at the end; when it would pass 200 000 characters it throws `IllegalArgumentException` and leaves the queue unchanged;
  - **`restart`**: replaces everything;
  - **`resumeText(wordOffset)`**: returns the current text from the word start at or before the offset (`"Hello brave world"`, offset 8 → `"brave world"`); an offset past the end → the whole text;
  - **low water**: `needsText(10_000)` is true below 10 000 characters after the current item unless `endOfBook`.

  Create `ReadAloudFocusDecisionTest.kt`:
  - `decide(AUDIOFOCUS_LOSS, any)` and `decide(AUDIOFOCUS_LOSS_TRANSIENT, any)` → `PAUSE_FOCUS_LOST`;
  - `decide(AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, any)` → `PAUSE_DUCKED`;
  - `decide(AUDIOFOCUS_GAIN, pauseReason = "ducked")` → `RESUME`;
  - `decide(AUDIOFOCUS_GAIN, "focusLost" | "user" | null)` → `NONE` (a call or another app's music never resumes by itself).
  - **As built (deviation, 2026-12-06)**: `decide(AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK, …)` gives `PAUSE_DUCKED` only
    while playing (`null`) or already `ducked`. For a session the reader paused (`user`, `focusLost`, …) it gives
    `NONE`. Otherwise a chime would turn the reason into `ducked`, and the following `GAIN` would resume a session the
    reader paused, against T029's "only a `ducked` pause resumes by itself". This is covered by
    `aDuckingSoundDoesNotWakeAPausedSession`.

### Implementation

- [X] T008 [P] Create `source/core/src/app-models/phone-read-aloud.ts` per data-model.md "Core rules":
  - constants `READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5, 2] as const`, `READ_ALOUD_LOOKAHEAD_CHARS = 20_000`, `READ_ALOUD_LOW_WATER_CHARS = 10_000`, `READ_ALOUD_MAX_EMPTY_SECTIONS = 5`;
  - the types `ReadAloudItem { key; text }`, `ReadAloudPhoneStatus = 'idle' | 'checkingVoice' | 'askingVoice' | 'starting' | 'playing' | 'paused'`, `ReadAloudNativeEvent` (contracts/host-read-aloud.md "Event") and `ReadAloudSnapshot` (its `pauseReason` includes `'ducked'`);
  - the functions of the table;
  - pure (no DOM, no timers), importing nothing from the app.

  Export it from `source/core/src/app-models/index.ts`. In `source/app/screens/Reader/logic/readAloud/readAloudStore.ts` replace the local `READ_ALOUD_RATES` with `export { READ_ALOUD_RATES } from '@core'` (also import it there for its own use); nothing else changes.
- [X] T009 [P] In `source/core/src/app-models/phone-reader-chrome.ts` add `ChromeLayer` `'readAloudVoice'`, with the comment "spec 020-6: the no-voice dialog; Back closes it". There is no reducer change.

  In `source/core/src/app-models/phone-reader-tools.ts`:
  - set `tool('speech', 'navigate', ['epub'], 'action', true)`;
  - update the header comment ("Read Aloud (020-6) is an action: it never becomes the active tool").
- [X] T010 [P] Create `ReadAloudQueue.kt` (pure Kotlin, no Android import) in the Kotlin folder, matching T007:
  - the items, the current index and `endOfBook`;
  - `MAX_QUEUED_CHARS = 200_000` (comment: contracts/host-read-aloud.md).

  Create `ReadAloudFocusDecision.kt` (pure: `decide(focusChange: Int, pauseReason: String?)` → `PAUSE_FOCUS_LOST | PAUSE_DUCKED | RESUME | NONE`, matching T007).
- [X] T011 Create `ReadAloudController.kt` (object, like `AudioPlayerController`):
  - **Engine**:
    - one `TextToSpeech` created lazily; `prepare(ctx)` returns once `onInit` succeeds, and it is called by `engine()` so the first `start` meets SC-008;
    - `setAudioAttributes(USAGE_MEDIA, CONTENT_TYPE_SPEECH)`;
    - an `UtteranceProgressListener` with `onStart` → emit `itemStarted { key }`, `onRangeStart` → store `wordOffset`, `onDone` → advance, `onError` → `ended { reason: 'error', code }`.
  - **Speaking the queue**: the current item is spoken with `QUEUE_FLUSH` and utterance id = key; the next one is pre-queued with `QUEUE_ADD`.
  - **Functions**:
    - `engine()`;
    - `checkVoice(lang)`: `isLanguageAvailable(Locale.forLanguageTag(lang))`; `LANG_AVAILABLE` / `LANG_COUNTRY_AVAILABLE` / `LANG_COUNTRY_VAR_AVAILABLE` → `available`, `LANG_MISSING_DATA` → `missingData`, else `notSupported`;
    - `start` (ends the previous session with `ended { reason: 'replaced' }`; `voice: 'default'` → `tts.voice = tts.defaultVoice`, else `setLanguage(Locale.forLanguageTag(lang))`);
    - `append`, `restart`;
    - `pause` (= `tts.stop()`, keep key + `wordOffset`, status `paused` / `user`);
    - `resume` (speak `queue.resumeText(wordOffset)`, then continue);
    - `setRate` (`setSpeechRate`, then re-speak the current item from `wordOffset` when playing);
    - `stop`, `state()`.
  - **Language of a batch**: if a batch's `lang` has no voice, use the default voice and emit `voiceFallback { lang }` once per session.
  - **Low water**: emit `needText { queuedChars }` when `needsText(10_000)`.
  - **Running dry**: an empty queue that is not `endOfBook` → `paused` / `waitingForText`, and `append` then resumes.
  - **End of book**: the last item of the book → `ended { reason: 'endOfBook' }`.
  - **Not yet**: no media session and no focus in this task (T028 – T030).
- [X] T012 Create `ReadAloudModule.kt` (Expo module named `ReadmateReadAloud`) exposing the functions of contracts/host-read-aloud.md:
  - `engine`, `checkVoice`, `openVoiceSettings`, `start`, `append`, `restart`, `pause`, `resume`, `setRate`, `stop`, `state`;
  - the event `onReadAloudEvent`;
  - errors as `CodedException` with codes `NO_SESSION`, `INVALID_ARGUMENT`, `ENGINE_UNAVAILABLE`.

  `openVoiceSettings` starts `Intent("com.android.settings.TTS_SETTINGS")` with `FLAG_ACTIVITY_NEW_TASK`, falls back to `TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA`, and returns `{ opened }`.

  Register the module:
  - add `"expo.modules.readmate.audioplayer.ReadAloudModule"` to the `android.modules` list of `source/app/platforms/native/modules/audio-player/expo-module.config.json`;
  - add `"ReadAloudModule"` to its `apple.modules`;
  - create `source/app/platforms/native/modules/audio-player/ios/ReadAloudModule.swift`, where every function throws `NOT_AVAILABLE_ON_PLATFORM`.
- [X] T013 Create `source/app/platforms/native/modules/audio-player/read-aloud.ts`: `requireOptionalNativeModule<ReadAloudNative>('ReadmateReadAloud')` typed per the contract, with no logic, as `index.ts` does.
- [X] T014 Create `source/app/platforms/native/host/read-aloud-port.ts`:
  - `ReadAloudPort` (one method per request + `onEvent`);
  - `createNativeReadAloudPort()` over `read-aloud.ts`: a missing module makes every call throw code `NOT_AVAILABLE_ON_PLATFORM`; native errors are mapped by `code`.
- [X] T015 Create `source/app/platforms/native/host/read-aloud-service.ts` (`createReadAloudService({ port, emit })`), passing T005:
  - the validation listed there, with bounds as literal constants commented with their source (`READ_ALOUD_RATES` → core `app-models/phone-read-aloud.ts`; the item / text / title limits → contracts/host-read-aloud.md);
  - `argsObject` and `HostServiceError` from `rpc.ts` / `protocol.ts`, like `audio-service.ts`.

  In `source/app/platforms/native/host/protocol.ts` add `'readAloud'` to `HostEventName`. In `host/host-runtime.ts` add `readAloud: createReadAloudService({ port: createNativeReadAloudPort(), emit: (p) => send('readAloud', p) })` to the service table, and update the header comment.
- [X] T016 Create `source/app/platforms/native/bridge/read-aloud-engine.ts`, passing T006:
  - `setReadAloudHost(client: HostClient | null)` (called next to `setNativeAudioHost(client)` in `source/app/platforms/native/bridge/index.ts`);
  - `readAloudEngine` with `engine()`, `checkVoice(lang)`, `openVoiceSettings()`, `start(args)`, `append(args)`, `restart(args)`, `pause()`, `resume()`, `setRate(rate)`, `stop()`, `state()`, `onEvent(listener)`, `onResync(listener)`;
  - it keeps the current `sessionId`, drops stale events, and resyncs on `lifecycle active`.

  Create the platform adapter:
  - `source/app/platforms/readAloudEngine.native.ts` (re-exports `readAloudEngine` and its types);
  - `source/app/platforms/readAloudEngine.electron.ts` (`export const readAloudEngine = null` with the same exported types; comment: Desktop speaks through `webSpeechEngine`);
  - the shared types in `source/app/platforms/readAloudEngine-types.ts`.
- [X] T017 EPUB renderer (optional, phone only), research R4:
  - in `epubjs/types.ts` add `getReadAloudSectionAt?: (spineIndex: number) => Promise<ReadAloudSection | null>` to the handle and the renderer api;
  - implement it in `openEpubjs.ts` with the existing `withSectionDocument` + `readAloudDataFor` + `readAloudLang`, `startIndex: 0`, `endIndex: segments.length`, and `null` past the last spine item;
  - expose it in `EpubRenderer.tsx`'s api next to `getReadAloudSegments`.

  Desktop does not call it.
- [X] T018 Run `npm run sdk:test`, `npm run sdk:typecheck:tests`, `npm run mobile:test`, `npm run mobile:typecheck`, `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run check:platform-adapters`, `npm run check:build-split`, and `cd android && ./gradlew :audio-player:testDebugUnitTest`. T003 – T007 must pass and Desktop must compile.
  - **Result (2026-12-06)**: `sdk:test` 1676 / 1676 (incl. `phone-read-aloud` 15, `phone-reader-tools` 20,
    `phone-reader-chrome` 26). The count is higher than at T001 because another feature's uncommitted work is in the
    working copy. `sdk:typecheck:tests`, `mobile:typecheck`, `mobile:typecheck:web` and `typecheck` (Desktop) pass.
    `check:platform-adapters` OK (9 concerns), `check:build-split` OK. `mobile:test` 420 / 422: the read-aloud suites
    pass (`host-read-aloud-service` 32, `read-aloud-engine` 6, `phone-read-aloud-store` 41), and the only 2 failures
    are the local-only ads config recorded at T001. Gradle `:audio-player:testDebugUnitTest`: BUILD SUCCESSFUL (Kotlin
    unchanged since T002; `ReadAloudQueueTest` 7, `ReadAloudFocusDecisionTest` 4 and spec 022's 18 tests: 29 / 29).

**Checkpoint**: the engine can be driven from the WebView. Nothing is visible yet.

---

## Phase 3: User Story 1 — Listen to the book (Priority: P1) 🎯 MVP

**Goal**: on an EPUB, Read Aloud reads from the current place with the phone's voice:
- it marks the spoken sentence and the page follows;
- it reads on through pages and chapters;
- it is controlled from the read-aloud strip, and keeps going with the screen locked, with a notification and headset
  play / pause;
- it handles the no-voice case, pauses for calls and other audio, restarts after a manual turn, and runs alongside the
  other tools.

**Independent test**: quickstart.md device pass 1 – 13 and checks T1 – T6.

### Increment A — read in the foreground (scenario 1, FR-019a/c/d/e, SC-008)

- [X] T019 [P] [US1] Add a `readAloud` block to `source/core/src/i18n/catalogue/en/reader-phone.ts` and `vi/reader-phone.ts` with the keys of contracts/phone-read-aloud-ui.md "Strings":
  - `start`, `stopRow`, `play`, `pause`, `stop`, `speed`;
  - `noVoice.title` / `.settings` / `.default`;
  - `voiceFallback`, `noEngine`, `unavailable`, `endOfBook`, `stopped`, `nothingHere`.

  The English text is exactly as in that table. The Vietnamese text is:
  - "Đọc to", "Dừng đọc to", "Phát", "Tạm dừng", "Dừng đọc to", "Tốc độ đọc {rate}";
  - "Điện thoại chưa có giọng đọc {language}", "Mở cài đặt giọng đọc", "Đọc bằng giọng mặc định";
  - "Chưa có giọng đọc {language}: đang đọc bằng giọng mặc định";
  - "Điện thoại chưa có công cụ đọc văn bản";
  - "Cần cập nhật ứng dụng để dùng Đọc to";
  - "Hết sách", "Đã dừng đọc to", "Không có chữ để đọc ở đây".
- [X] T020 [US1] Create `source/app/screens/Reader/phone/logic/phoneReadAloudStore.ts` (zustand; header comment = the reason of research R13).

  State per data-model.md "PhoneReadAloudState", with `rate` loaded from `localStorage` `readmate.phoneReadAloudPrefs.v1` (`{ rate }`, snapped with `nextReadAloudRate`'s snap, default 1).

  Context set by the surface:
  - `epubApi` (getter);
  - `bookId`, `bookTitle`, `bookAuthor`, `hasCover`;
  - `chapterTitleFor(spineIndex)` (from `logic/readerPlace.ts`);
  - `toast(text)`;
  - `t` labels.

  Actions:
  - **`start()`** (contracts/phone-read-aloud-ui.md "Start"):
    - pause the audiobook via `useAudioPlayerStore.getState()` if `playing`;
    - call `getReadAloudSegments('fromPosition')` and `readAloudEngine.checkVoice` (the dialog path is T027; until then `ask` → `speakDefault`);
    - build items with `itemsFromSection` for the rest of the CURRENT section only and call `readAloudEngine.start({... labels from i18n })` at once (SC-008: no other section is loaded before the first word). If the current section has nothing left, load sections through `getReadAloudSectionAt` only until the first one with text (skip empty sections, giving up after `READ_ALOUD_MAX_EMPTY_SECTIONS` with toast `nothingHere`);
    - once the first `state playing` event arrives, append the following sections with `readAloudEngine.append` until `lookaheadNeed` is 0 or the book ends (the last one with `endOfBook: true`).
  - **No engine**: `readAloudEngine` is `null` in the Desktop build of this file (adapter `.electron`). Every action is then a no-op and `start()` shows toast `unavailable`; the store never dereferences it unguarded.
  - **`togglePlayPause()`**, **`cycleRate()`** (persists), **`stop()`**.
  - **Native events** through `readAloudReducer`:
    - `itemStarted` → `epubApi.setReadAloudCursor(parsed key)` (under the R2 fallback, `markSentence === false`, call it and then `setReadAloudCursor(null)` after the page settled);
    - `needText` → append whole sections (the last with `endOfBook: true`);
    - `voiceFallback` → a toast once per language;
    - `ended` → `setReadAloudCursor(null)`, idle, toast `endOfBook` / `stopped` per contracts "End".
  - **`resync`** from `onResync`.

  Export `PHONE_READ_ALOUD_MARK_SENTENCE = true` (R2 switch).
- [X] T021 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts` add `SurfaceReadAloud { status; rate; start(); stop(); togglePlayPause(); cycleRate() }` and the optional `readAloud?: SurfaceReadAloud` on `ReadingSurface`.

  In `logic/useReadingSurface.tsx` (EPUB branch only):
  - give the store its context (epub api ref, book, chapter titles, toast);
  - stop it when the book changes, the surface unmounts, or the format is not EPUB;
  - fill `tools.availability.speech` from `readAloudEngine.engine()`, called once when the Tools panel opens, which also warms the engine for SC-008:
    - `readAloudEngine === null` or `missingModule` → `{ status: 'unavailable', reasonKey: 'reader.phone.readAloud.unavailable' }`;
    - `available: false` → unavailable with `reasonKey: 'reader.phone.readAloud.noEngine'` and `fix: { labelKey: 'reader.phone.readAloud.noVoice.settings', run: () => openVoiceSettings then re-check }`.
- [X] T022 [US1] In `components/MobileToolsSheet.tsx`, the `speech` row:
  - its label is `readAloud.start` when idle and `readAloud.stopRow` while on;
  - a tap closes the panel (layer-close `tools`) and calls `surface.readAloud.start()` / `stop()`;
  - it NEVER calls `pickTool`, so `activeTool` is unchanged (FR-019e);
  - a long-press does the same as a tap.

  Add the icon in `components/MobileReaderIcons.tsx` and the meta in `components/phoneToolMeta.ts`.
- [X] T023 [US1] Create `components/MobileReadAloudStrip.tsx` (contracts "Read-aloud strip"):
  - **position**: fixed above the bottom safe area, raised by the bottom bar's height while the bars show;
  - **controls**: play / pause (`aria-pressed`), the speed button showing `{rate}×` (a tap → `cycleRate`), and ✕ (`readAloud.stop` label);
  - **size and names**: each control ≥ 44 × 44 px with an accessible name from the catalogue;
  - **theme**: colours from the reader theme tokens;
  - **visibility**: hidden for `idle` / `checkingVoice` / `askingVoice`.

  In `MobileReaderScreen.tsx`:
  - render it outside the chrome layers;
  - set `--phone-read-aloud-inset` (the strip height, or 0) on the reader root and add it to the reading container's `paddingBottom` (`calc(var(--app-safe-bottom, env(safe-area-inset-bottom)) + var(--phone-read-aloud-inset, 0px))`).
- [X] T024 [US1] Run `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run mobile:typecheck:web` and `npm run lint`. Then build with `npm run android` and check device pass 1, 2, 4, 5 and 10 of quickstart.md, plus the first half of pass 11 (closing the book stops reading; the notification part is checked in T032).
- [X] T025 [US1] **FR-023 trial (device)**: run quickstart.md T1 on the reference mid-range phone with Google TTS. Write the result in `specs/020-phone-reader-tools/020-6-read-aloud/spec.md` under a "Trial result" line (passed / fallback used, date, phone, Android version, mark delay seen). If it failed, set `PHONE_READ_ALOUD_MARK_SENTENCE = false` in `phoneReadAloudStore.ts`.

**Checkpoint A**: Read Aloud works in the foreground on an EPUB; the trial result is recorded.

### Increment B — no voice for the book's language (scenario 2, FR-019)

- [X] T026 [P] [US1] Create `components/MobileReadAloudVoiceDialog.tsx`:
  - it registers `useBackClose` and the chrome layer `readAloudVoice`;
  - the title is `readAloud.noVoice.title` with `{language}` = `new Intl.DisplayNames([appLanguage], { type: 'language' }).of(lang)` (falling back to the tag);
  - the buttons are "Open voice settings" (`readAloudEngine.openVoiceSettings()`; the dialog stays) and "Read with the default voice";
  - Cancel / Back closes it with nothing spoken.
- [X] T027 [US1] In `phoneReadAloudStore.ts` replace the T020 shortcut with the real voice flow:
  - `voiceDecision` → `ask` sets status `askingVoice` + `askingLang`;
  - `chooseDefaultVoice()` adds the language to `defaultVoiceLangs` (session only, cleared on book change) and starts with `voice: 'default'`;
  - `cancelVoice()` → idle;
  - on `lifecycle active` while `askingVoice`, run `checkVoice` again; `available` → close the dialog and start.

  Mount the dialog from `MobileReaderScreen.tsx` while `askingVoice`. Check device pass 6 – 8.

**Checkpoint B**: the no-voice case asks and never speaks by itself.

### Increment C — screen locked, notification, headset, interruptions (scenario 4, FR-019b/f, edge cases)

- [X] T028 [P] [US1] Create `ReadAloudPlayer.kt`: a Media3 `SimpleBasePlayer` whose `getState()` reports:
  - available commands `COMMAND_PLAY_PAUSE`, `COMMAND_STOP`, `COMMAND_GET_METADATA` only (no seek / next / previous, FR-019f);
  - `playWhenReady` from the controller's status;
  - `STATE_READY`, or `STATE_BUFFERING` while `starting` / `waitingForText`;
  - a single `MediaItemData` with `MediaMetadata` (title = book title, artist = author, subtitle = chapter title, artwork from `covers/{bookId}.png` as `AudioPlayerController.metadata` does).

  `handleSetPlayWhenReady` → controller `resume` / `pause(user)`. `handleStop` → controller `stop` (`ended { reason: 'dismissed' }` when it came from a swiped notification).
- [X] T029 [P] [US1] Create `ReadAloudFocus.kt`:
  - it requests `AudioFocusRequest(AUDIOFOCUS_GAIN)` with the same `AudioAttributes(USAGE_MEDIA, CONTENT_TYPE_SPEECH)` and `setWillPauseWhenDucked(true)` on play;
  - it abandons focus on pause / stop;
  - focus changes go through `ReadAloudFocusDecision.decide(change, pauseReason)`: `PAUSE_FOCUS_LOST` → controller `pause(focusLost)`; `PAUSE_DUCKED` → `pause(ducked)` (focus is kept, not abandoned, so `GAIN` arrives); `RESUME` → controller `resume()`;
  - a receiver for `AudioManager.ACTION_AUDIO_BECOMING_NOISY` (registered only while playing) → `pause(noisy)`;
  - only a `ducked` pause resumes by itself; a reader's pause, stop or restart during it changes the reason, so nothing resumes.
- [X] T030 [US1] In `ReadAloudController.kt`:
  - **Session**: create the `MediaSession` over `ReadAloudPlayer` (id `readmate-read-aloud-<sessionId>`, session activity = the app's launch intent like `AudioPlayerController.launchIntent`).
  - **Buttons**: set the media button preferences: play / pause plus a custom ✕ `CommandButton` (`SessionCommand("readmate.readAloud.stop")`, label from `start.labels.stop`).
  - **Service**: publish the session through `AudioPlayerService.publish` (start the service like `AudioPlayerController.startService`).
  - **Metadata**: update it when the batch's `chapterTitle` changes.
  - **End**: unpublish and release on `ended`.
  - **Focus**: wire `ReadAloudFocus`.
- [X] T031 [US1] Audiobook interplay (research R8):
  - in `AudioPlayerController.kt` add `suspendSessionForReadAloud()` / `restoreSessionAfterReadAloud()`, which unpublish / republish the audiobook `MediaSession` if one exists, keeping its player and position;
  - `ReadAloudController.start` calls the first and `ended` the second;
  - in `AudioPlayerService.onGetSession` return the read-aloud session while it is active.

  Record the change in the module's header comments.
- **Increment C as built (2026-12-06; code only, the device checks are T032)**:
  - The system side lives in `ReadAloudSessionGlue.kt`, the seam the controller already called (open / close /
    focus), not in the controller itself.
  - T028: `handleStop` always ends with `dismissed`, because only system surfaces call it. The ✕ is the session
    command and ends with `stopped`.
  - T030: play / pause is the notification's central slot (`COMMAND_PLAY_PAUSE`). The media button preferences
    carry only ✕ (`ICON_STOP`, `SLOT_FORWARD`, label `start.labels.stop`). Every controller is granted the ✕ command
    in `onConnect`.
  - Added beyond the tasks: a partial wake lock while reading (renewed on each change, at most 10 min, released on
    any pause and at the end), so the `onDone` → next-sentence path keeps running with the screen off (T3).
  - Added beyond the tasks: a replacing `start` does not stop the service between the old and the new session.
  - T031 also covers these cases:
    - `AudioPlayerController.endSession` stops the service only when Read Aloud is not using it;
    - an audiobook opened while Read Aloud is on is published when Read Aloud ends;
    - `onTaskRemoved` keeps whichever of the two is playing;
    - `onDestroy` ends both.
  - `gradlew :audio-player:compileDebugKotlin :audio-player:testDebugUnitTest`: BUILD SUCCESSFUL, no Kotlin
    warning. Spec 022's device check "notification" still has to be run again (T032).
- [X] T032 [US1] Run `cd android && ./gradlew :audio-player:testDebugUnitTest`, then `npm run android`, then quickstart.md checks T3 (30 min locked), T4 (call / music / headphones), T5 (notification, lock screen, headset, ✕) and device pass 9 and 11.

**Checkpoint C**: reading goes on with the screen locked, and the system controls and interruptions behave as specified.

### Increment D — a page turned by hand, resync (scenario 3, research R9 / R10)

- [X] T033 [US1] In `phoneReadAloudStore.ts` add `userNavigated()`:
  - `restartAfterNavigation(status)`; on `restart-*`, `getReadAloudSegments('fromPosition')` → items + look-ahead → `readAloudEngine.restart({ ..., play: status === 'playing' })`;
  - it is ignored while idle.

  Add a `resync(snapshot)` that moves the cursor to `snapshot.currentKey` (no follow animation if the section is not displayed: `setReadAloudCursor` jumps) and takes the status from the snapshot. A snapshot of another `bookId` → idle.

  Guard (research R4): when the displayed section's live segment count differs from the queued one, restart from the first visible sentence instead of painting the index.
- [X] T034 [US1] Report user navigation to the store:
  - in `MobileReaderScreen.tsx` where a swipe / edge-tap turn dispatches `page-turned` (the `if (turned)` path), and on the slider's commit;
  - in `logic/useReadingSurface.tsx` (EPUB branch), in `goToToc`, bookmark `jump`, `jumpToMark` and the search jump;
  - in Scroll view, after 600 ms without scrolling, when `setReadAloudCursor`'s sentence is off screen (use the renderer's placement through a new optional api `isReadAloudCursorVisible?(): boolean` added next to `setReadAloudCursor` in `epubjs/types.ts` / `openEpubjs.ts` / `EpubRenderer.tsx`).

  Turns made by `setReadAloudCursor` must not report it.
- **Increment D as built (2026-12-06; code only, the device checks are T035)**:
  - T033 is in `phoneReadAloudSession.ts` (the factory behind `phoneReadAloudStore.ts`).
    - A pause that only waits for text counts as playing.
    - A move while the session is still starting is applied once `start` answers. Applying it earlier would bump
      the token and stop the new session.
    - The R4 guard checks each queued section once, on the first sentence started while it is the displayed one,
      against `getReadAloudSegments('fromPosition')`. A section not displayed yet is painted (the cursor turns to it)
      and checked on a later sentence.
    - Tested: `phone-read-aloud-store.test.ts` "a page turned by hand" (8 tests, written first and failing first).
  - T034 reports from the reading surface (`useReadingSurface.tsx`), not from `MobileReaderScreen.tsx`.
    - `turn` is wrapped, which covers the swipe / edge tap AND the bottom bar's Previous / Next.
    - `goToProgress` is wrapped (the slider's commit), and so are contents, bookmark jump and `jumpToMark`.
    - Each wrapper marks a move. The restart runs on the NEXT EPUB location change, because reading earlier would
      find the old place. A mark older than 2 s is dropped, so a later turn of the cursor itself never counts.
    - The phone has no search jump yet (020-5's search screen is not built). Wrap it with the same `asReaderMove`
      when it ships.
    - Scroll view: the EPUB renderer reports no scroll, so the settled location change is the scroll signal. 600 ms
      after it, `isReadAloudCursorVisible() === false` restarts reading.
- [X] T035 [US1] Check quickstart.md device pass 3 and 12. Then, in the debug build, open `chrome://inspect` on the computer, attach DevTools to the app's WebView and run `location.href = 'chrome://crash'` in its console while reading, which kills the WebView renderer; confirm in `adb logcat` that the host logged `onRenderProcessGone` and reloaded. Reading continues, and after the reload the strip and the mark come back on the current sentence. If this WebView build ignores `chrome://crash`, record the step as "not run" in `spec.md` (do not replace it with force-stopping the app, which is a different case).

**Checkpoint D**: scenario 3 holds and the WebView can come and go.

---

## Phase 3E: Every text format, phone and computer (clarification 2026-12-06, FR-019a / FR-019g, research R15 – R21)

**Goal**: Read Aloud on PDF, TXT and Markdown, on the phone and the computer, through one renderer contract
([contracts/read-aloud-surface.md](contracts/read-aloud-surface.md)). Nothing native changes.

**Independent test**: quickstart.md device pass 10 / 10b and computer pass D1 – D6.

### Tests first (must fail before their implementation)

- [X] T040 [P] [US1] Core tests `source/core/tests/text/read-aloud-blocks.test.ts` for `readAloudBlocks(text, maxChars)`:
  - whole paragraphs only, in order, every non-blank paragraph covered once;
  - a block never exceeds `maxChars` unless one paragraph is longer (then it is alone);
  - offsets are UTF-16 into the input (surrogate pairs, CRLF never present — canonical `\n` text);
  - empty / blank-only text → `[]`.
- [X] T041 [P] [US1] Update `source/core/tests/app-models/phone-reader-tools.test.ts`: `speech` is listed for `epub`,
  `pdf`, `txt` and `md`, and never for an audiobook format.
- [X] T042 [P] [US1] Phone session tests in `source/app/platforms/native/tests/phone-read-aloud-store.test.ts` on a
  scripted `ReadAloudSurfaceApi` (rename `FakeBook` to implement it; the section count comes from
  `getReadAloudSectionCount`, no spine hrefs):
  - a PDF-like book with empty pages: empty sections are skipped on start and by the look-ahead;
  - more than `READ_ALOUD_MAX_EMPTY_SECTIONS` empty sections from the start → "Nothing to read here", nothing queued;
  - a TXT-like book of many small sections: keys `"<block>:<sentence>"` in order across blocks, end of book after the last.
- [X] T043 [P] [US1] Pure renderer-side tests in `source/app/platforms/native/tests/read-aloud-surface-pure.test.ts`
  (vitest, jsdom-free helpers only):
  - PDF: the page-text join of `pdfReadAloud.ts` gives the same string as `buildPdfTextLayerIndex` gives for the same
    text items (fixture items with `hasEOL`, empty strings);
  - TXT: `txtReadAloud.ts` block → sentences with absolute offsets, and offset → (block, first sentence at or after it).

### Implementation

- [X] T044 [P] [US1] Core `source/core/src/text/read-aloud-blocks.ts` (`readAloudBlocks`, max 8 000 chars), exported
  from the core index; core `PHONE_TOOLS` `speech` formats `['epub', 'pdf', 'txt', 'md']`. Makes T040 / T041 pass.
- [X] T045 [US1] Shared contract `source/app/components/reader/renderers/readAloud.ts`: `ReadAloudMode`,
  `ReadAloudSection`, `ReadAloudCursor`, `ReadAloudSurfaceApi` (contract file). The EPUB `epubjs/types.ts` re-exports the
  section / mode types from it. EPUB api: add `getReadAloudSectionCount()` (real spine length) and
  `nextReadAloudSection()` (= `nextSection`); EPUB behaviour unchanged.
- [X] T046 [US1] Phone session (`phoneReadAloudSession.ts`): `ReadAloudEpubApi` → `ReadAloudSurfaceApi`,
  `epubApi` → `readAloudApi` in `PhoneReadAloudContext`, `realSpineLength` → `getReadAloudSectionCount()`. Keep every
  rule. Makes T042 pass; the existing 49 store tests still pass.
- [X] T047 [P] [US1] PDF (research R17): `renderers/pdf/pdfReadAloud.ts` (page text join, sentence → Range on a text
  layer, Custom Highlight paint / clear, language from `/Lang` else `recogniseRunLanguage`) and the contract on
  `PdfRendererApi` in `PdfRenderer.tsx`:
  - off-screen pages read with `page.getTextContent()`;
  - `setReadAloudCursor` goes to the page (Page view) or scrolls the sentence box into view (Scroll view, zoomed);
  - a page with no text = `segments: []`.
- [X] T048 [P] [US1] TXT (research R18): `renderers/txt/txtReadAloud.ts` (blocks from `readAloudBlocks`, sentences
  with absolute offsets, language per block) and the contract on `TxtRendererApi`: the backdrop paints one transient
  "read aloud" range (not a mark, never stored); follow through `boxForOffsets` / `scrollToOffset`.
- [X] T049 [P] [US1] Markdown (research R19): `renderers/md/mdReadAloud.ts` (text walk of a `data-md-seg` piece with
  the EPUB walk, sentence → Range, Custom Highlight paint / clear) and the contract on `MdRendererApi`:
  `getReadAloudSectionAt(i)` mounts the pieces up to `i` first (as `scrollToHeading` does); follow = scroll the range's
  box into view.
- [X] T050 [US1] Computer (research R20): capability `readAloud` on `pdf` / `txt` / `md` in `capabilities.ts`;
  `readAloudStore` takes `readAloudApiRef: MutableRefObject<ReadAloudSurfaceApi | null>` and `readAloudAvailable`
  (`nextSection` → `nextReadAloudSection`); `useReadAloud` / `ReaderScreen.tsx` pass the mounted renderer's api ref and
  stop with toast `stopped` on a TXT text revision change while not idle; `ReadAloudMenu` loses its "EPUB only"
  comment. Update `spike:reader:toolbar` (`run-toolbar.mjs`) expectations: Audio shows for `pdf` / `txt` / `md`.
- [X] T051 [US1] Phone surface (`useReadingSurface.tsx`, `readingSurface.ts`): `readAloud` for every text format — the
  session gets the mounted renderer's api; `chapterTitleFor` per format (EPUB chapter name, PDF "Page n" from the
  catalogue, Markdown the heading before the piece, TXT none); "the reader moved" per format (PDF page change and
  scroll rest, TXT / Markdown scroll rest 600 ms) calling `userNavigated()` / the visibility check as for EPUB.
- [X] T052 [US1] i18n: any new text (`reader.tools.readAloud.page` for the PDF chapter line) in `en` and `vi`
  catalogues, glossary wording; `readmate/no-ui-literals` passes.
  Done: the PDF chapter line reuses `reader.logic.page` ("Page {page}"); new keys are `reader.tools.readAloud.unavailable` /
  `textChanged`, `reader.chrome.readAloud.unavailable` (replacing `epubOnly`) and `settings.advanced.groups.readAloud`.
- [X] T053 [US1] Run `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run mobile:typecheck:web`,
  `npm run lint`, `npm run spike:reader:toolbar`, `npm run build`. Then by hand on the computer: quickstart.md D1 – D6.
  Run 2026-12-08: typecheck, mobile:typecheck:web, lint, build green; read-aloud suites 101 / 101; spike:reader:toolbar
  read-aloud checks ok (it stops later on the transcript tab behind its local flag, as at T001); sdk:test fails only
  the three local-flag release gates, mobile:test only the two ads-config tests (local `ads.config.json`). D1 – D6 by
  hand: accepted by the user on 2026-12-08.
- [X] T054 [US1] Device: `npm run android`, quickstart.md device pass 10 and 10b, and T1 on a text PDF (Page and Scroll
  view), a TXT and a Markdown book (research R21); record the result next to the T025 trial line in `spec.md`.
  Accepted by the user on 2026-12-08 (Read Aloud closed); phone and Android version not recorded.

**Checkpoint 3E**: every text format reads aloud on both hosts; EPUB unchanged.

---

## Phase 4: Polish & cross-cutting

- [X] T036 [P] Add a resetter for `readmate.phoneReadAloudPrefs.v1` to `APP_SETTINGS_RESETTERS` in `source/app/screens/Settings/logic/resetAppSettings.ts` (it removes the key and sets the store's rate to 1). Update `spike:settings:reset` expectations only if that spike lists the resetters.
- [X] T037 [P] Write the Mobile-only store's reason (research R13) in `specs/008-shared-core-architecture/contracts/phone-ui.md`. Add a "Read Aloud (spec 020-6)" section to `docs/implementation_plan/phone_reader.md`: the files, the native queue, the host service, the strip, the voice dialog and the accepted limitation of research R9.
- [X] T038 [P] Add one short "Read Aloud (spec 020-6)" bullet to the Mobile app section of `CLAUDE.md`:
  - a native Android TTS queue in `modules/audio-player` (`ReadAloudController`), `readAloud.*` host service and event, adapter `@app/platforms/readAloudEngine`;
  - core `app-models/phone-read-aloud.ts`, `phoneReadAloudStore`, the strip + voice dialog;
  - not the active tool; every text format (renderer contract `renderers/readAloud.ts`); the computer gains PDF / TXT /
    Markdown, EPUB unchanged.

  Also update the comment "Not here yet … read aloud" in `MobileReaderScreen.tsx`.
- [X] T039 Run the whole gate: `npm run check` (`spike:reader:toolbar` with the Audio button on `pdf` / `txt` / `md`). Check Desktop Read Aloud by hand on the four formats (menu, both modes, speed, volume). Then run quickstart.md T2, T6 (memory) and device pass 13 (TalkBack), and record the results of T1 – T6 in `spec.md` (parent SC-011).
  Accepted by the user on 2026-12-08: Read Aloud is closed. `npm run check` stays red only on items outside 020-6
  (another session's worktree in `.claude/worktrees/`, the local `ads.config.json`, the local-flag release gates).

---

## Dependencies & execution order

- **Phase 1 → Phase 2 → US1 increments A → B → C → D → Phase 3E → Phase 4.**
- Phase 3E: T040 – T043 tests in parallel; T044 ∥ T045; then T046; T047 ∥ T048 ∥ T049 (one renderer each); then
  T050 (computer) ∥ T051 (phone); T052; T053; T054 (device). It needs no device result from A – D to be built.
- Inside Phase 2:
  - T003 – T007 are tests and can be written in parallel;
  - T008 / T009 / T010 are in parallel;
  - T011 → T012 → T013 → T014 → T015 → T016 run in sequence (each builds on the previous layer);
  - T017 is independent;
  - T018 closes the phase.
- Increment A: T019 ∥ T020; then T021 → T022 → T023 → T024 → **T025 (trial)**. B, C and D start only after T025 is recorded, which decides `PHONE_READ_ALOUD_MARK_SENTENCE`.
- B and C touch different layers (WebView vs Kotlin) and can run in parallel after A. D needs A's store and C's resync behaviour checked on the device.
- T031 (audiobook interplay) edits spec 022's `AudioPlayerController.kt` / `AudioPlayerService.kt`: run spec 022's Kotlin tests and its quickstart device check "notification" again after it.

## Parallel examples

```text
# Phase 2 tests together:
T003 core phone-read-aloud tests · T004 tools / chrome tests · T005 host service tests · T006 bridge engine tests · T007 Kotlin tests

# Phase 2 pure pieces together:
T008 core module · T009 chrome layer + tools flag · T010 ReadAloudQueue.kt + focus decision · T017 renderer getReadAloudSectionAt

# After increment A:
B: T026 voice dialog (WebView)   ∥   C: T028 ReadAloudPlayer.kt + T029 ReadAloudFocus.kt (Kotlin)
```

## Implementation strategy

- **MVP = Phase 2 + increment A** (T001 – T025):
  - Read Aloud from the Tools panel on an EPUB, with the strip, speed and the mark;
  - the FR-023 trial is recorded, which is the decision point of the parent spec.
- **Then B** (no-voice dialog, small) and **C** (the largest: Kotlin media session, focus, background), **then D**
  (manual-turn restart and resync).
- Each increment ends at a device checkpoint. Commit and push after each finished task group, as the project's working
  rule says.
- **Estimate**: about 3–5 working days in total. About half of it is Kotlin (T010 – T012, T028 – T031) and device checks
  (T025, T032, T035, T039).
