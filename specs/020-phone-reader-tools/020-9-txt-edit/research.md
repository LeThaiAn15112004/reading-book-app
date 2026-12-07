# Research: 020-9 — Edit a TXT book on the phone

All decisions below are final. R7's number is set by the device trial T1 ([quickstart.md](quickstart.md)).

## R1 — Where the edited text lives

**Decision**: a file per revision, `{documents}/books/{bookId}/edits/r{revision}.txt` (UTF-8, `\n`, no BOM). It is
written by a new host service `txtCopies.*` ([contracts/mobile-txt-edit.md](contracts/mobile-txt-edit.md) §1):
- `write` encodes the text, writes `r{n}.txt.tmp` with `writeBytesSync`, moves it over `r{n}.txt` and returns
  `{ sha256, bytes }` (host `sha256.ts`);
- `read` returns the text and its SHA-256;
- `prune` keeps one revision.

The host builds every path from a UUID book id and a positive integer revision, and refuses anything else.

**Rationale**:
- same model as the computer (`{userData}/txt-edits/{bookId}/r{n}.txt`, migration 025), so the bridge mirrors Main's
  service line by line;
- inside the book's folder, so `files.removeBook` and the start-up `sweep` already remove it with the book;
- the original `books/{bookId}/file` is a different path the service never touches.

**Alternatives**:
- the text in SQLite: rewrites a large row on every save and differs from the computer's storage;
- the WebView's IndexedDB: not covered by the host's backup / removal rules, and lost with WebView data.

## R2 — Saving a revision and its marks together (FR-021a)

**Decision**: the computer's order, in the phone bridge, inside the WebView's one write queue (`ctx.writes.run`):
1. Validate everything against the session (text + revision held since `open`): base revision, text size, every
   upsert against the NEW text, delete ids.
2. If the text changed: `txtCopies.write(bookId, rev + 1, text)` → `sha256`.
3. ONE `sql.transaction`: upsert the `txt_documents` row (shared statement `upsertTxtDocument`) + mark upserts +
   deletes (`MobileOverlayStore.commitTxtRevision`).
4. Success: update the session, `txtCopies.prune(bookId, keep = rev + 1)`, reset the book index (R5).
   Failure of step 3: `txtCopies.prune(bookId, keep = rev)` (the new file goes; revision 0 keeps none).

The revision check (CAS) is done in the bridge before step 2. It is safe because every WebView write goes through the
one queue and no other process writes the phone's database. A `sql.transaction` batch cannot read, so the check
cannot live inside it.

**Rationale**: a crash between steps 2 and 3 leaves only a stray file; the row still names the old revision, and the
next `open` reads that one (and the next commit prunes the stray file).

**Alternatives**: writing the copy after the transaction: a crash would leave a row pointing at a missing file
(`working_copy_lost` every time).

## R3 — The phone's `txt_documents` table

**Decision**: mobile migration `003_txt_documents.sql` creates the computer's table with the same columns and checks.
`ON DELETE CASCADE` is kept for symmetry, but the phone never relies on it: `sql.transaction` runs on its own
connection without `foreign_keys` (`sql-service.ts`). So `library-store` removes the row explicitly (new shared
statement `deleteTxtDocumentOfBook`), next to `deleteNotesOfBook`. The statements in `db/txt/statements.ts` are used
unchanged; only their "Desktop only" comment changes.

## R4 — `txt.open` and `txt.commit` on the phone

**Decision**: the phone group mirrors Main's `txt-document-service.ts`.

`open`:
- row → `txtCopies.read(bookId, row.revision)`; its SHA-256 must equal `content_sha256`, otherwise the notice
  `working_copy_lost` and the decoded original;
- `revision` = the row's or 0;
- `editable = text.length ≤ PHONE_TXT_EDIT_MAX_CHARS`;
- notices `legacy_encoding` / `working_copy_lost`; never `source_changed` (the phone's book file is its own copy and
  never changes);
- the session (text, revision) is kept per book.

