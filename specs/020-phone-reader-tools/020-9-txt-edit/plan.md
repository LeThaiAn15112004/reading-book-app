# Implementation Plan: 020-9 — Edit a TXT book on the phone

**Branch**: `020-9-txt-edit` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-07 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md)
(Tools, active tool chip), 020-3 (Undo / Redo next to the chip), 020-5 (phone book index), spec 019 (TXT marks on the
phone, `mobile-txt-commit` contract) | **Reference**: the computer's TXT reader
([docs/implementation_plan/txt_reader.md](../../../docs/implementation_plan/txt_reader.md))

**Input**: Feature specification from `specs/020-phone-reader-tools/020-9-txt-edit/spec.md`

## Summary

The phone gets the computer's TXT editing:
- the same textarea surface (`TxtRenderer`);
- the same document store, edit rule and undo / redo (`txtDocumentStore`, core `txt/`);
- the same commit shape (`txt.commit` with `text`).

What is new is only what the computer does in Main, rebuilt on the phone's own layers (research R1 – R5):
- the edited copy is a host-written file `books/{bookId}/edits/r{n}.txt`, written atomically by a new host service
  `txtCopies.*`;
- a mobile migration adds the computer's `txt_documents` table;
- the phone `txt` bridge group keeps an open session, accepts text, and writes the copy first. It then writes ONE SQL
  transaction (revision + marks), prunes old copies and re-indexes the book from the new text.

The UI follows the five clarifications:
- Edit is an active tool of a new kind `edit` (R6), with its own limit `PHONE_TXT_EDIT_MAX_CHARS` (100 000 until the
  device trial T1 sets it, R7);
