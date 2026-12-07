# Contract: phone TXT Edit UI

Spec: [FR-021 – FR-021f](../spec.md). Building blocks: 020-1 (Tools sheet, active tool chip), 020-3 (chip Undo /
Redo), `useReadingSurface` (the only per-format branch).

## 1. Entry

- Tools sheet → Navigate → **Edit** (TXT books only; core `PHONE_TOOLS`: `edit`, kind `edit`, shipped).
- Availability:

| Condition | Row |
|---|---|
| `txt.editable` | ready |
| text longer than `PHONE_TXT_EDIT_MAX_CHARS` | disabled, reason `reader.phone.edit.tooLong` ({limit}) → `MobileToolFixDialog` explains |
| text still loading / load error | disabled, reason `reader.phone.edit.notReady` |

- Picking it: `activeTool = 'edit'`, layer `txtEdit` opens, the text box is focused at the reading position (caret at
  the first visible line), the keyboard opens. Announced: `reader.phone.edit.modeOn` / `modeOff`.

## 2. While Edit is active

| Element | Rule |
|---|---|
| Text box | `TxtRenderer` with `onEdit` / `onUndo` / `onRedo` / `caretRequest` passed; `markupTool = null`; `onSaveShortcut` not passed |
| Chip (top centre) | "Edit" + ✕; Undo and Redo right after it (`UndoRedoButtons`, ≥ 44 pt, disabled when nothing to undo / redo, never take focus) |
| Save line | one line under the chip (`MobileTxtSaveLine`): `reader.tools.txtSave.saved` / `dirty` / `saving`, or `failed` / `failedWithReason` + Retry (`common.actions.retry`); `role="status"`, `role="alert"` on error |
| Selection | only the system's toolbar (Cut / Copy / Paste / Select all); no selection bar, no mark bar, no one-step marking |
| Taps | place the caret; a tap never toggles the bars or turns the page |
| Mark taps | a tap on a marked word places the caret (no mark sheet while editing) |
| Keyboard | the window resizes; the caret stays visible above it; chip / Undo / Redo / save line are never covered |

## 3. Leaving Edit

| Trigger | Result |
|---|---|
| ✕ on the chip | blur → `txt.flush()` at once → `activeTool = null`, layer `txtEdit` closed |
| Back, keyboard open | the system closes the keyboard (Edit stays) |
| Back, keyboard closed | same as ✕ (FR-021f); a second Back leaves the book |
| Leaving the book (Back to Library, another book) | `useReaderTxt` cleanup → `leave()` (flush) |
| App to background | `lifecycle: background` → session flush handlers → `txt.flush()` |

A save that fails while leaving keeps the text in the store. The book stays open on its error state only if it was not
left. The next open of the book shows the last committed revision. Nothing typed is lost while the app runs (the store
retries).

## 4. Strings (new, `en` + `vi`, no "bạn")

`reader.phone.edit.{modeOn, modeOff, tooLong, notReady, close}`. Everything else reuses existing keys
(`reader.chrome.tools.edit`, `reader.tools.txtSave.*`, `common.actions.{undo, redo, retry}`).
