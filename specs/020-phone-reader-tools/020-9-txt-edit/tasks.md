---

description: "Task list for 020-9 — Edit a TXT book on the phone"
---

# Tasks: 020-9 — Edit a TXT book on the phone

**Input**: Design documents from `specs/020-phone-reader-tools/020-9-txt-edit/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/mobile-txt-edit.md](contracts/mobile-txt-edit.md), [contracts/phone-txt-edit-ui.md](contracts/phone-txt-edit-ui.md),
[quickstart.md](quickstart.md). 020-1 (Tools, active tool chip), 020-3 (Undo / Redo next to the chip), 020-5 (phone book
index) and spec 019 (TXT marks on the phone) are shipped.

**Tests**: the plan asks for them, written first; each must fail before its implementation:
- core (vitest): the edit-limit gate, the tools catalogue, the chrome reducer;
- Mobile (vitest): the host `txtCopies` service, the phone `txt` group, migration 003, book removal, the computer's
  `txt:commit` contract fixtures.

The phone UI has no test runner. It is checked by typecheck / lint, trial T1 and the device passes E1 / K1 in
quickstart.md.

**Organization**: the spec has ONE story (US1, P1). Phase 2 builds the shared pieces (constant, tool kind, layer,
strings, migration). US1 is delivered in four increments, each ending at a checkpoint:
- **A**: trial T1 → the phone's edit limit;
- **B**: storage (host `txtCopies.*`, overlay store, book removal);
- **C**: bridge (`txt.open` / `txt.commit` with revisions, index reset);
- **D**: UI (Edit tool, chip Undo / Redo, save line, Back, selection).

Device passes and docs close it (Phase 4).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task). **[Story]**: US1.
- Paths are from the repository root:
  - Phone reader = `source/app/screens/Reader/phone/`;
  - Mobile host = `source/app/platforms/native/`;
  - TXT store = `source/app/screens/Reader/logic/txtDocument/txtDocumentStore.ts`;
  - TXT renderer = `source/app/components/reader/renderers/txt/TxtRenderer.tsx`.
- Rules for every task:
  - The computer is unchanged (parent FR-017): no change to Main, IPC channels, `ipc/api-types.ts`, preload, the
    computer's strings or `TxtRenderer` behaviour on the computer. A shared file is touched only where a task says so,
    in a way the computer cannot observe.
  - The original book file `books/{bookId}/file` is never written (SC-010).
  - The RN host imports no core (OD-1): any bound copied from core is a literal with a comment naming its core source.
  - No new Mobile-only store: editing state stays in the TXT store and the chrome reducer.
  - New interface text in English AND Vietnamese (no "bạn", glossary `specs/012-app-ui-i18n/contracts/glossary.md`).

---

## Phase 1: Setup

- [X] T001 Run `npm run sdk:test`, `npm run mobile:test`, `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint`, `npm run check:desktop-baseline`, `npm run spike:txt:main`, `npm run spike:txt:store` and `npm run spike:reader:toolbar` from the repository root, and record the results in this task as the baseline (do not fix unrelated failures). Run the Mobile suite with the committed `source/app/platforms/native/ads/ads.config.json` (a local `enabled: true` makes `ads-config` / `app-config` fail; `git stash push -- <file>` … `git stash pop`). The three `spike:txt:*` / `spike:reader:toolbar` results are the reference that T046 compares against.
  - **Baseline (2026-12-08, HEAD `3569937` + the uncommitted working copy, before any 020-9 code)**:
    - ✅ `sdk:test` (126 files), `mobile:test` (34 files, with the committed `ads.config.json`), `mobile:typecheck:web`, `lint`.
    - ❌ `typecheck`: TS2322 in `platforms/electron/transcription/transcription-service.ts` (166 / 208 / 582) from the uncommitted transcription work — not 020-9.
    - ❌ `check:desktop-baseline` 3 of 25: "SDK test" (1 failure: `audiobook-zip-gate` — the local-only `audiobookZipImportEnabled: true` in `features.ts`), "Desktop typecheck" (the TS2322 above), "no new or removed migration" (031 of spec 020-5).
    - ❌ `spike:txt:main` and `spike:txt:store` do not start: `db-stub.mjs` builds the schema with `node:sqlite`, which has no FTS5, and migration 031 (020-5) needs it (`no such module: fts5`). Since 020-5 they give no reference; T046 must use them only if they are fixed first (e.g. re-launch with the app's Electron binary in `ELECTRON_RUN_AS_NODE` mode like `spike:search:index`) — otherwise the computer-unchanged check rests on `sdk:test`, typecheck and the build.
    - ❌ `spike:reader:toolbar`: expects the audiobook sidebar tab `transcript`, which is hidden while `audiobookTranscriptionEnabled` is `false` (committed value) — the spike is behind the flag, not 020-9; it stops at that assertion (`run-toolbar.mjs:256`).

---

## Phase 2: Foundational (blocks every increment)

### Tests first (must fail before their implementation)

- [X] T002 [P] Create `source/core/tests/config/phone-txt-edit-limit-gate.test.ts` (pattern: `source/core/tests/config/phone-multilingual-translation-gate.test.ts`):
  - `PHONE_TXT_EDIT_MAX_CHARS` (from `source/core/src/txt/txt-text.ts`) is a positive integer `≤ TXT_EDIT_MAX_CHARS` (400 000);
  - it equals 100 000 while the T1 row of `specs/020-phone-reader-tools/020-9-txt-edit/quickstart.md` § Results still reads `T1 (limit: ____ characters)`; once filled, it equals the number written in that row (read the file with `node:fs` relative to the test file).
- [X] T003 [P] Extend `source/core/tests/app-models/phone-reader-tools.test.ts`: tool `edit` has `kind: 'edit'`, `shippedOnPhone: true`, formats `['txt']`, group `navigate`, `hasOptions: false`; it is listed for a TXT book and never for EPUB / PDF / MD; picking it makes it the active tool (unlike kind `action`).
- [X] T004 [P] Extend `source/core/tests/app-models/phone-reader-chrome.test.ts`: `activeTool = 'edit'` opens the layer `txtEdit`; the innermost-first Back order closes `txtEdit` before leaving the book; setting the tool to none closes it; `open-book` resets both; while `edit` is active a page tap does not toggle the bars.

### Implementation

- [X] T005 [P] Add `export const PHONE_TXT_EDIT_MAX_CHARS = 100_000` to `source/core/src/txt/txt-text.ts`, with a comment: the phone's edit limit (FR-021b), set by trial T1, never above `TXT_EDIT_MAX_CHARS`; export it from the `txt` index if the module has one. Makes T002 pass.
- [X] T006 Add kind `edit` to `PhoneToolKind` in `source/core/src/app-models/phone-reader-tools.ts` (`'mark' | 'draw' | 'action' | 'mode' | 'edit'`) and change the `edit` entry to `tool('edit', 'navigate', ['txt'], 'edit', true)`. Document the kind next to the type: while active, the text box takes touches and the keyboard; no selection bar, no Mark text tool, no page-tap chrome toggle (research R6). Fix every exhaustive `switch` on `PhoneToolKind` that TypeScript then flags. Makes T003 pass.
- [X] T007 Add the layer `txtEdit` to `source/core/src/app-models/phone-reader-chrome.ts`: open while `activeTool === 'edit'`, closed when the tool is cleared or on `open-book`; place it in the Back order so it closes before the book is left; a page tap while `edit` is active does nothing to the bars. Makes T004 pass.
- [X] T008 [P] Add the strings of [contracts/phone-txt-edit-ui.md](contracts/phone-txt-edit-ui.md) §4 to `source/core/src/i18n/catalogue/en/reader-phone.ts` and `source/core/src/i18n/catalogue/vi/reader-phone.ts` under `edit`: `modeOn` ("Editing"), `modeOff` ("Reading"), `tooLong` ({limit} param, "This book is too long to edit on a phone (over {limit} characters)."), `notReady`, `close` ("Leave Edit"). Add the commit error messages the phone bridge needs that `reader.text.txt.*` does not already have (e.g. `writeFailed`, `noSpace`). Vietnamese follows the glossary, no "bạn"; run `npx vitest run tests/i18n` in `source/core`.
- [X] T009 [P] Create `source/core/src/db/mobile/migrations/003_txt_documents.sql`: the computer's `txt_documents` table (copy columns and checks from `source/app/platforms/electron/persistence/migrations/025_*.sql`): `book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE`, `revision INTEGER NOT NULL CHECK (revision >= 1)`, `content_sha256 TEXT NOT NULL`, `char_count INTEGER NOT NULL CHECK (char_count >= 0)`, `source_sha256 TEXT NULL`, `updated_at TEXT NOT NULL`. Register it in `source/app/platforms/native/db/migrate.ts` (import `?raw`, entry `{ name: '003_txt_documents.sql', sql }`) and add it to `source/scripts/check-sqlite-fts.mjs` only if that script lists every mobile migration.
- [X] T010 [P] In `source/core/src/db/txt/statements.ts` change only the "Desktop only" comment to "shared by both hosts" (no SQL change). In `source/core/src/db/library/statements.ts` add `deleteTxtDocumentOfBook(bookId)` → `DELETE FROM txt_documents WHERE book_id = ?` (next to `deleteNotesOfBook`).
- [X] T011 Update the migration expectations in `source/app/platforms/native/tests/stores.test.ts` (the lists `['001_baseline.sql', '002_book_index.sql']` gain `'003_txt_documents.sql'`) and add a test: migration 003 on a populated 002 database keeps books / notes / index rows and creates an empty `txt_documents`.

**Phase 2 notes (2026-12-08)**:
- T006: no exhaustive `switch` on `PhoneToolKind` existed; added `isEditTool()` (exported from `app-models/index.ts`) beside `isModeTool()`.
- T007: the reducer keeps the tool and its layer together after every event (`keepEditAndLayerTogether`): closing `txtEdit` or any layer below it leaves Edit; ✕ or another tool closes the layer; a `txtEdit` opened without the tool is dropped. A tap while `txtEdit` is the top layer only stamps `lastTapAt` (caret); a tap still closes a layer opened over Edit.
- T008: `reader.phone.edit.{modeOn, modeOff, tooLong, notReady, close, noSpace}`. The other commit errors reuse the computer's `main.txt.*` (`saveFailed`, `tooLargeToSave`, `changed`, `annotationMismatch`, `diskSaveFailed`, `foreignAnnotation`), so no `writeFailed` key was added.
- T009: the computer's 025 lives in `source/core/src/db/desktop/migrations/025_txt_documents.sql`; 003 copies it column for column (`FOREIGN KEY … ON DELETE CASCADE` as a table constraint, same as 025). `check-sqlite-fts.mjs` lists only the FTS migration, so it is unchanged.
- T011: also `tests/contract-conformance.test.ts` (`txt_documents` compared column for column with the computer's table and allowed in the Mobile schema) and `source/core/tests/db/library-statements.test.ts` (`deleteTxtDocumentOfBook`).
- Checks: `sdk:test` 127 files / 1727 ✅; `mobile:test` 32 of 34 files ✅ before the contract-conformance fix, then that file + `stores.test.ts` ✅ — the remaining failure is `import-audio` "cancel during the details reading" (flaky, known since 020-7); lint ✅; `mobile:typecheck:web` ✅; `typecheck`: only TS2305 / TS2339 in `platforms/electron/search/book-search-service.ts` from uncommitted search work in the working copy (not 020-9).

**Checkpoint**: `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck` green. The Tools sheet now offers Edit on TXT, but picking it does nothing useful yet (Phase 3 D wires it) — do not ship a build between T006 and T040.

---

## Phase 3: User Story 1 — Edit the text (Priority: P1) 🎯 MVP

**Goal**: on a TXT book the reader picks Edit, types, undoes / redoes, sees the save state, and leaves Edit for normal reading; edits are saved as the app's own copy with the marks they change, the original file stays byte-identical.

**Independent Test**: open a TXT, switch to Edit, change a line, leave and reopen: the change is there; the original file is byte-identical (quickstart E1 steps 1–7).

### Increment A — Trial T1: the phone's edit limit (FR-021b, SC-010a)

- [X] T012 [US1] Add an optional prop `backdropDeferMinChars?: number` to the TXT renderer `source/app/components/reader/renderers/txt/TxtRenderer.tsx`, defaulting to the existing `BACKDROP_DEFER_MIN_CHARS` (100 000) so the computer is unchanged (research R7). Used only by the trial and, if T1 needs it, by the phone surface (T034).
- [X] T013 [US1] Create `source/app/screens/Reader/phone/debug/TxtEditTrialPage.tsx` (pattern: `BookIndexTrialPage.tsx` / `TranslationTrialPage.tsx`): the real `TxtRenderer`, `editable`, with no-op `onEdit` that applies the edit to local state; "Generate" for 50 000 / 100 000 / 200 000 / 400 000 characters (Vietnamese + ASCII lines); "Run 30 inserts" at spread offsets, timing each from the `input` event to the second `requestAnimationFrame` after it, printing median and p95; a toggle "Backdrop deferral at 30 000" (passes `backdropDeferMinChars={30_000}`); device / WebView info line (`navigator.userAgent`). No book data, no bridge writes. Text on the page is non-interface trial text (`// i18n-ignore: trial page`).
- [X] T014 [US1] Register `/spike/txt-edit` in `source/app/App.tsx` behind `TRIALS` exactly like `/spike/book-index` (lazy import, `null` when trials are off), and add `/spike/txt-edit` to the trial list printed by `source/app/platforms/native/scripts/build-web.mjs`. `npm run check:build-split` must stay green (no trial page in a release build).
- [ ] T015 [US1] Device trial T1 (needs the trial phone): `npm run android:trial`, then follow quickstart § T1. Fill the T1 row of § Results (device, Android / WebView versions, the four medians / p95s, the chosen limit = largest size whose p95 ≤ 100 ms with no visible lag on Gboard). In the SAME commit set `PHONE_TXT_EDIT_MAX_CHARS` (T005) to that number; T002 then checks it. If 100 000 passes only with deferral at 30 000, note it — T034 passes that value on the phone.
  - **Increment A notes (2026-12-08)**: T012–T014 done. The trial page measures every `input` event of the text box (capture listener on its host) → second `requestAnimationFrame`, in two buckets (scripted `execCommand('insertText')` at 30 spread offsets / hand typing), median + p95 with ✓ when p95 ≤ 100 ms, a run history and "Copy results" (user agent included). Checks: lint ✅ on the three files; Desktop `build` ✅; `check:build-split` ✅; the Desktop bundle has no trace of the trial page; `typecheck` / `mobile:typecheck:web` only fail in `screens/Settings/logic/resetAppSettings.ts` (70, TS2322) from uncommitted work in the working copy (not 020-9). Not run in a browser here: the page is checked on the phone in T015.
  - T015 is open: it needs the trial phone (`npm run android:trial`, then `location.hash = '#/spike/txt-edit'` from `chrome://inspect`).

