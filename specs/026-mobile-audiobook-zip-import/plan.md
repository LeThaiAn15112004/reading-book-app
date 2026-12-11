# Implementation Plan: Audiobook ZIP import on the phone

**Branch**: `main` (no feature branch; spec dir `specs/026-mobile-audiobook-zip-import`) | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/026-mobile-audiobook-zip-import/spec.md`

## Summary

Bring the computer's audiobook ZIP import and multi-chapter playback to the Android phone. The shared UI
(`AudiobookZipImportDialog`, `zipImportStore`, `audioPlayerStore`) stays unchanged; the phone gets a real
`zipImport` bridge group, `audio.getTracks`, track-aware progress and Notes, and `library.removeAudiobook`.
Inspection logic runs in the WebView with **core** rules over a new shared central-directory parser; every
byte-heavy step (copy the ZIP, inflate one entry, hash, probe) runs **natively** in Kotlin, addressed by ids,
never paths. Mobile migration 004 adds `book_audio_chapters` (same table as Desktop 028). The Media3 player
opens one chapter file at a time, named by `bookId` + a validated chapter file name.

Delivery in four phases, each shippable behind `features.audiobookZipImportEnabled` (stays `false` in commits):
**A** multi-chapter playback → **B** inspect / preview → **C** extract + commit → **D** Notes, remove, sweep.

## Technical Context

**Language/Version**: TypeScript 5 (core, shared UI, WebView bridge, Expo host); Kotlin (Expo native modules, Android)

**Primary Dependencies**: Expo SDK + `react-native-webview`; Media3 (existing `modules/audio-player`); `java.util.zip.Inflater` / `CRC32`, `java.security.MessageDigest` (Android SDK, no new package); expo-sqlite (Mobile schema)

**Storage**: Mobile SQLite (`source/core/src/db/mobile/migrations`, new `004_book_audio_chapters.sql`); app files `books/{uuid}/tracks/…`, `zip-import/{sessionId}/archive.zip`, `covers/{uuid}.png`

**Testing**: vitest — core `source/core/tests` (new directory parser, shared with Desktop) and `source/app/platforms/native/tests` (bridge group, host services over the in-memory `HostFs` + fake native ports, Mobile store); Desktop spikes `spike:audio:zip`, `spike:audio:zip-import`, `spike:audio:zip-store` must stay green; device runs per [quickstart.md](quickstart.md)

**Target Platform**: Android (min SDK of the current Expo build); iOS answers `NOT_AVAILABLE_ON_PLATFORM` / unavailable groups

**Project Type**: mobile app (Expo host + WebView running the shared React UI) with a shared core

**Performance Goals**: preview of a 20 × MP3 / 500 MB ZIP < 10 s (SC-001); import of the same < 2 min (SC-002); chapter auto-advance gap < 1 s (SC-005)

**Constraints**: memory independent of track size (streamed inflate in 64 KiB buffers; SC-003); no path or audio bytes over the WebView bridge except bounded directory / header / cover reads; host imports no `@core` (OD-1); boundaries R7, R8, R12, R13 unchanged; Desktop behaviour unchanged

**Scale/Scope**: `ZIP_IMPORT_LIMITS` unchanged (5 000 entries, 8 GB total, 2 GB per track, 16 MB central directory); ≤ 2 000 chapters per book (core `MAX_CHAPTERS`); ≤ 500 Notes per book

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it defines no gates. The project rules used
instead (CLAUDE.md):

| Rule | Status |
|---|---|
| Core platform-free (R1–R3): new parser takes a `RandomAccessSource`, no Node / DOM | Pass |
| Host imports no core (OD-1): host services validate with literal copies of limits, pointing at core | Pass |
| No path to the WebView; books copied into app storage; imported book never written | Pass |
| R7 / R8 / R12: no `.native` ↔ `.electron` imports; WebView bundle has no Desktop code | Pass |
| Desktop Main change approved in `source/scripts/desktop-main-changes.json` (zip-reader uses the core parser) | Required: add entry |
| Feature switch stays `false` in commits; gate test unchanged | Pass |

Post-design re-check: pass (no new violations; Complexity Tracking empty).

## Project Structure

### Documentation (this feature)

```text
specs/026-mobile-audiobook-zip-import/
├── plan.md  research.md  data-model.md  quickstart.md
├── contracts/
│   ├── bridge-zip-import.md        # phone `zipImport` group = DesktopApi['zipImport']
│   ├── host-zip-service.md         # `zip.*` host requests + native `ZipExtract` module
│   └── multi-track-playback.md     # audio token, `audio.open` with a chapter, getTracks, progress, Notes, remove
└── tasks.md                        # /speckit-tasks
```

### Source Code

```text
source/core/src/
├── zip/zip-directory.ts            # NEW bounded EOCD / ZIP64 / central-directory parser over RandomAccessSource (moved from Desktop zip-reader)
├── db/mobile/migrations/004_book_audio_chapters.sql   # NEW
└── db/audio/statements.ts          # + chapter insert / list / delete statements shared by both hosts

source/app/platforms/
├── audioElement.native.ts          # trackId accepted → `readmate-audio:{bookId}/{trackId}`
├── electron/zip-import/zip-reader.ts   # uses core parser; extraction unchanged
└── native/
    ├── bridge/zip-import.ts        # NEW `zipImport` group (sessions, preview, confirm → job)
    ├── bridge/audio.ts             # getTracks, get/saveBookmarks
    ├── bridge/native-audio-element.ts  # token with trackId, track commands
    ├── bridge/library.ts / overlay.ts  # removeAudiobook; trackId progress rule
    ├── stores/library-store.ts     # chapters write in ONE transaction, multi-track remove
    ├── host/zip-service.ts         # NEW `zip.*` (stage archive, readRange, probeEntry, extractEntries, cancel, sweep)
    ├── host/file-service.ts        # removeBook removes tracks/ too; startup sweep hook
    ├── host/audio-service.ts       # open with `trackFile`
    ├── modules/audio-player/android/…  # resolve books/{id}/tracks/{file}; checkpoint with trackId; next/prev track commands; probeFile
    ├── modules/zip-extract/        # NEW Expo module (Kotlin): inflate + CRC + SHA-256 per entry, cancellable; iOS stub
    └── tests/                      # zip-import bridge, zip-service, library-store chapters, audio token
```

**Structure Decision**: single repository layout of spec 009; new code goes into the existing core / bridge / host /
modules folders above. A separate Expo module (`zip-extract`) keeps ZIP code out of the audio player.

## Complexity Tracking

No violations.
