# Tasks: Audiobook ZIP import on the phone

**Input**: Design documents from `specs/026-mobile-audiobook-zip-import/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: Included — the task asked for tests in `source/app/platforms/native/tests` and core `source/core/tests`; Desktop spikes must stay green.

**Paths**: `core/` = `source/core/`, `native/` = `source/app/platforms/native/`, `kt/` = `native/modules/audio-player/android/src/main/java/expo/modules/readmate/audioplayer/`.

**Feature switch**: `features.audiobookZipImportEnabled` stays `false` in every commit; turn it on locally for device runs.

## Phase 1: Setup

- [x] T001 (Android only; iOS reports the module missing → `import_not_available`) Create the Expo module skeleton `native/modules/zip-extract/` (`expo-module.config.json`, `index.ts` typed API, `android/build.gradle`, Kotlin `ZipExtractModule.kt` stub, iOS stub rejecting `NOT_AVAILABLE_ON_PLATFORM`) following `native/modules/local-server/` layout so autolinking (`expo.autolinking.nativeModulesDir`) picks it up
- [x] T002 [P] Add fixture builders for test ZIPs (stored + deflated entries, `../x.mp3`, absolute path, case duplicates, too many entries, ZIP64) in `core/tests/zip/fixtures.ts`, reusing the generators of `source/app/platforms/electron/spikes` `spike:audio:zip` where they exist

## Phase 2: Foundational (blocks every story)

- [x] T003 Move EOCD / ZIP64 / central-directory parsing from `source/app/platforms/electron/zip-import/zip-reader.ts` into `core/src/zip/zip-directory.ts` as `readZipDirectory(source: RandomAccessSource): Promise<ZipDirectory>` with `ZipFormatError` codes and `ZipEntryRecord` unchanged; export from `core/src/index.ts` (no Node / DOM globals, R1–R3)
- [x] T004 [P] Core tests for the parser on every T002 fixture (same codes as Desktop: `invalid_zip`, `unsafe_path`, `path_too_deep`, `duplicate_path`, `too_many_entries`, `too_large`) in `core/tests/zip/zip-directory.test.ts`
- [x] T005 Make Desktop `zip-reader.ts` call the core parser over a `fs` `RandomAccessSource` (extraction unchanged); add the file to `source/scripts/desktop-main-changes.json` with the reason; run `npm run spike:audio:zip`, `spike:audio:zip-import`, `spike:audio:zip-store` (must stay green, SC-007)
- [x] T006 Add `core/src/db/mobile/migrations/004_book_audio_chapters.sql` — same table as Desktop 028: `file_name` "CHECK (file_name <> '' AND instr(file_name, '/') = 0 AND instr(file_name, char(92)) = 0 AND file_name NOT IN ('.', '..'))", `file_format` "IN ('mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'opus')", `duration_seconds` "NULL OR > 0", `ON DELETE CASCADE`, UNIQUE (`book_id`,`position`) and (`book_id`,`file_name`), index on (`book_id`,`position`); register it in the Mobile migration list in `native/db/migrate.ts`
- [x] T007 Add shared statements `insertAudioChapter`, `listAudioChapters`, `selectChapterFile(bookId, chapterId)` to `core/src/db/audio/statements.ts`; core test on a migrated in-memory schema in `core/tests/db/audio-chapters.test.ts`
- [x] T008 [P] Mobile store test: migration 004 applies on a populated 003 database and existing books are unaffected, in `native/tests/db-migration-004.test.ts`

- [x] T008a Go through every user of `bookFilePath` / `books/{id}/file` and make it handle multi-chapter books: `native/stores/library-store.ts` file_path check (also accept `books/{id}/tracks/{chapter-0 file name}`, only with chapter rows in the same transaction); `native/bridge/audio.ts` `getChapters` → `[]` for a multi-chapter book; audiobook preflight in `openBookContent` checks chapter 0; `native/bridge/import-audio.ts`, cover source and the book indexer skip multi-chapter books; `modules/local-server` `LoopbackServer` does not serve them; `kt/AudioPlayerController.kt` + `closeIfBook` work on one. Tests in `native/tests/multi-chapter-paths.test.ts`

**Checkpoint**: parser shared, schema ready, existing phone code safe for multi-chapter books.

## Phase 3: User Story 1 — Listen to a multi-chapter audiobook on the phone (P1) 🎯 MVP

**Goal**: multi-chapter books play chapter by chapter with auto-advance, previous / next, resume per chapter.
**Independent test**: quickstart A-1, A-2 on a dev-seeded 3-chapter book.

- [x] T009 [P] [US1] Tests: `audioSource(bookId, trackId)` token `readmate-audio:{bookId}/{trackId}` and invalid ids, in `native/tests/audio-element-token.test.ts`
- [x] T010 [P] [US1] Tests: host `audio.open` accepts `trackFile` only matching `^[0-9]{1,4}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$`, refuses paths; `setSessionInfo.trackNav`; `trackCommand` event passthrough — in `native/tests/audio-service.test.ts`
- [x] T011 [P] [US1] Tests: `audio.getTracks` order by `position`, `[]` for single-file; `overlay.saveAudioProgress` refuses multi-chapter without own `trackId` and single-file with one; a `trackFile` of a missing chapter → `audio.open` `NOT_FOUND`, the element reports `error`, and the store stays usable (previous / next chapter still work) — in `native/tests/audio-tracks-bridge.test.ts`
- [x] T012 [US1] `native/host/audio-service.ts`: optional `trackFile` in `AudioOpenArgs` (validated basename), `trackNav { hasPrevious, hasNext }` in session info, forward native `trackCommand` events
- [x] T013 [US1] Kotlin `kt/AudioPlayerModule.kt` + `kt/AudioPlayerService.kt`: resolve `{filesDir}/books/{bookId}/tracks/{trackFile}` (exists, regular file, canonical path inside the folder, else `NOT_FOUND`); single-file `books/{id}/file` unchanged
- [x] T014 [US1] Kotlin `kt/AudioPlayerService.kt`: advertise next / previous media commands from `trackNav`, emit `trackCommand` instead of seeking when pressed
- [x] T015 [US1] Kotlin `kt/CheckpointWriter.kt` + `takeCheckpoints` in `kt/AudioPlayerModule.kt`: optional `trackId` in checkpoint entries; `native/modules/audio-player/index.ts` types
- [x] T016 [US1] `source/app/platforms/audioElement.native.ts`: accept `trackId`; `native/bridge/native-audio-element.ts`: parse `{bookId}/{trackId}`, look up `file_name` via `selectChapterFile` through the host SQL driver, send `trackFile`; map `trackCommand` to the store's previous / next actions; push `trackNav`
- [x] T017 [US1] `native/bridge/audio.ts`: `getTracks` from `listAudioChapters` (`{ id, title, durationSeconds|null }`)
- [x] T018 [US1] `native/bridge/overlay.ts` + `native/stores/overlay-store.ts`: progress via core `audioProgressPatch` with Desktop's trackId rule; checkpoint replay goes through the same rule (note 2026-12-11: the WebView does not consume `takeCheckpoints` yet — spec 022 left it unwired; the native entry now carries `trackFile`, mapped back to a chapter id when replay is wired)
- [ ] T019 [US1] Dev seed (development builds only, behind `__DEV__`) creating a 3-chapter book from bundled test MP3s for quickstart A-1, in `native/host/dev-seed-audiobook.ts`
- [ ] T020 [US1] Device run quickstart A-1, A-2 (incl. auto-advance gap < 1 s, resume after kill; delete one chapter's file with `adb shell run-as`, open it → error shown, next chapter plays); record results in `specs/026-mobile-audiobook-zip-import/device-results.md`

**Checkpoint**: multi-chapter playback works on Android.

## Phase 4: User Story 2 — Preview an audiobook ZIP on the phone (P2)

**Goal**: same preview as Desktop; nothing left after cancel.
**Independent test**: quickstart B-1, B-2.

- [x] T021 [P] [US2] Tests for host `zip.*` staging / readRange / probeEntry / discard on the in-memory `HostFs` + fake `ZipExtract` / probe ports (UUID ids, ≤ 1 MiB ranges, free-space refusal `NO_SPACE`) in `native/tests/zip-service.test.ts`
- [x] T022 [P] [US2] Tests for the bridge group: preview from fixtures matches Desktop (order 1, 2, 10; junk / text ignored; cover ranked; warnings), malicious fixtures refused with Desktop codes, session expiry (30 min, max 4), `coverPreview` ≤ 2 MiB, `discard` removes the copy — in `native/tests/zip-import-bridge.test.ts`
- [x] T023 [US2] Kotlin `ZipExtractModule.kt`: `extractEntry(archiveRel, entry, destRel, maxBytes, cancelId)` — local-header check, stored / deflate via `Inflater` in 64 KiB buffers, byte count on actual output, CRC-32, SHA-256 while writing, background queue, cancel token, relative paths confined to `zip-import/` and `books/`; errors `INTEGRITY`, `NO_SPACE`, `CANCELLED`, `PATH_DENIED`
- [x] T024 [US2] Kotlin `kt/AudioProbe.kt` + module: `probeFile(rel)` (container + decodable audio track + duration) for files under `zip-import/`
- [x] T025 [US2] `native/host/zip-service.ts`: `zip.available`, `stageArchive { pickId }` (free-space check on ZIP size, native copy to `zip-import/{sessionId}/archive.zip`), `readRange`, `probeEntry` (prefix ≤ 4 MiB, whole for m4a / m4b, delete after), `cancel`, `discard`; literal copies of `ZIP_IMPORT_LIMITS` with a pointer to core; register in `native/host/rpc.ts` / `host-runtime.ts`
- [x] T026 [US2] `native/bridge/zip-import.ts`: `pick`, `inspectPicked`, `coverPreview`, `discard`, `cancelInspect`, `onInspecting` — inspection with core `readZipDirectory` over a `zip.readRange` `RandomAccessSource`, `classifyEntry`, `compareArchivePaths`, `orderWarnings`, `rankCoverCandidates`, `sniff` of cover bytes, messages via `getT()`
- [x] T027 [US2] `native/bridge/import.ts`: "Add file" also offers `.zip` while the switch is on. Implemented as Desktop does (same contract, the shared `useLibraryImport` decides): a ZIP picked ALONE is held for `inspectPicked` and opens the preview; a ZIP picked with other files is released and shown as `kind: 'zip'` (the shared UI shows Desktop's "pick it alone" toast) while the other files import. (2026-12-11: replaces the earlier "one preview per ZIP in pick order" wording — the shared UI has no such queue.) Tests in `native/tests/zip-import-preview.test.ts`
- [x] T028 [US2] `native/bridge/index.ts`: wire `zipImport` (and `zipImport` picker filter) only when `features.audiobookZipImportEnabled` and `zip.available`; else keep `unavailableGroup`
- [ ] T029 [US2] Device run quickstart B-1, B-2; record in `device-results.md`

## Phase 5: User Story 3 — Import the ZIP as one audiobook (P2)

**Goal**: one multi-chapter book, background job, clean failure.
**Independent test**: quickstart C-1 … C-5 (depends on US1 to play the result).

- [x] T030 [P] [US3] Tests: confirm re-validation (`session_expired`, `invalid_selection`, `archive_changed` when the copy's size or an entry differs), free-space `insufficient_space`, cancel during extraction leaves no folder / row, duplicate → `duplicate` + `bookId`, one-track path, title = ZIP name without extension, rollback on DB failure — in `native/tests/zip-import-confirm.test.ts`
- [x] T031 [P] [US3] Tests: library store writes `books` row + all chapter rows in ONE transaction (`sha256` = `audiobookParentSha256(ordered chapter sha256s)`, `file_path` = chapter 0, `file_format` = chapter 0's), rollback on unique violation — in `native/tests/library-store-chapters.test.ts`
- [x] T032 [US3] `native/host/zip-service.ts`: add the `zipProgress { sessionId, done, total, name? }` event to `HostEventName` in `native/host/protocol.ts`; `extractEntries` (check `availableBytes() ≥ Σ selected entry sizes + 1 MiB` BEFORE writing `.partial`, else `NO_SPACE`; write `books/{bookId}/.partial` first, file names `{pos}-{id8}.{ext}` per Desktop `safeTrackFileName`, `zipProgress` events), `extractToStaging`, `finishBook`, `abortBook`
- [x] T033 [US3] `native/stores/library-store.ts`: `persistImportedAudiobook(book, chapters)` in one host SQL transaction using T007 statements
- [x] T034 [US3] `native/bridge/zip-import.ts`: `confirm` (re-validate per data-model, one track → `extractToStaging` then the ordinary phone import from `files.hashStaged`; ≥ 2 → extract → cover (R11: read ≤ 10 MiB, draw PNG, `files.writeCover`; else first chapter's picture) → transaction → `finishBook` → `discard`), `cancelImport`, `onProgress` (subscribe to `zipProgress` via `client.onEvent`, unsubscribe when the job ends), title = ZIP name without extension (FR-020), error mapping per `contracts/bridge-zip-import.md` (`NO_SPACE` → `insufficient_space`)
- [x] T035 [US3] Confirm the shared `zipImportStore` job panel works unchanged on the phone layout (progress, Cancel, "Open audiobook"); fix only phone CSS if needed in `source/app/styles/phone.css`
- [ ] T036 [US3] Device run quickstart C-1 … C-5 (incl. memory flat on `big.zip`, SC-001 / SC-002 / SC-003); record in `device-results.md`

## Phase 6: User Story 4 — Notes and removal (P3)

**Goal**: Notes for every phone audiobook; remove multi-chapter books; start-up sweep.
**Independent test**: quickstart D-1, D-2, C-3.

- [x] T037 [P] [US4] Tests: Notes rules (multi-chapter save refused whole unless every Note names a chapter of that book and ≤ 500 entries; foreign / missing `trackId` kept but not returned; single-file refuses `trackId`, silent truncation) in `native/tests/audio-notes.test.ts`
- [x] T038 [P] [US4] Tests: `removeAudiobook` (session closed, rows + chapters + cover + folder gone; `removeBook` refuses a multi-chapter book) and `zip.sweep` (`zip-import/` cleared, `.partial` folders without a row removed, count returned) in `native/tests/remove-and-sweep.test.ts`
- [x] T039 [US4] `native/bridge/audio.ts` + `native/stores/overlay-store.ts`: `getBookmarks` / `saveBookmarks` with Desktop `SqliteAudioStore` rules using `patchAudioBookmarks` / `selectChapterIdsOfBook`
- [x] T040 [US4] `native/bridge/library.ts` + `native/host/file-service.ts`: `removeAudiobook`; `removeBook` refuses multi-chapter; `removeBook` folder removal covers `tracks/`
- [x] T041 [US4] `native/host/zip-service.ts` `sweep` + start-up call before the bridge serves `zipImport` (in `native/host/host-runtime.ts`); bridge shows one "An audiobook import did not finish" notice with "Import again" through `importQueueStore` (catalogue keys in `core/src/i18n/catalogue/{en,vi}/`, glossary rules)
- [ ] T042 [US4] Device run quickstart D-1, D-2, D-3 (background chapter gap); record in `device-results.md`

### Notes 2026-12-11 (US3 / US4 as built)

- Chapter titles are the file names without extension (the phone reads no ID3 tags at import); Desktop prefers the tag title.
- No "first chapter's embedded picture" cover fallback for multi-chapter books yet (Desktop has one); the chosen ZIP cover works.
- Each chapter is played by the probe player once unpacked (a track that no longer plays → `invalid_track`); durations come from it.
- T035: the shared job panel is unchanged; not yet looked at on a phone (part of T036).
- T041: the notice is an app toast on the phone Library hub (`useInterruptedZipImportNotice`), counted by `files.sweep`.
- `removeAudiobook` also ends the native player's session for that book (`audio.closeIfBook`, new host request).

## Phase 7: Polish & cross-cutting

- [ ] T043 [P] Update CLAUDE.md "Mobile app" + "Audiobook ZIP import" sections and `docs/implementation_plan/audiobook_zip_import_preview.md` with the phone path
- [ ] T044 [P] Update `specs/008-shared-core-architecture/contracts/mobile-bridge.md` and `host-services.md` (`zipImport`, `zip.*`, `audio` additions)
- [ ] T045 Run `npm run check` (incl. `mobile:test`, `mobile:typecheck`, `mobile:typecheck:web`, `check:boundaries`, `check:build-split`, `check:desktop-baseline`); confirm the feature switch is `false` in the diff

## Dependencies

- Phase 1 → Phase 2 → stories. US1 (Phase 3) and US2 (Phase 4) can run in parallel after Phase 2.
- US3 needs US2 (sessions, extraction module) and US1 (to play the result).
- US4 Notes need US1; removal / sweep need US3.
- Kotlin tasks T013–T015 and T023–T024 touch different files and can run in parallel with their TS counterparts.

## Parallel examples

- US1: T009, T010, T011 together; then T012 ∥ T013–T015 (TS host vs Kotlin).
- US2: T021 ∥ T022; T023 ∥ T024 ∥ T025.
- US3: T030 ∥ T031.
- US4: T037 ∥ T038.

## Implementation strategy

1. MVP = Phase 1 + 2 + US1: multi-chapter playback on the phone (testable with the dev seed).
2. Add US2 (preview, no writes) → US3 (import) → the user's goal is met.
3. US4 for parity, then Polish. Commit each phase with the switch off.