**Checkpoint A**: the limit is recorded and the gate test is green.

### Increment B — Storage: host `txtCopies.*`, overlay store, removal

#### Tests first

- [X] T016 [P] [US1] Create `source/app/platforms/native/tests/txt-copies-service.test.ts` against `createTxtCopies` on the fake host fs (`tests/fake-host.ts`, as `translation-models-service.test.ts` does), covering [contracts/mobile-txt-edit.md](contracts/mobile-txt-edit.md) §1:
  - refusals → `INVALID_ARGUMENT`: non-UUID `bookId`, `revision` 0 / negative / non-integer / unsafe, `keep` 0, non-string `text`, any path-like value;
  - `write` with no `books/{bookId}/file` → `NOT_FOUND`;
  - `write` returns `{ sha256, bytes }` equal to the SHA-256 / length of the UTF-8 bytes; the file is `books/{bookId}/edits/r{n}.txt`; no `.tmp` is left;
  - a failure while writing / moving (fake throws) leaves no `r{n}.txt` and no `.tmp`, and never touches an existing `r{m}.txt` (m ≠ n);
  - more than 4 MiB of UTF-8 (4 × 1024 × 1024) → `TOO_LARGE`; a fake "no space" error → `NO_SPACE`; other write errors → `WRITE_FAILED`;
  - `read` returns `{ text, sha256 }`; a missing file → `null`; invalid UTF-8 → `READ_FAILED`;
  - `prune({ bookId, keep: 3 })` removes every other `r*.txt` and `*.tmp` in `edits/` and returns `{ removed }`; `keep: null` removes all;
  - the original `books/{bookId}/file` is byte-identical after every case.