`commit`:
- accepts `text`;
- refuses a text longer than `TXT_EDIT_MAX_CHARS` (400 000) with `too_large`;
- `conflict` when there is no session or the base revision differs;
- `invalid` for any bad row (whole commit refused);
- `write_failed` when the copy cannot be written (`NO_SPACE` included);
- `db_failed` when the transaction fails;
- marks-only commits work at any current revision (spec 019's "revision must be 0" rule is superseded).

The error codes are the computer's `TxtCommitErrorCode`. The messages come from `getT()`, never English literals
(spec 017 rule for phone messages).

## R5 — Search / word count after an edit (parent FR-006b)

**Decision**:
- the phone indexer's TXT source reads the current text: the copy when the book has a row, else the original
  (`bridge/book-index.ts` `openSource`);
- after a commit that changed the text, the bridge calls `indexer.remove(bookId)` then `indexer.enqueue(bookId, now)`;
- the open book is re-indexed in the background, like an import (020-5 rules: waits for an opening, pauses in the
  background).

**Rationale**: same as the computer's `invalidateIndex: resetBookIndex`.

## R6 — Edit as an active tool

**Decision**:
- a new `PhoneToolKind` `edit`: while active, the text box takes touches and the keyboard; no selection bar, no Mark
  text tool, no page-tap chrome toggle;
- `edit` is `shippedOnPhone: true` for TXT only;
- the chip shows "Edit" with Undo / Redo (020-3's `UndoRedoButtons` fed by `txtDocumentStore`: `canUndoTxt` /
  `canRedoTxt`) and one save line under it;
- leaving (✕ or Back) blurs the box, calls `txt.flush()` and sets the tool to none;
- the chrome reducer gets a layer `txtEdit`, open while Edit is active, so Back closes it before leaving the book
  (FR-021f). With the keyboard open, Android's Back closes the keyboard first (system behaviour; nothing to build).

**Alternatives**:
- `action` (today's kind): has no "active" state;
- `mode`: means "a finished selection runs the tool", the opposite of editing.

## R7 — The phone's edit limit (FR-021b, SC-010a)

**Decision**:
- core constant `PHONE_TXT_EDIT_MAX_CHARS = 100_000` until trial T1 records a result;
- a gate test pins it and fails if it exceeds `TXT_EDIT_MAX_CHARS` or changes without the quickstart Results line
  being filled;
- T1 (trial page `/spike/txt-edit`, trial builds only):
  - the real `TxtRenderer`, editable, on generated text of 50 000 / 100 000 / 200 000 / 400 000 characters;
  - for each size, 30 scripted insertions at different places plus real typing on Gboard;
  - the time from the input event to the second animation frame after it: median and p95;
  - the limit is the largest size whose p95 is ≤ 100 ms;
- if the backdrop is what costs, T1 also measures `TxtRenderer`'s existing backdrop deferral at a lower threshold. The
  threshold becomes an optional prop whose default is the computer's 100 000 (the computer unchanged), and the phone
  passes the measured value.

## R8 — Selection while editing (FR-021d)

**Decision**:
- while Edit is active, the surface ignores the TXT selection: no `onSelectionChange` → no selection bar, no
  one-step marking;
- Mark text tools cannot be picked (Edit is the active tool);
- the textarea is editable, so Android shows its own floating toolbar (Cut / Copy / Paste / Select all);
- risk checked in E1 / K1: the renderer's `contextmenu` handling must not cancel that toolbar while editing. If it
  does, the renderer skips `preventDefault` when edit callbacks are set and no markup tool is armed. That changes
  nothing on the computer, which has no touch toolbar.

## R9 — Save state and leaving (FR-021e, FR-021f)

**Decision**:
- the line under the chip reuses the computer's strings (`reader.tools.txtSave.*`, `common.actions.retry`) and rule
  ("Saved" only after a successful commit with nothing left), through a phone component `MobileTxtSaveLine`. The
  computer's corner pill `TxtSaveStatus` is not reused because of its placement;
- `role="status"` normally; `role="alert"` when it changes to the error state;
- flush triggers:
  - leaving Edit (✕, Back);
  - leaving the book (`useReaderTxt` cleanup → `leave()`);
  - the app going to the background (the phone's `lifecycle` → the session flush handlers, already registered by
    `useReaderTxt`);
  - `blur` / `visibilitychange`, as today.

## R10 — Keyboard

**Decision**:
- the app's Android window resizes with the keyboard (Expo's default `softwareKeyboardLayoutMode: resize`), so the
  textarea's own caret scrolling keeps the caret visible;
- the chip, Undo / Redo and the save line are at the top and are never covered;
- `useKeyboardOverlap` is used only if K1 shows the caret hidden (then the scroller gets that bottom padding);
- Undo / Redo never take focus (020-3 / 020-4 rule), so the keyboard stays open.

## R11 — What stays as on the computer, and what does not

**Same**: canonical text and offsets, the edit rule, one history for text and marks, the debounce (700 ms / max 4 s),
the commit plan, the validation, the error codes, the "Saved" rule, read-only above the limit, the reading position
(a `text-offset` that follows edits).

**Different**:
- storage layer (host service + mobile migration instead of Main);
- the limit (R7);
- the entry (an active tool instead of "editable whenever no markup tool is armed");
- Undo / Redo buttons instead of Ctrl+Z / Ctrl+Y;
- the system editing menu instead of the right-click menu;
- no `source_changed` (the phone's file never changes);
- Ctrl+S does not exist (`onSaveShortcut` not passed).
