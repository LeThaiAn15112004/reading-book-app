# Implementation Plan: 020-6 — Read Aloud (every text format)

**Branch**: `020-6-read-aloud` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-04 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md),
[022 phone audiobooks](../../022-mobile-audiobooks/plan.md) (native media service) | **Reference**: Desktop Read Aloud
(`screens/Reader/logic/readAloud/readAloudStore.ts`)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-6-read-aloud/spec.md`

> **Update 2026-12-06** (clarification): Read Aloud covers every text format — EPUB, PDF, TXT, Markdown — on the phone
> AND on the computer. The summary below was written for EPUB; the extension is the section "Every text format" at the
> end (research R15 – R21, [contracts/read-aloud-surface.md](contracts/read-aloud-surface.md)). Everything native and
> every store rule stays as built: they never looked at a format.

## Summary

On an EPUB, the phone reads the book aloud with the phone's own voices:
- it starts at the first visible sentence;
- it marks the spoken sentence and the page follows;
- it reads on through pages and chapters;
- it keeps reading with the screen locked, with a media notification (title, cover, chapter, play / pause, ✕) and
  headset play / pause.

Controls are on a read-aloud strip that never auto-hides: play / pause, a speed of 0.75× to 2× (remembered), and ✕.
With no voice for the book's language, nothing is spoken until the reader picks "Open voice settings" or "Read with the
default voice". Read Aloud runs alongside every other tool.

**How it differs from Desktop**:
- **Same**: the formats (every text format since 2026-12-06); sentence segmentation (core); the renderer's mark-and-follow API; the speed steps; pausing a
  playing audiobook first.
- **Different**: the speech engine is Android's native TextToSpeech held in a native queue, not Web Speech in the page.
  There is one continuous mode, no volume control, and the strip replaces the menu. There is a no-voice dialog,
  background playback with a notification, and focus / call handling. A turn made by hand restarts reading from the new
  page.
- **Desktop is untouched** (parent FR-017).

Approach (research R1 – R14):
- a second controller in spec 022's local module `modules/audio-player` (`TextToSpeech` + a Media3 `SimpleBasePlayer`
  published by the existing `AudioPlayerService`, plus audio focus);
- host requests `readAloud.*` and the host event `readAloud`, validated like `audio.*`;
- a platform adapter `@app/platforms/readAloudEngine`;
- pure rules in core `app-models/phone-read-aloud.ts`;
- the phone store `phoneReadAloudStore` (reason recorded in phone-ui.md);
- one optional EPUB renderer method `getReadAloudSectionAt`;
- the strip, the voice dialog, and the Tools row wiring.

**The FR-023 trial is the first device step**: marking the spoken sentence on a real mid-range phone (quickstart T1).
It runs at the end of increment A (foreground reading), before increments B – D are built on it, because the mark can
only be judged with the real engine and the real follow. The fallback reads without the mark while the page still
follows.

## Technical Context

**Language/Version**: TypeScript ~6.0 (shared UI, core, bridge, RN host); Kotlin (Expo module, Android). The Swift
side only answers `NOT_AVAILABLE_ON_PLATFORM`, because iOS is out of scope like spec 022.

**Primary Dependencies**:
- Expo SDK ~58, React Native 0.88, React 19, `react-native-webview` 14;
- Android `android.speech.tts.TextToSpeech` (platform API, no package);
- AndroidX Media3 1.8.0 `media3-session` (already in `modules/audio-player`), and `androidx.lifecycle:lifecycle-process`
  (already there);
- **no new npm or Gradle package**;
- shared code: EPUB renderer (`openEpubjs.ts` read-aloud functions, `epubReadAloudDom.ts`), core `segmentSectionText`,
  the 020-1 Tools catalogue / chrome reducer / `MobileToolFixDialog`, `useBackClose`, the audio player store (pause
  only).

**Storage**: no SQLite change. One WebView `localStorage` key `readmate.phoneReadAloudPrefs.v1` (`{ rate }`, reset by
Reset App Settings). Native state is in memory only (the session).

**Testing**:
- vitest, core: `tests/app-models/phone-read-aloud.test.ts`, plus the `speech` entry in the tools test;
- vitest, Mobile: `platforms/native/tests/` — the host `readAloud` service on a fake port, the bridge engine's event
  and stale-session contract;
- Kotlin JVM unit tests: queue / resume offset, focus decision, argument parsing;
- typecheck / lint / boundaries / platform-adapters / build-split;
- Desktop `spike:reader:toolbar` unchanged;
- device trial T1 and checks T2 – T6 plus the device pass in [quickstart.md](quickstart.md).

**Target Platform**: Android phones supported by the app (the Expo 58 floor; `onRangeStart` needs API 26, below the
floor). Desktop is unchanged.

**Project Type**: mobile app (RN host + WebView running the shared React UI), sharing the core with Desktop (spec 009
single project).

**Performance Goals**:
- speech starts ≤ 2 s after the start (SC-008): the engine is initialised when the Tools panel opens on an EPUB, and
  `start` sends only the rest of the current section; the look-ahead is appended after the first word;
- the mark moves ≤ 300 ms after a sentence starts (T1);
- there is no gap between sentences (`QUEUE_ADD` of the next item);
- no work runs while paused;
- a short sound of another app (`ducked`) pauses and resumes by itself; a call or another app's music never resumes by
  itself (research R7).

**Constraints**:
- background reading must not depend on the WebView's JS (R3);
- the RN host imports no core (OD-1);
- no book bytes or paths cross `postMessage`;
- controls ≥ 44 pt, named, in English and Vietnamese (parent FR-015 / FR-016);
- core stays pure (R1 – R3); no `.native` / `.electron` import outside `platforms/` (R12); nothing Desktop-only enters
  the WebView bundle (R8).

**Scale/Scope**: 1 tool. 1 pure core module. 1 optional renderer method. Host service + port + bridge engine + adapter.
6 Kotlin files (controller, player, focus, focus decision, queue, module). 2 phone components (strip, voice dialog). 1 phone store.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, with no principles. The project rules of `CLAUDE.md` are
the gate:

| Rule | Status |
|---|---|
| Desktop unchanged (parent FR-017): Desktop store / menu / engine untouched; `READ_ALOUD_RATES` only re-exported from core; the renderer method is an optional addition | ✅ |
| Core pure: keys, look-ahead, reducer, rate cycle, voice decision in `app-models/phone-read-aloud.ts` (no DOM, no timers) | ✅ |
| Platform adapters (spec 009): `readAloudEngine.{electron,native}.ts` export the same names; `check:platform-adapters` / `check:build-split` | ✅ |
| Host services (spec 008 / 022): validated arguments, no path, no core in the RN host (OD-1), `NOT_AVAILABLE_ON_PLATFORM` without the module | ✅ |
| Phone reader structure (019 / 020-1): one surface (format branch in `useReadingSurface`), one chrome store (+ layer `readAloudVoice`); a Mobile-only store only with its reason in `contracts/phone-ui.md` | ✅ (reason recorded, R13) |
| Zustand for custom hook state (user preference) | ✅ `phoneReadAloudStore` |
| i18n (spec 012): new strings in `catalogue/{en,vi}/reader-phone.ts`; notification labels sent from the WebView | ✅ |
| Book file never written; nothing persisted but the speed | ✅ |

**Post-design re-check:** unchanged. There is no IPC channel, no migration and no new package; the one new host service
follows the `audio` pattern. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-6-read-aloud/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/host-read-aloud.md · contracts/phone-read-aloud-ui.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/app-models/
├── phone-read-aloud.ts            # NEW: keys, itemsFromSection, lookaheadNeed, nextReadAloudRate, voiceDecision,
│                                  #      readAloudReducer, restartAfterNavigation, READ_ALOUD_RATES + constants
└── phone-reader-tools.ts          # speech: shippedOnPhone true
source/core/src/i18n/catalogue/{en,vi}/reader-phone.ts   # + readAloud.*
source/core/tests/app-models/phone-read-aloud.test.ts    # NEW (+ tools test)

source/app/screens/Reader/logic/readAloud/readAloudStore.ts   # READ_ALOUD_RATES re-exported from core (no behaviour change)
source/app/components/reader/renderers/epub/
├── epubjs/types.ts · openEpubjs.ts · EpubRenderer.tsx         # + optional getReadAloudSectionAt(spineIndex),
│                                                                #   isReadAloudCursorVisible() (Scroll view, R10)

source/app/platforms/
├── readAloudEngine.electron.ts    # NEW: export const readAloudEngine = null
└── readAloudEngine.native.ts      # NEW: re-exports bridge/read-aloud-engine
source/app/platforms/native/
├── bridge/read-aloud-engine.ts    # NEW: readAloud.* requests + `readAloud` host events, stale-session filter
├── host/read-aloud-port.ts        # NEW: native module behind ReadAloudPort
├── host/read-aloud-service.ts     # NEW: validation (bounds copied, each naming its core source)
├── host/host-runtime.ts           # + services.readAloud, event `readAloud`
├── host/protocol.ts               # + HostEventName 'readAloud'
├── tests/read-aloud-*.test.ts     # NEW
└── modules/audio-player/
    ├── expo-module.config.json    # + ReadAloudModule
    ├── read-aloud.ts              # NEW: requireOptionalNativeModule('ReadmateReadAloud')
    ├── ios/ReadAloudModule.swift  # NEW stub: NOT_AVAILABLE_ON_PLATFORM
    └── android/src/main/java/expo/modules/readmate/audioplayer/
        ├── ReadAloudModule.kt     # NEW: Expo module functions + onReadAloudEvent
        ├── ReadAloudController.kt # NEW: TextToSpeech, queue, resume offset, session, metadata, notification buttons
        ├── ReadAloudPlayer.kt     # NEW: Media3 SimpleBasePlayer (play/pause/stop only)
        ├── ReadAloudFocus.kt      # NEW: audio focus + becoming noisy → pause; only a `ducked` pause resumes by itself
        ├── ReadAloudFocusDecision.kt # NEW: pure focus-change decision (JVM-tested)
        ├── ReadAloudQueue.kt      # NEW: pure queue (JVM-tested)
        └── AudioPlayerController.kt / AudioPlayerService.kt   # unpublish / republish the audiobook session around Read Aloud

source/app/screens/Reader/phone/
├── MobileReaderScreen.tsx                    # strip + inset, voice dialog layer, userNavigated on turns / jumps
├── components/MobileReadAloudStrip.tsx       # NEW
├── components/MobileReadAloudVoiceDialog.tsx # NEW
├── components/MobileToolsSheet.tsx           # speech row = start / stop (no tool-pick)
├── components/MobileReaderIcons.tsx · phoneToolMeta.ts
└── logic/
    ├── phoneReadAloudStore.ts                # NEW (zustand)
    ├── readingSurface.ts                     # + SurfaceReadAloud (every text format since 2026-12-06)
    └── useReadingSurface.tsx                 # EPUB branch: segments / section-at / cursor, availability
source/core/src/app-models/phone-reader-chrome.ts   # + layer 'readAloudVoice'
source/app/screens/Settings/logic/resetAppSettings.ts   # + phone read-aloud prefs resetter
specs/008-shared-core-architecture/contracts/phone-ui.md · docs/implementation_plan/phone_reader.md · CLAUDE.md
```