- [X] T017 [P] [US1] Extend `source/app/platforms/native/tests/remove-book.test.ts`: removing a TXT book that has a `txt_documents` row deletes the row (explicitly, with `foreign_keys` off) together with its notes; a book without a row still removes cleanly.

#### Implementation

- [X] T018 [US1] Create `source/app/platforms/native/host/txt-copies-service.ts` with `createTxtCopies(fs)` exposing `write`, `read`, `prune` per the contract §1 (pattern: `file-service.ts` for path building and `translation-models-file.ts` for atomic write + `writeBytesSync`): UUID / safe-integer validation; paths built only from `bookId` and `revision`; `write` = UTF-8 encode → size check (4 MiB literal, comment "host cap, data-model.md") → `edits/r{n}.txt.tmp` → remove any `r{n}.txt` → move → `sha256.ts` of the bytes; temp removed on any failure; error codes as listed. No core import. Makes T016 pass.
- [X] T019 [US1] Register the service as `txtCopies` in `source/app/platforms/native/host/host-runtime.ts` (`services` table: `write`, `read`, `prune`) and add its method names / argument shapes to `source/app/platforms/native/host/protocol.ts`. Update `specs/008-shared-core-architecture/contracts/host-services.md` with the three methods. Extend `tests/host-services.test.ts` if it enumerates the service table.
- [X] T020 [US1] Add `commitTxtRevision({ bookId, document?, upserts, deletedIds })` to `source/app/platforms/native/stores/overlay-store.ts`: builds ONE `sql.transaction` batch = `upsertTxtDocument` from `source/core/src/db/txt/statements.ts` (when `document` is given: `revision`, `contentSha256`, `charCount`, `sourceSha256` written once via `COALESCE`, `updatedAt`) + the existing TXT mark upserts + deletes used today by the marks-only commit. Keep the existing "note owned by another book / not a TXT mark → `invalid`" check before the batch.
- [X] T021 [US1] In `source/app/platforms/native/stores/library-store.ts` `removeBook`, add `deleteTxtDocumentOfBook(bookId)` (T010) to the statement batch next to `deleteNotesOfBook`. Makes T017 pass.

