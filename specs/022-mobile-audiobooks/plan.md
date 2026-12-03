# Implementation Plan: 022 — Audiobooks on the phone

**Branch**: `022-mobile-audiobooks` (work stays on `anle-dev`) | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/022-mobile-audiobooks/spec.md`

## Summary

Turn single-file audiobooks on for the Android phone. Playback moves out of the WebView into a **native player owned by
the React Native host**: a new local Expo module `modules/audio-player` (Kotlin, AndroidX Media3 ExoPlayer inside a
`MediaSessionService`) gives background / screen-off playback, the lock-screen and notification controls, headset
buttons, audio focus and "becoming noisy" handling, and runs the sleep timer and a progress **checkpoint** natively, so
nothing depends on the WebView's JavaScript running while the screen is off (research R1, R3, R4).

The shared player store (`screens/AudioBook/logic/audioPlayerStore.ts`) stays THE player: its only change is that it gets
its media element from a new platform adapter (`platforms/audioElement.*`). On Desktop that is `new Audio()` (unchanged
behaviour); on the phone it is a `NativeAudioElement` that implements the subset of `HTMLMediaElement` the store uses and
forwards it over the host-services channel (`audio.*` requests, `audio` host events) to the native player (R9). The
phone gets its own player screen (`screens/AudioBook/phone/MobileAudioBookScreen.tsx`, lazy, like the Mobile Reader) and
a "Now playing" bar above the tab bar (FR-017). Import reuses the phone pipeline of spec 016; audio details and chapters
are read in the WebView by the same parser as Desktop (`music-metadata`) through ranged reads of the local server, and a
native probe proves each file plays before its row is written (R2, R8). No SQLite migration: the Mobile baseline already
accepts every audio `file_format`, and progress and Notes live in `books.reading_state_json` exactly as on Desktop.

## Technical Context

**Language/Version**: TypeScript ~6.0 (shared UI, core, bridge, RN host); Kotlin (Expo module, Android); Swift stub only
(iOS is out of scope; the module's iOS side answers `NOT_AVAILABLE_ON_PLATFORM`).

**Primary Dependencies**: Expo SDK ~58 + React Native 0.88 (installed versions; the native folder's `AGENTS.md` still
points at the v57 docs — use the docs of the installed SDK for the Expo Modules API); `react-native-webview` 14;
`expo-sqlite`, `expo-file-system`, `expo-document-picker` (existing); **new**: AndroidX Media3 (`media3-exoplayer`,
`media3-session`, Apache-2.0) inside the local module; `music-metadata` (already a dependency, now also in the WebView
bundle) with a random-access ranged tokenizer (R2).

**Storage**: Mobile SQLite through the host's `sql.*` service — `books.reading_state_json.audioProgress` /
`.audioBookmarks` with the core statements and rules Desktop uses (`core/src/db/overlay`, `core/src/db/audio`,
`core/src/audio`); one optional new key `metadata_json.durationSeconds` (no migration); the native checkpoint file
`{documents}/audio-checkpoint.json` (R3); the copied file `books/{uuid}/file` (existing).

**Testing**: vitest — core (`source/core/tests`: probe acceptance, chapter mapping, phone playback status, duration
key), Mobile (`source/app/platforms/native/tests`: host `audio` service on a fake player port, `NativeAudioElement`
event contract against a fake host, bridge `audio` group, overlay audio progress, checkpoint reconciliation, import of
audio); Kotlin JVM unit tests in the module (sleep timer, checkpoint writer, skip mapping); Desktop: the existing
`spike:audio:store` / `spike:audio:main` must pass unchanged; device checks in [quickstart.md](./quickstart.md).

**Target Platform**: Android phones supported by the app (Expo 58 floor); reference devices per spec Assumptions.

**Project Type**: mobile app (RN host + WebView running the shared React UI) sharing core with the Desktop app.

**Performance Goals**: SC-001 (300 MB file playable ≤ 60 s after picking); play / pause / skip from any control ≤ 1 s
(SC-004); position events to the UI ~4 per second in the foreground only; no work while paused in the background.

**Constraints**: book bytes never cross `postMessage` and no path reaches the UI (host-services contract); the RN host
imports none of the core (OD-1, spec 008); Desktop behaviour unchanged (FR-001, SC-007); background playback must not
depend on the WebView's JavaScript (R3, R4); dependency rules R1–R12.

**Scale/Scope**: one listening session at a time; files up to ~2 GB; books over 24 h; ≤ 500 Notes per book.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it sets no gates. The binding rules are the
repository's (CLAUDE.md, spec 008 / 009 contracts); checked here before and after design:

| Gate | Before | After design |
|---|---|---|
| R1–R3 core stays pure (no Node / DOM / React / `music-metadata` in core) | ✅ core gets only pure rules (probe acceptance on `{container, codec}`, chapter mapping on plain objects, phone status table) | ✅ |
| R7 / R12 platform adapters: UI imports `@app/platforms/audioElement` without suffix; both files export the same names | ✅ planned | ✅ designed; `contracts/native-audio-element.md` is written by task T001 before any code |
| R8 / build split: nothing of `audioElement.native` or the host in the Desktop bundle; no Electron in the WebView bundle | ✅ | ✅ |
| Host-services contract: no path, no bytes over `postMessage`, UUID-validated ids | ✅ `audio.open` takes a `bookId`; the module resolves `books/{id}/file` itself | ✅ `contracts/host-audio-service.md` |
| OD-1 the RN host imports none of the core | ✅ the host only relays and the module writes a checkpoint; core rules run in the WebView at reconciliation | ✅ |
| Phone UI rules (phone-ui.md): no copy of Desktop logic, Back closes innermost layer, no Mobile-only store without a written reason | ✅ the shared store is reused; new phone-only state = sheet / bar UI state only | ✅ designed; `contracts/phone-audiobook-ui.md` is written by task T002 before any code |
| Book files never modified | ✅ read only | ✅ |
| Desktop unchanged | ✅ Desktop's adapter returns `new Audio()`; the only Desktop Main touch is moving the probe / chapter rules to core (behaviour-identical, recorded in `source/scripts/desktop-main-changes.json`) | ✅ |

No violation; Complexity Tracking lists the one new native module.

## Project Structure

### Documentation (this feature)

```text
specs/022-mobile-audiobooks/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1–R14
├── data-model.md        # Phase 1: entities, keys, session state machine
├── quickstart.md        # Phase 1: how to validate (automated + device)
├── contracts/
│   ├── host-audio-service.md     # audio.* host requests, `audio` host events, checkpoint file
│   ├── native-audio-element.md   # (task T001) the HTMLMediaElement subset the store relies on + phone extensions
│   └── phone-audiobook-ui.md     # (task T002) phone player, sheets, Now playing bar, feature gates, Back
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
source/core/src/
├── audio/
│   ├── audio-formats.ts          # + phone playback status per format (R8); AUDIO import extensions helper
│   ├── audio-probe.ts            # NEW: container + codec acceptance (moved from Desktop's adapter), pure
│   └── audio-chapters-map.ts     # NEW: parser chapters → raw AudioChapterDto list (moved from Desktop), pure
├── app-models/                   # + audioSessionSummaryFromState (R13; used by the phone DTO only)
├── persistence/books-json.ts     # + optional metadata `durationSeconds` (R13)
└── i18n/catalogue/{en,vi}/audiobook-player.ts, import.ts, library.ts   # new phone texts