**Structure Decision**: single project (spec 009):
- pure rules go in core;
- the speech engine is in spec 022's native module, behind a host service and a platform adapter;
- phone state and UI sit next to the 020 reader;
- the computer's EPUB renderer is reused with one optional addition, and Desktop's Read Aloud is not touched.

## Phases

- **Phase 0**: [research.md](research.md), R1 – R14. Nothing is left open; R2's outcome is decided by the device trial,
  and both paths are designed.
- **Phase 1**: [data-model.md](data-model.md), [contracts/host-read-aloud.md](contracts/host-read-aloud.md),
  [contracts/phone-read-aloud-ui.md](contracts/phone-read-aloud-ui.md), [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order:
1. core rules, the native queue, the host service + port and the bridge adapter, each with its tests first;
2. Kotlin controller + module (start / itemStarted / pause / resume / rate / stop);
3. renderer `getReadAloudSectionAt`;
4. phone store, Tools row, strip + inset, i18n (increment A);
5. **trial T1 on the device — the result is recorded before anything below is built**;
6. voice dialog (increment B);
7. media session / notification / focus / audiobook interplay (Kotlin, increment C);
8. user navigation restart + resync (increment D);
9. docs;
10. device checks T2 – T6 + device pass.

**Effort estimate**: about 3–5 working days, half of it in Kotlin (items 1 and 9) and device checks. Each Android build
takes 3–10 minutes; T1, T3, T4 and T5 need the phone in hand.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| A Mobile-only store (`phoneReadAloudStore`) next to Desktop's `readAloudStore` | The phone drives a native queue that keeps reading while the WebView is suspended. Desktop speaks one utterance at a time from JS | Reusing Desktop's store would stop reading with the screen locked (R3). Rewriting Desktop's store around a queue would change Desktop (parent FR-017) |

## Every text format (clarification 2026-12-06)

**What changes** (research R15 – R21):
- one renderer contract, `ReadAloudSurfaceApi` (`components/reader/renderers/readAloud.ts`,
  [contracts/read-aloud-surface.md](contracts/read-aloud-surface.md)), implemented by the four text renderers;
- both stores call only that contract:
  - the computer's `readAloudStore` / `useReadAloud` (`epubApiRef` → `readAloudApiRef`);
  - the phone's `phoneReadAloudSession` (`ReadAloudEpubApi` → `ReadAloudSurfaceApi`);
- capability `readAloud` on the `pdf` / `txt` / `md` surfaces (computer toolbar), and `speech` formats
  `['epub', 'pdf', 'txt', 'md']` in core `PHONE_TOOLS`;
- core `readAloudBlocks` (TXT blocks); the 020-5 language rule picks each section's language where the book declares
  none;
- the phone surface (`useReadingSurface.tsx`) gives the session the mounted renderer's api for every format, and its
  "the reader moved" signal per format (PDF page change / scroll rest, TXT / Markdown scroll rest).

**What does not change**: the native queue, host service, bridge, notification, focus, wake lock, item keys and bounds,
the strip, the voice dialog, and the computer's menu, modes, speed and volume.

**New and changed files**:

```text
source/core/src/text/read-aloud-blocks.ts                       # NEW readAloudBlocks (TXT)
source/core/src/app-models/phone-reader-tools.ts                # speech: every text format
source/app/components/reader/renderers/readAloud.ts             # NEW ReadAloudSurfaceApi + section / cursor types
source/app/components/reader/renderers/epub/…                   # + getReadAloudSectionCount, nextReadAloudSection
source/app/components/reader/renderers/pdf/pdfReadAloud.ts      # NEW page text join, sentence ranges, highlight paint
source/app/components/reader/renderers/pdf/PdfRenderer.tsx      # implements the contract
source/app/components/reader/renderers/txt/txtReadAloud.ts      # NEW block / offset → sentences
source/app/components/reader/renderers/txt/TxtRenderer.tsx      # contract + transient backdrop range
source/app/components/reader/renderers/md/mdReadAloud.ts        # NEW piece text walk, ranges, highlight paint
source/app/components/reader/renderers/md/MdRenderer.tsx        # contract (mounts pieces up to the asked one)
source/app/components/reader/capabilities.ts                    # readAloud on pdf / txt / md
source/app/screens/Reader/logic/readAloud/readAloudStore.ts     # api type only
source/app/screens/Reader/logic/hooks/useReadAloud.ts           # readAloudApiRef, TXT edit → stop
source/app/screens/Reader/ReaderScreen.tsx                      # passes the mounted renderer's api
source/app/screens/Reader/phone/logic/phoneReadAloudSession.ts  # api type, section count from the contract
source/app/screens/Reader/phone/logic/useReadingSurface.tsx     # read-aloud for every format + moved signal
```