- Undo / Redo sit next to the chip (020-3's buttons);
- only the system's editing menu shows while editing;
- one save-state line sits under the chip (the computer's `TxtSaveStatus` wording);
- Back leaves Edit and saves at once (layer `txtEdit`).

The computer is unchanged (parent FR-017). No IPC channel, DTO or preload change; the phone implements the existing
`TxtOpenResult` / `TxtCommitInput` types.

## Technical Context

**Language/Version**: TypeScript ~6.0 (shared UI, core, WebView bridge, RN host). No Kotlin / Swift change.

**Primary Dependencies**:
- Expo SDK ~58, React Native 0.88, React 19, `react-native-webview` 14, `expo-file-system` ~58 (sync write / move,
  already used), `expo-sqlite`;
- core `txt/` (edit rule, undo / redo, `planTxtCommit`, validation), `db/txt/statements.ts` + `codec.ts` (shared,
  today "Desktop only"), the host's `sha256.ts`;
- the computer's `TxtRenderer`, `txtDocumentStore`, `useReaderTxt`, `TxtSaveStatus`; 020-1's chip and chrome reducer;
  020-3's `UndoRedoButtons`; `useKeyboardOverlap`;
- **no new npm or Gradle package**.

**Storage**:
- phone SQLite: mobile migration `003_txt_documents.sql` (the computer's 025 table, same columns);
- phone files: `{documents}/books/{bookId}/edits/r{revision}.txt` (UTF-8, `\n`, no BOM), host-owned. It sits inside
  the book's folder, so `files.removeBook` and the start-up `sweep` remove it with the book;
- the original book file `books/{bookId}/file` is never written.

**Testing**:
- vitest, core: the edit-limit constant and its gate (`tests/config/phone-txt-edit-limit-gate.test.ts`), tools
  catalogue (`edit` = kind `edit`, shipped, TXT only), chrome reducer (layer `txtEdit`);
- vitest, Mobile:
  - `tests/txt-copies-service.test.ts` (host: atomic write, read with hash, prune, path checks, size cap, no space);
  - `tests/txt-bridge.test.ts` (open from the copy / original / lost copy, editable by the phone limit, text commits,
    conflict, invalid, write failure leaves nothing, transaction failure removes the new copy, marks-only commits at
    revision > 0, index reset);
  - the computer's `txt:commit` contract fixtures (text commits now included) against the phone bridge;
  - migration 003 on a populated 002 database; book removal deletes the row;
- Desktop: `spike:txt:main`, `spike:txt:store` and `spike:reader:toolbar` unchanged and green (FR-017);
- device T1 (typing speed → the limit), E1 (editing pass), K1 (keyboards) in [quickstart.md](quickstart.md).

**Target Platform**: Android phones supported by the app (iOS is not built yet). The computer: unchanged.

**Project Type**: mobile app (RN host + WebView running the shared React UI) in the single project (spec 009).

**Performance Goals**:
- SC-010a: each keystroke shows within 100 ms at the phone's edit limit on the trial phone;
- a commit of a 100 000-character text (copy write + transaction) under 1 s on the trial phone, off the typing path
  (the store already debounces 700 ms, max 4 s);
- re-indexing after an edit runs in the background (020-5 indexer), never on the typing path.

**Constraints**:
- the original file is never written (parent FR-014; SC-010: byte-identical);
- a text revision and its marks are saved together (FR-021a);
- the RN host imports no core (OD-1): the host service has its own limits and path rules;
- no `.native` / `.electron` import outside `platforms/` (R12), `check:build-split` clean;
- the computer's TXT behaviour, strings and files unchanged (FR-017);
- controls ≥ 44 pt, named, English + Vietnamese, no "bạn".

**Scale/Scope**:
- core: 1 constant + gate test, 1 tool kind, 1 chrome layer, strings;
- phone: 1 host service (3 methods), 1 migration, the `txt` bridge group rewritten for revisions, 1 store method, the
  indexer's TXT source;
- UI: the surface's TXT branch, chip Undo / Redo + save line, tool availability, Back layer;
- 1 trial page (`/spike/txt-edit`, trial builds only).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, with no principles. The project rules of `CLAUDE.md` are
the gate:

| Rule | Status |
|---|---|
| The computer unchanged (parent FR-017): no change to Main, IPC, preload, `TxtRenderer` behaviour or desktop strings; shared files touched only in ways the computer cannot observe (a comment in `db/txt/statements.ts`, an optional renderer prop with the computer's default) | ✅ |
| The book file is never written; edits are the app's own copy (parent FR-014) | ✅ (R1: `books/{id}/edits/`, the host refuses any other path) |
| Text revision + marks in one transaction (FR-021a), crash-safe ordering as on the computer | ✅ (R2) |
| Host services (spec 008): validated arguments, host-built paths, no core in the RN host | ✅ (R1, contract) |
| Mobile stores never rely on cascades (`sql-service.ts`) | ✅ (book removal deletes the `txt_documents` row explicitly, R3) |
| Phone reader structure (019 / 020-1): one surface (`useReadingSurface` TXT branch), one chrome store (+ layer `txtEdit`, `activeTool = 'edit'`); no new Mobile-only store | ✅ (state stays in `txtDocumentStore`) |
| Zustand for custom hook state (user preference) | ✅ (no new hook state outside the existing stores) |
| i18n (spec 012): every new string in `en` + `vi`, glossary | ✅ |
| Platform split: nothing phone-only in the Desktop bundle | ✅ (`check:build-split`) |

**Post-design re-check**: unchanged. One mobile migration, one host service following the `files` pattern, no new
package, no IPC change. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-9-txt-edit/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/mobile-txt-edit.md      # host txtCopies.* + phone txt.open / txt.commit with revisions
├── contracts/phone-txt-edit-ui.md    # Edit tool, chip, save line, Back, selection, keyboard
├── checklists/requirements.md
└── tasks.md                          # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/
├── txt/txt-text.ts                        # + PHONE_TXT_EDIT_MAX_CHARS = 100_000 (set by trial T1)
├── db/mobile/migrations/003_txt_documents.sql   # NEW: the computer's 025 table
├── db/txt/statements.ts                   # comment: shared by both hosts (no SQL change)
├── db/library/statements.ts               # + deleteTxtDocumentOfBook (the phone removes it explicitly)
├── app-models/phone-reader-tools.ts       # PhoneToolKind + 'edit'; edit: kind 'edit', shipped, TXT
├── app-models/phone-reader-chrome.ts      # + layer 'txtEdit'
└── i18n/catalogue/{en,vi}/reader-phone.ts # edit tool reason, mode on / off announcements
source/core/tests/
├── config/phone-txt-edit-limit-gate.test.ts      # NEW
└── app-models/phone-reader-tools.test.ts · phone-reader-chrome.test.ts   # + edit cases

source/app/platforms/native/
├── host/txt-copies-service.ts             # NEW: txtCopies.write / read / prune (atomic, hashed, books/{id}/edits/)
├── host/host-runtime.ts · host/protocol.ts   # + service txtCopies
├── db/migrate.ts                          # + 003
├── bridge/txt.ts                          # open: copy → original; editable by the phone limit; commit: text,
│                                          #   session, copy → transaction → prune → index reset
├── bridge/book-index.ts                   # TXT source = the current text (copy when edited)
├── stores/overlay-store.ts                # + commitTxtRevision (document row + marks, one host transaction)
├── stores/library-store.ts                # removeBook: + delete the txt_documents row
└── tests/txt-copies-service.test.ts · txt-bridge.test.ts · migration test   # NEW / extended

source/app/screens/Reader/phone/
├── logic/useReadingSurface.tsx            # TXT: edit callbacks + caretRequest while Edit is active; selection bar
│                                          #   off; tool availability (too long → reason)
├── components/MobileActiveToolChip.tsx    # Undo / Redo for 'edit' (txt history) + save line
├── components/MobileTxtSaveLine.tsx       # NEW: one line under the chip (the computer's wording / Retry)
├── components/phoneToolMeta.ts · MobileReaderIcons.tsx   # edit icon
└── MobileReaderScreen.tsx                 # layer 'txtEdit' (useBackClose → flush + leave), leave on ✕
source/app/screens/Reader/phone/debug/TxtEditTrialPage.tsx   # NEW: T1 typing-speed trial (trial builds)
source/app/App.tsx                         # + /spike/txt-edit behind TRIALS
specs/008-shared-core-architecture/contracts/phone-ui.md · specs/019-mobile-reader-redesign/contracts/mobile-txt-commit.md (superseded note) ·
docs/implementation_plan/phone_reader.md · CLAUDE.md
```

**Structure Decision**: single project (spec 009):
- the editing logic stays in core and the shared store, never copied;
- the computer's Main work (copy file, revision row, transaction) is rebuilt as the phone's host service + bridge,
  behind the same `txt` API types;
- the UI is the phone surface's TXT branch plus 020-1 / 020-3 building blocks.

## Phases

- **Phase 0**: [research.md](research.md), R1 – R11. Nothing is left open; R7's number is set by trial T1.
- **Phase 1**: [data-model.md](data-model.md), [contracts/mobile-txt-edit.md](contracts/mobile-txt-edit.md),
  [contracts/phone-txt-edit-ui.md](contracts/phone-txt-edit-ui.md), [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order (increments):
1. **Trial first (T1)**: `/spike/txt-edit` with the real `TxtRenderer` editable on generated texts; measure
   keystroke latency at 50 000 / 100 000 / 200 000 / 400 000 characters; record it; set `PHONE_TXT_EDIT_MAX_CHARS`.
2. **Storage**: migration 003, `txtCopies.*` host service + tests, overlay store `commitTxtRevision`, book removal.
3. **Bridge**: `txt.open` / `txt.commit` with revisions + contract fixtures; indexer source + reset.
4. **UI**: Edit tool (kind `edit`), surface wiring, chip Undo / Redo, save line, Back layer, selection rules,
   availability reason, strings.
5. **Device passes** E1 and K1; docs (phone-ui.md, 019 contract note, `phone_reader.md`, CLAUDE.md).

**Effort estimate**: about 3–4 working days:
- trial page + T1: ~0.5 day;
- host service, migration and bridge with tests: ~1.5 days;
- UI: ~1 day;
- device passes and docs: ~0.5–1 day.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| A host service for the edited copy (`txtCopies.*`) | The WebView cannot write app files; the copy must be written atomically before the transaction (FR-021a) | Keeping the text in SQLite: a 100 000-character row rewritten per save and a different storage model from the computer's (research R1) |
| A phone-only edit limit | The computer's 400 000 was measured on a computer; a phone is several times slower (FR-021b) | The computer's number: typing would lag past SC-010a |