source/core/tests/audio/          # tests for the three pure modules + phone status

source/app/
├── platforms/
│   ├── audioElement.electron.ts  # NEW: createAudioElement() = new Audio(); audioSource(bookId, trackId?) = rb-audio URL
│   ├── audioElement.native.ts    # NEW: NativeAudioElement over host `audio.*` (+ sleep / session extensions)
│   ├── host-types.ts, host.native.ts  # 'audiobooks' available on the phone; NEW 'audiobookZipImport',
│   │                                  #   'audiobookTranscription' (phone: unavailable)
│   └── native/
│       ├── modules/audio-player/      # NEW Expo module: Kotlin Media3 player service, Swift stub, Kotlin unit tests
│       ├── host/audio-service.ts      # NEW: `audio.*` dispatcher over an AudioPlayerPort; relays native events
│       ├── host/rpc.ts, host-runtime.ts, protocol.ts, file-service.ts  # register service; audio extensions in the picker
│       ├── bridge/audio.ts            # NEW: getChapters (ranged music-metadata), getTracks [], get/saveBookmarks
│       ├── bridge/audio-details.ts    # NEW: ranged tokenizer + details/cover/chapters reading
│       ├── bridge/audio-checkpoint.ts # NEW: reconcile native checkpoints into audioProgress (core rules)
│       ├── bridge/import.ts, library.ts, overlay.ts, index.ts   # audio import branch, preflight, progress, groups
│       ├── stores/overlay-store.ts, library-store.ts            # audio progress + Notes; audio formats accepted
│       └── tests/                     # new suites (see Testing)
├── screens/
│   ├── ReaderRoute.tsx                # phone: audio → MobileAudioBookScreen, else MobileReaderScreen
│   └── AudioBook/
│       ├── logic/audioPlayerStore.ts  # createAudioElement() / audioSource(); native sleep when offered
│       ├── logic/phoneMediaSession.ts # NEW: pushes title / author / cover / chapters / skip lengths to the element
│       └── phone/                     # NEW: MobileAudioBookScreen + phone sheets (chapters, Notes, speed, sleep)
├── components/audio/PhoneNowPlayingBar.tsx   # NEW: FR-017 bar (mounted in App.tsx on the phone only)
├── components/import/ImportMenu.tsx          # ZIP entry gated by 'audiobookZipImport'
└── screens/Library/phone/…                   # audiobook marker + duration on phone cards / rows