**Increment B notes (2026-12-08)**:
- T018: `host/txt-copies-service.ts` (`createTxtCopiesService`, `TXT_COPY_MAX_BYTES`); `isNoSpace` is now exported from `file-service.ts` and reused. The write goes through `HostFs.openWrite` (`writeBytesSync` on the device). `read` checks UTF-8 strictly by decoding and re-encoding (no reliance on `TextDecoder`'s `fatal` in the host's runtime).
- T019: registered as `txtCopies` in `host-runtime.ts` (every build, Expo Go included: it writes only app storage) and in `tests/fake-host.ts` (the real service over `MemoryFs`, for Increment C). `protocol.ts` lists no per-service methods, so it is unchanged; the three methods are in `specs/008-shared-core-architecture/contracts/host-services.md`. `host-services.test.ts` does not enumerate services.
- T020: `commitTxtRevision({ bookId, document?, upserts, deletedIds })`; `commitTxtAnnotations` (today's marks-only bridge call) now delegates to it. The revision values are checked like the table (revision ≥ 1, char_count ≥ 0) plus hex SHA-256s. Tests in `tests/stores.test.ts`: row + marks together, `source_sha256` kept, marks-only keeps the row, a failing transaction writes neither, bad values refused.
- Checks: `mobile:test` 33 of 36 files ✅ (509 / 512 tests) — the 3 failures are not 020-9: `ads-config` / `app-config` (the local `ads.config.json` with `enabled: true`) and `import-audio` "cancel during the details reading" (flaky); `mobile:typecheck` ✅, `mobile:typecheck:web` ✅, `mobile:lint` ✅.

**Checkpoint B**: `npm run mobile:test` green; nothing in the UI changed yet.

### Increment C — Bridge: `txt.open` / `txt.commit` with revisions, index reset

#### Tests first

- [x] T022 [P] [US1] Create `source/app/platforms/native/tests/txt-bridge.test.ts` (build on `txt-commit.test.ts`'s setup: node SQLite driver + fake host with `txtCopies`) for [contracts/mobile-txt-edit.md](contracts/mobile-txt-edit.md) §2:
  - no row → decoded original, `revision: 0`, `edited: false`;
  - row + copy whose SHA-256 = `content_sha256` → the copy's text, `revision: row.revision`, `edited: true`;
  - row + copy missing / hash differs / read fails → the original, `revision: row.revision`, notice `working_copy_lost`;
  - Windows-1252 original → notice `legacy_encoding`; never `source_changed`;
  - `editable` is `true` at exactly `PHONE_TXT_EDIT_MAX_CHARS` characters and `false` one above (import the core constant in the test).
- [x] T023 [P] [US1] In the same file, §3 of the contract:
  - text commit at revision 0 → `{ ok: true, revision: 1 }`, `r1.txt` written, row `revision 1` with `content_sha256` = the file's hash, `source_sha256` set; a second text commit → revision 2, `r1.txt` pruned, `source_sha256` unchanged;
  - marks-only commit at revision 3 → `{ ok: true, revision: 3 }`, no new file, row unchanged (spec 019's "revision must be 0" rule is gone);
  - no session / wrong `baseRevision` → `conflict`, nothing written;
  - an upsert whose offsets do not fit the NEW text, a bad id, > 20 000 upserts → `invalid`, nothing written;
  - `text` longer than `TXT_EDIT_MAX_CHARS` → `too_large`;
  - `txtCopies.write` fails → `write_failed`, no row change, no file;
  - the transaction fails (fake SQL throws) → `db_failed`, the new `r{n+1}.txt` is removed, row and marks unchanged, `r{n}.txt` still there;
  - after a text commit `bookIndexer.remove(bookId)` then `enqueue(bookId, …)` are called once; their failure does not fail the commit;
  - commits run one at a time through `ctx.writes.run` (two concurrent commits: the second sees the first's revision);
  - `errorMessage` values come from `getT()` (no English literal);
  - after `library.removeBook` the session is dropped (a commit → `conflict`).
- [x] T024 [P] [US1] Extend `source/app/platforms/native/tests/contract-conformance.test.ts` (or the test that runs `source/core/tests/contracts/` fixtures against the phone) so the computer's `txt:open` / `txt:commit` fixtures WITH text commits run against the phone group; remove any skip that limited the phone to marks-only.
- [x] T025 [P] [US1] Extend `source/app/platforms/native/tests/book-text-source.test.ts`: a TXT with a `txt_documents` row is indexed from its copy (the current text); without a row, from the original; a copy that fails its hash falls back to the original.

#### Implementation

- [x] T026 [US1] Rewrite `source/app/platforms/native/bridge/txt.ts` `open` per contract §2: read the row (`selectTxtDocument` from `db/txt/statements.ts`); row → `txtCopies.read(bookId, row.revision)` and compare SHA-256 with `content_sha256`, else the decoded original + notice `working_copy_lost`; `editable = text.length <= PHONE_TXT_EDIT_MAX_CHARS`; never `source_changed`; keep a per-book session `{ revision, text, sourceSha256 }` in bridge memory. Keep today's errors (`not_found`, `missing_file`, `too_large`, `read_failed`). Makes T022 pass.
- [x] T027 [US1] Rewrite `commit` in `source/app/platforms/native/bridge/txt.ts` per contract §3 steps 1–8, inside `ctx.writes.run`: shape check (as the computer: safe integer `baseRevision ≥ 0`, `upserts` ≤ 20 000, `deletedIds` ≤ 20 000, ids `[A-Za-z0-9_-]{1,128}`, optional `text` ≤ `TXT_EDIT_MAX_CHARS`); TXT book check; session CAS → `conflict`; validate every upsert against `nextText` with core's `validateUpsert` + the phone mark kinds → `invalid`; text changed → `txtCopies.write(bookId, rev + 1, nextText)` → `write_failed`; `overlay.commitTxtRevision` (T020) → on failure `txtCopies.prune(bookId, rev > 0 ? rev : null)` and `db_failed`; success → advance the session, `txtCopies.prune(bookId, rev + 1)`, index reset (T028); answer `{ ok: true, revision }`. Messages via `getT()` (`reader.text.txt.*` / `reader.phone.edit.*`). Makes T023 / T024 pass.
- [x] T028 [US1] In `source/app/platforms/native/bridge/book-index.ts`: the TXT `openSource` reads the current text (copy when a row exists and its hash matches, else the original), and export a `resetBookIndex(bookId)` = `indexer.remove(bookId)` then `indexer.enqueue(bookId, Date.now())`, called by T027 after a text commit (errors logged, not thrown). Makes T025 pass.
- [x] T029 [US1] Drop the book's TXT session when the book is removed: in the phone `library.removeBook` bridge path (`source/app/platforms/native/bridge/` library group) call the `txt` group's `forget(bookId)`. Supersede `specs/019-mobile-reader-redesign/contracts/mobile-txt-commit.md` with a note at its top pointing to `specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md`.

Increment C notes (done):
- Sessions live in `BridgeContext.txtSessions` (one map per page load) rather than behind a `forget()` on the `txt` group, whose type is the computer's `Window['api']['txt']`; `library.removeBook` deletes the book's entry. Same effect as T029 asks.
- `readTxtEditedCopy` (`bridge/txt.ts`) is the one "copy when intact, else nothing" rule, used by `txt.open` and by the indexer's `openMobileBookTextSource` (`bridge/book-index.ts`), so search / word count index the text the reader shows. `resetBookIndex` is exported there.
- The row's `content_sha256` is the host's hash of the bytes it wrote (`txtCopies.write`), so the WebView never hashes; it equals the computer's `sha256(text)` (UTF-8).
- T024: `source/core/tests/contracts/` has no `txt:commit` text fixtures; the phone's text commit is pinned against `txt-underline.json` (note row) plus the `txt_documents` columns in `contract-conformance.test.ts`. `txt-commit.test.ts` and `bridge.test.ts` were updated (open before commit; text no longer refused; `editable: true`).
- Checks: `mobile:test` 34/37 files. The failures are `ads-config` / `app-config`, which come from the user's local ads config, not from 020-9, and `bridge.test.ts` has been fixed since. `mobile:typecheck`, `mobile:typecheck:web`, `mobile:lint`, `sdk:test` (130 files) and `check:boundaries` are green.

**Checkpoint C**: `npm run mobile:test` green; a TXT opened on the phone reports `editable` by the phone limit, and a text commit from the store would be saved — the UI still renders read-only.

### Increment D — UI: Edit tool, chip, save line, Back, selection

- [x] T030 [P] [US1] Add an `edit` icon (pencil) to `source/app/screens/Reader/phone/components/MobileReaderIcons.tsx` and its entry (label key `reader.chrome.tools.edit`, icon) in `source/app/screens/Reader/phone/components/phoneToolMeta.ts`.
- [x] T031 [P] [US1] Create `source/app/screens/Reader/phone/components/MobileTxtSaveLine.tsx`: one line under the chip reading the TXT store's save state with the computer's rule ("Saved" only after a successful commit with nothing left to save): `reader.tools.txtSave.saved` / `dirty` / `saving`, or `failed` / `failedWithReason` + a Retry button (`common.actions.retry`, ≥ 44 pt hit area, calls the store's retry / `flush()`); `role="status"` normally, `role="alert"` when it turns to the error state. Reuse the selector the computer's `TxtSaveStatus` uses (do not change `TxtSaveStatus`).
- [x] T032 [US1] In `source/app/screens/Reader/phone/components/MobileActiveToolChip.tsx`, for `activeTool === 'edit'`: show "Edit" + ✕ (`reader.phone.edit.close`), then `UndoRedoButtons` fed by the TXT store (`canUndoTxt` / `canRedoTxt`, `undo` / `redo` from `txtDocumentStore.ts`; buttons never take focus so the keyboard stays open, disabled when nothing to undo / redo), and `MobileTxtSaveLine` (T031) under it. No options sheet for Edit (long-press does nothing).
- [x] T033 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx`, TXT branch, tool availability: `edit` is `ready` when the store's document is loaded and `editable`; `unavailable` with reason `reader.phone.edit.tooLong` ({limit} = `PHONE_TXT_EDIT_MAX_CHARS`, formatted with `getFormat()`) when longer; `unavailable` with `reader.phone.edit.notReady` while loading or after a load error. `MobileToolFixDialog` shows the reason (no `fix`).
- [x] T034 [US1] In the same file, while `activeTool === 'edit'`, render `TxtRenderer` with `editable={txt.editable}` and pass the computer's edit callbacks from `useReaderTxt` (`onEdit`, `onUndo`, `onRedo`, `caretRequest`), `markupTool={null}`, `onSaveShortcut` NOT passed, and `onSelectionChange` NOT passed (no selection bar, no one-step marking — FR-021d); a tap on a marked word places the caret (no mark sheet). Outside Edit keep `editable={false}` and today's props unchanged. If T015 recorded a deferral threshold, pass `backdropDeferMinChars` with it.
- [x] T035 [US1] Entering Edit (tool picked): focus the text box with the caret at the first visible line (through `TxtRendererApi`, `preventScroll`), let the keyboard open, announce `reader.phone.edit.modeOn` through the surface's live region.
- [x] T036 [US1] Leaving Edit (✕ on the chip, or the `txtEdit` layer closed by Back with the keyboard closed — FR-021f) in `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: register the layer with `useBackClose` while `activeTool === 'edit'`; the handler blurs the text box, calls `txt.flush()` at once (not awaited before the UI changes; a failure stays in the store), sets the tool to none and announces `reader.phone.edit.modeOff`. A second Back leaves the book as today. Back with the keyboard open is the system's (closes the keyboard, Edit stays).
- [x] T037 [US1] Check the flush paths of `useReaderTxt` on the phone (contract §3): leaving the book (`leave()` in cleanup), the app going to the background (phone `lifecycle: background` → the session flush handlers), `blur` / `visibilitychange`. Add the background → `txt.flush()` hook only if it is not already registered for TXT on the phone; do not change the computer's path.
- [ ] T038 [US1] Selection menu while editing (research R8): on the device (or Chrome DevTools remote), verify Android's floating toolbar (Cut / Copy / Paste / Select all) appears on a selection in Edit. If `TxtRenderer`'s `contextmenu` handling cancels it, skip `preventDefault` in `TxtRenderer.tsx` only when edit callbacks are set and no markup tool is armed (no effect on the computer, which has no touch toolbar); record the outcome in this task.
- [ ] T039 [US1] Keyboard (research R10): check the caret stays visible above the keyboard while typing at the end of a long line and near the bottom of the screen; only if it is hidden, give the TXT scroller bottom padding from `useKeyboardOverlap` while Edit is active. Chip, Undo / Redo and the save line stay at the top, never covered.
- [x] T040 [US1] Run `npm run typecheck`, `npm run mobile:typecheck:web`, `npm run lint` (incl. `readmate/no-ui-literals` on the new `.tsx`), `npm run check:boundaries`, `npm run check:platform-adapters`, `npm run build`, `npm run check:build-split`; fix what fails in 020-9 files.

Increment D notes (T030 – T037, T040 done; T038 / T039 wait for the device):
- T030: the pencil icon `edit` already existed in `MobileReaderIcons.tsx`, and the label `reader.chrome.tools.edit` was already in `TOOL_LABEL`. Only the `toolIcon('edit')` case was added.
- T031 / T032: `MobileTxtSaveLine` follows the computer's rule with its own labels and does not touch `TxtSaveStatus`. Its Retry and the chip's Undo / Redo never take focus. The chip becomes a column: the pill, then the save line. For Edit, ✕ is labelled `reader.phone.edit.close`. `ActiveToolAnnouncer` says `reader.phone.edit.modeOn` / `modeOff`; the "off" line is said only right after leaving Edit. This covers the announcements in T035 / T036.
- T033 / T034: the surface reports `availability.edit` (`notReady` / `tooLong` with `{limit}` from `useFormat().number`) and exposes `surface.txtEdit` (store history, save state, `begin`, `end`).
  - While editing, `TxtRenderer` gets `editable`, `caretRequest`, `onEdit` / `onUndo` / `onRedo` and `nativeEditMenu`.
  - It gets no `onSelectionChange`; a tap on a mark only dismisses the annotation UI.
  - `backdropDeferMinChars` is not passed: T015 has no number yet.
- T035 / T036: new `TxtRendererApi.focusAtTop()` / `blur()`.
  - `MobileReaderScreen` calls `begin` / `end` from a layout effect on `activeTool === 'edit'`. That covers ✕ (`clearTool`) and Back: `useBackClose` closes the `txtEdit` layer, and the reducer drops the tool with it.
  - `end` blurs and calls `flush()` without awaiting it.
  - `covered` ignores `txtEdit`, so the chip stays visible while editing.
- T037: nothing to add. On the phone, `useReaderTxt` already registers a session flush handler. `SessionFlushBridge` (mounted in `App.tsx` on both hosts) runs it when the bridge gets `lifecycle: background`. `blur` / `pagehide` / `visibilitychange` and `leave()` are also wired.
- T038 (prepared, device check open): `TxtRenderer` has a new prop `nativeEditMenu`. When it is set and no markup tool is armed, the `contextmenu` event is not cancelled and no app menu opens. The phone sets it only while editing; the computer never passes it. Whether Android's floating toolbar actually appears is still to be checked on the device (T041).
- T039 (open): no padding was added. It is added only if the device shows the caret hidden behind the keyboard.
- T040: lint, `mobile:typecheck:web`, `check:boundaries`, `check:platform-adapters`, `build`, `build:web` and `check:build-split` are green. `mobile:test` has 36 / 38 files green; the 2 failures are `ads-config` / `app-config`, which come from the user's local ads config. `typecheck` fails only in another session's uncommitted test files (`connectivity-notice.test.ts`, `import-queue-offline.test.ts`), not in 020-9 files.

**Checkpoint D (MVP)**: on a phone build, Tools → Edit on a TXT edits and saves; Back / ✕ return to reading; the original file is untouched.

---

## Phase 4: Device passes, docs and polish

- [ ] T041 Device pass E1 (quickstart § E1, steps 1–12) on the trial phone with `npm run android`; record the result in § Results. Any failure → a fix task here before T046.
- [ ] T042 Device pass K1 (quickstart § K1) on Gboard (and Samsung Keyboard if at hand): Telex mid-word, backspace across a line break, a prediction tap, a 2 000-character paste; the caret never jumps after a save. Record in § Results.
- [ ] T043 [P] Update `specs/008-shared-core-architecture/contracts/phone-ui.md`: Edit as an active tool of kind `edit`, layer `txtEdit`, no new Mobile-only store (state in `txtDocumentStore`).
- [ ] T044 [P] Add a section "TXT editing (spec 020-9)" to `docs/implementation_plan/phone_reader.md`: storage (`books/{id}/edits/r{n}.txt`, host `txtCopies.*`, mobile migration 003), commit order (copy → one transaction → prune → index reset), the phone limit and its gate, the UI (chip Undo / Redo, save line, Back), and the differences from the computer (research R11).
- [ ] T045 [P] Update `CLAUDE.md`: in the "Mobile app" section add the 020-9 bullet (Edit tool, `txtCopies.*`, migration 003, `PHONE_TXT_EDIT_MAX_CHARS` gate, rules not to "simplify": copy BEFORE the transaction, CAS in the bridge inside `ctx.writes.run`, the phone never relies on cascades); in "Commands" add `/spike/txt-edit` to the `android:trial` trial pages.
- [ ] T046 Final gate: `npm run check` green, and `npm run spike:txt:main`, `npm run spike:txt:store`, `npm run spike:reader:toolbar` give the same results as the T001 baseline (the computer unchanged, FR-017). The T001 baseline has failures unrelated to 020-9 (see T001): compare failure by failure, and a check that already failed must fail the same way, not newly.

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (T001)**: none.
- **Phase 2 (T002 – T011)**: after T001. Blocks Phase 3. Tests T002 – T004 before T005 – T007.
- **Increment A (T012 – T015)**: after Phase 2. T015 needs the trial phone; B and C may proceed meanwhile with the default 100 000 (the gate test keeps it consistent).
- **Increment B (T016 – T021)**: after Phase 2 (T009, T010).
- **Increment C (T022 – T029)**: after B (the bridge calls `txtCopies` and `commitTxtRevision`).
- **Increment D (T030 – T040)**: after C (the UI relies on `editable` and text commits). T034 also uses T012 / T015's threshold if one was recorded.
- **Phase 4 (T041 – T046)**: after D; T041 / T042 need the device.

### Within increments

- T016 / T017 before T018 – T021; T022 – T025 before T026 – T028.
- T018 → T019 (register after the service exists). T020 before T027. T026 before T027 (same file).
- T031 before T032; T032 – T036 touch the chip / surface / screen in that order (T033, T034, T035 share `useReadingSurface.tsx`: sequential).

## Parallel Opportunities

- Phase 2: T002, T003, T004 together; then T005, T008, T009, T010 together (different files); T006 and T007 after their tests.
- Increment A can run alongside Increment B (different files) — only T015 waits on the device.
- Increment B: T016 and T017 together; T018 and T020 / T021 in parallel (host vs stores).
- Increment C: T022 – T025 together (T022 / T023 are one file: write them as one change if done by one person).
- Increment D: T030 and T031 together.
- Phase 4: T043, T044, T045 together.

### Parallel example: Increment B

```text
Task: "T016 Create tests/txt-copies-service.test.ts"
Task: "T017 Extend tests/remove-book.test.ts for the txt_documents row"
# then
Task: "T018 Create host/txt-copies-service.ts"
Task: "T020 Add commitTxtRevision to stores/overlay-store.ts"
Task: "T021 Delete the txt_documents row in stores/library-store.ts removeBook"
```

## Implementation Strategy

### MVP (the whole story)

The spec has one story, so the MVP is US1 complete: Phase 1 → Phase 2 → increments A – D → E1 / K1.

1. Phases 1–2: the constant, tool kind, layer, strings, migration (Edit visible but inert — no release build in between).
2. A: measure T1 early so the limit is real before the UI is built on it.
3. B → C: storage and bridge, fully covered by the Mobile suite before any UI.
4. D: wire the UI; Checkpoint D is the first build to hand to a tester.
5. Phase 4: device passes, docs, final gate.

### Risks to watch

- T038: the renderer's `contextmenu` handling may hide Android's editing toolbar.
- T015: if 100 000 characters lag even with deferral, the limit goes down (the gate test follows the recorded number).
- T037: a flush on background must finish before the OS stops the WebView (E1 step 8 is the check).

## Notes

- [P] = different files, no dependency on an unfinished task. [US1] = the only story.
- Commit and push after each finished task or logical group (project rule).
- Mark a task `[X]` only when its own checks pass; record device results in quickstart § Results.