source/app/platforms/electron/adapters/audio.adapter.ts, audio/audio-chapters.ts
                                   # import the moved pure rules from core (behaviour-identical)
app.json                           # unchanged unless needed: FOREGROUND_SERVICE(_MEDIA_PLAYBACK), WAKE_LOCK and the
                                   #   service are declared in the module's own AndroidManifest (merged); a config
                                   #   plugin is added only if merging cannot express them
```

**Structure Decision**: the existing single project (spec 009). Native code lives in a new autolinked local module next
to `modules/local-server`; WebView code in `platforms/native/bridge`; shared rules in `source/core`; the phone player UI
in `screens/AudioBook/phone/` as the Mobile Reader lives in `screens/Reader/phone/`.

## Phases (outline for /speckit-tasks)

1. **Foundations** — core pure modules + phone status table (all `pending`); Desktop adapter imports them; feature
   gates split; `audioElement` adapters (Desktop = `new Audio()`), store switched to the adapter; Desktop spikes green.
2. **Native player (US1 + US2 core)** — Expo module (Media3 service, notification, focus, noisy, headset mapping, seek
   buttons, sleep timer, checkpoint), host `audio` service + events, `NativeAudioElement`, contract tests.
3. **Import + Library (US1)** — picker extensions, ranged details / cover / chapters, native probe, duration key,
   phone Library marker + duration, preflight, remove.
4. **Phone player screen (US1, US2)** — `MobileAudioBookScreen`, sheets, `phoneMediaSession`, checkpoint
   reconciliation, opening / error screen; device verification flips each format to `verified` (FR-003).
5. **Notes (US3)** — bridge `audio` Notes on core rules; phone Notes sheet (search, chapter filter, edit, delete, jump).
6. **Session across the app (US4)** — Now playing bar, session end paths, WebView reload re-attach.
7. **Polish** — i18n (en + vi, glossary), accessibility, docs (CLAUDE.md, host-services contract, mobile README,
   `docs/implementation_plan/mobile_audiobooks.md`), `npm run check`, device quickstart.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| New native module `modules/audio-player` (Kotlin + Media3) | Background playback, system controls, focus, headset buttons, native sleep timer and checkpoint (FR-011 – FR-016) | WebView `<audio>`: suspended with the screen off and no media session (R1). `expo-audio`: its documented API does not cover receiving control presses, choosing the seek length, a native sleep timer or writing progress while JS is paused (R1). |
| A second writer of listening progress (the native checkpoint) | FR-011: ≤ 5 s lost even when the WebView never runs again before the app is killed | WebView-only saving stops with the screen off; native SQLite writes would put a second connection and a copy of the core rules in Kotlin (R3). |
