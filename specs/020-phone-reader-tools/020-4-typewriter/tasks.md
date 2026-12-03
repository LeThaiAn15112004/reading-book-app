---

description: "Task list for 020-4 — Typewriter note on a PDF page (as on the computer) on the phone"
---

# Tasks: 020-4 — Typewriter note on a PDF page (as on the computer)

**Input**: Design documents from `specs/020-phone-reader-tools/020-4-typewriter/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/typewriter.md](contracts/typewriter.md), [quickstart.md](quickstart.md); 020-1, 020-2, 020-3 shipped.

**Tests**: the plan puts pure rules in core and the typewriter rule in the Mobile store, both with vitest — written first.
The phone UI has no test runner: typecheck / lint + the keyboard trial and the device pass of quickstart.md.

**Organization**: Phase 2 builds the shared pieces AND the keyboard trial (parent FR-023), whose result picks the input
mode used by every story: US1 create & type (P1) → US2 format per range (P1) → US3 select / move / resize / edit / delete
(P1) → US4 defaults + properties (P2).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task) · **[Story]**: US1 … US4
- Paths from the repository root. Phone reader = `source/app/screens/Reader/phone/`; Mobile host =
  `source/app/platforms/native/`; PDF renderer = `source/app/components/reader/renderers/pdf/`.
- Rules for every task: Desktop behaviour unchanged (parent FR-017) — shared code only gains OPTIONAL props / api that
  Desktop never uses; nothing is written into the PDF (FR-009a); reuse the computer's `typewriterEditorStore`,
  `pdfTypewriterPrefsStore`, `pdfHighlightsStore.createTypewriter / updateTypewriter / formatTypewriter`,
  `typewriterFormatValues`, `fitTypewriterBox` — never copy their logic.

---

## Phase 1: Setup

- [X] T001 Run `npm run sdk:test`, `npm run mobile:test`, `npm run mobile:typecheck:web` and `npm run lint` from the repository root and record any failure that exists before the change (do not fix unrelated ones).

---

## Phase 2: Foundational (blocks every story)

### Tests first (must fail before their implementation)

- [X] T002 [P] Create `source/core/tests/app-models/typewriter-phone.test.ts` for contracts/typewriter.md "Core": `scrollToRevealCaret({ top: 700, bottom: 720 }, { top: 0, bottom: 500 }, 16) === 236` (caret below the visible area → positive scroll), `({ top: 100, bottom: 120 }, { top: 0, bottom: 500 }, 16) === 0` (already visible), `({ top: -40, bottom: -20 }, { top: 0, bottom: 500 }, 16) === -56` (above → negative); `diffTextEdit('abc', 'abXc')` → `{ start: 2, end: 2, insert: 'X' }`, `('abc', 'ac')` → `{ start: 1, end: 2, insert: '' }`, `('hoa', 'hòa')` → one replace of the changed span, `('aaa', 'aaaa')` → an insert of `'a'` (prefix wins), `('x', 'x')` → `null`; `nextTypewriterAlign`: left → center → right → justify → left.
- [X] T003 [P] Extend `source/core/tests/app-models/phone-reader-chrome.test.ts`: `layer-open 'typewriterEdit'` then `tap-middle` closes it; `tool-pick` / `tool-clear` leave it open; with it open `swipesAllowed` is false.
- [X] T004 [P] Update `source/core/tests/app-models/phone-reader-tools.test.ts`: the options test now expects `hasOptions` true for the Mark text tools and `pen`, `shape`, `eraser`, `typewriter`; `longPressAction('chip', 'typewriter') === 'open-options'` (replace the existing `'none'` expectation for `typewriter`).
- [X] T005 [P] In `source/app/platforms/native/tests/stores.test.ts` (block "MobileOverlayStore validation") add: a `typewriter` save with `note: 'Ghi chú'`, `colorHex` a typewriter colour, `pdfAnnotation = { pageIndex: 0, rects: [{ x: 0.1, y: 0.1, width: 0.3, height: 0.05, pageIndex: 0 }], typewriter: <a valid doc for that text> }` resolves; refused (`OverlayValidationError`): no `pdfAnnotation.typewriter`; blank `note`; `note` longer than 10 000 characters; a box narrower than 4 % of the page; a `highlight` carrying a typewriter doc; move `'typewriter'` out of the "refuses kinds Mobile does not create" list. Build the doc with core `emptyTypewriterDoc(defaultTypewriterStyle())` — do not hand-write offsets that the parser rejects.
- [X] T006 [P] In `source/app/platforms/native/tests/bridge.test.ts` add: `overlay.saveHighlight` with `styleKind: 'typewriter'`, a `page-rect` locator, a valid `pdfAnnotationRef` (with `typewriter`) and `note` returns a DTO whose `pdfAnnotationRef` round-trips; the same without the doc returns `null`.

### Implementation

- [X] T007 [P] Create `source/core/src/app-models/typewriter-phone.ts` with `scrollToRevealCaret(caret, visible, margin): number` ("the vertical scroll that brings the caret line inside `visible` with `margin`; 0 when already inside"), `diffTextEdit(before, after): { start; end; insert } | null` ("one edit from the common prefix and suffix; the prefix is taken first"), `nextTypewriterAlign(align: TypewriterAlign): TypewriterAlign` (left → center → right → justify → left); pure, imports only `../typewriter/index.js` types; export all three from `source/core/src/app-models/index.ts`.
- [X] T008 [P] In `source/core/src/app-models/phone-reader-chrome.ts` add `ChromeLayer` `'typewriterEdit'` (comment: spec 020-4, an open Typewriter editing session; a tap / Back commits it). No reducer change.
- [X] T009 [P] In `source/core/src/app-models/phone-reader-tools.ts` add `'typewriter'` to `TOOLS_WITH_OPTIONS` (do NOT ship it yet — T018).
- [X] T010 In `source/app/platforms/native/stores/overlay-store.ts` add `'typewriter'` to `MOBILE_WRITABLE_STYLE_KINDS` (NOT to `MOBILE_TEXT_MARK_KINDS`) and to `validateHighlightInput` Main's rule (`source/app/platforms/electron/ipc/overlay.ipc.ts` ~L357 – 363): "a typewriter row must carry `pdfAnnotation.typewriter`, its `note` must pass `isValidTypewriterText`, `rects[0]` must pass `isValidTypewriterBox`, `colorHex` must pass `isTypewriterColor`; no other kind may carry a typewriter doc"; drop `typewriter` from the "attachments and typewriter notes are not created" refusal (attachments stay refused). Update the header comment.
- [X] T011 Renderer (optional, phone only): in `source/app/components/reader/renderers/pdf/PdfTypewriterSelection.tsx` add props `toolbar?: boolean` (default `true`; `false` = the compact toolbar is not rendered) and `coarseHandles?: boolean` (handle hit targets 44 × 44 px with the painted square kept, as `PdfInkSelectionOverlay` does); in `PdfRenderer.tsx` add prop `typewriterToolbar?: boolean` (default `true`) passed as `toolbar`, pass `coarseHandles` to it, extend `selectionAtRef` to `[data-tw-handle]` / `[data-tw-selected]`, and make `cancelGestureRef` also call `endTypewriter(false)` when a typewriter creation drag is running. Desktop passes none of them.
- [X] T012 [P] Add to `source/core/src/i18n/catalogue/en/reader-phone.ts` and `vi/reader-phone.ts` a block `typewriter: { more, alignNext, done, fieldLabel, colour, size }` — EN "More formatting", "Alignment: {align}", "Done", "Note text", "Text colour", "Size"; VI "Định dạng khác", "Căn lề: {align}", "Xong", "Chữ của ghi chú", "Màu chữ", "Cỡ chữ" (no "bạn"). Reuse, do not duplicate: `reader.pdf.typewriter.edit` / `.properties` / `.deleteNote` / `.limit`, `reader.sidebar.typewriter.*` (fontFamily, fontSize, textColour, mixed, defaults, …), `common.actions.undo` / `redo`.
- [X] T013 Create `source/app/screens/Reader/phone/components/MobileTypewriterTextField.tsx` (the trial fallback, research R2): a labelled `<textarea>` (`reader.phone.typewriter.fieldLabel`, 16 px, min-h 44 px) whose value is the session text; on `input` take `diffTextEdit(previousText, value)` and apply it with `editText(doc, text, change)` using `typingStyle(doc, text, caret, session.pending)` semantics through `typewriterEditorStore.change`; on `select` / `selectionchange` push `selectionStart / selectionEnd` to `typewriterEditorStore.select`; while the store's text changes from elsewhere (format, undo), rewrite the field value and restore its selection. Never handle composition events itself (the browser does).
- [X] T014 Create the keyboard trial page `source/app/spikes/typewriter-keyboard/SpikeTypewriterScreen.tsx` and register it in `source/app/App.tsx` as `/spike/typewriter` next to `/spike/epub`, rendered only when `import.meta.env.DEV`: a fixed "page" box running the real `PdfTypewriterEditor` on a `typewriterEditorStore` session, a toggle to the `MobileTypewriterTextField` instead, the 20 scripted target texts of quickstart.md T1 (Vietnamese Telex / VNI, backspace inside / after words, a mid-word correction, a prediction, a paste), a per-target "Check" comparing the session text with the target (shows ✓ / ✗ and the diff), and a log of `beforeinput` / `input` / `composition*` events (type, data, isComposing) to copy.
- [X] T015 Run `npm run sdk:test`, `npm run sdk:typecheck:tests`, `npm run mobile:test`, `npm run typecheck`: T002 – T006 pass, Desktop compiles unchanged.
- [ ] T016 **Keyboard trial (device, parent FR-023)**: on an Android phone with Gboard and Samsung Keyboard open `/spike/typewriter` in the dev build and run quickstart.md T1 (in place) and T2 (field). Write the result in `specs/020-phone-reader-tools/020-4-typewriter/spec.md` under a "Trial result" line (passed / fallback used, date, keyboards, failures seen) and set `TYPEWRITER_INPUT_MODE` (`'inPlace'` or `'field'`) in a new `source/app/screens/Reader/phone/logic/typewriterInputMode.ts` (default `'field'` until the trial passed in place). — **Not run yet (needs an Android phone with Gboard and Samsung Keyboard).** `typewriterInputMode.ts` exists with the safe default `'field'`; the trial page is at `/spike/typewriter` (dev build).

**Checkpoint**: storage, core rules, renderer options and BOTH input paths exist; the trial has picked one.

---

## Phase 3: User Story 1 — Create a note and type in it (Priority: P1) 🎯 MVP

**Goal**: Typewriter in the Tools panel's Draw group; tap = default box, drag = dragged box; typing (in place or in the
field) with the box kept above the keyboard; commit by tap outside / Back / Done; empty new box discarded.

**Independent Test**: quickstart.md rows 1 – 3, 10, 11 (US1 part), 14, 15.

- [X] T017 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts` add `SurfaceTypewriter { session: TypewriterSession | null; commit(): void; edit(id: string): void; formatNote(id, change): void }` (types from `screens/Reader/logic/pdfTypewriter/typewriterEditorStore`) and `typewriter?: SurfaceTypewriter` on `ReadingSurface`; extend `DrawingSelection` with `{ kind: 'typewriter'; note: PdfTypewriterMark }`.
- [X] T018 [US1] In `source/core/src/app-models/phone-reader-tools.ts` set `shippedOnPhone: true` for `typewriter`; update `source/core/tests/app-models/phone-reader-tools.test.ts` (shipped list ends `'pen', 'shape', 'eraser', 'typewriter'`; PDF draw group `['pen', 'shape', 'eraser', 'typewriter']`).
- [X] T019 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx` (PDF branch) port the computer's Typewriter wiring from `source/app/screens/Reader/ReaderScreen.tsx` (~L689 – 830: `pdfTypewriters`, `commitTypewriter`, `moveTypewriter`, `editTypewriter`, `formatSelectedTypewriter`, `selectedTypewriterId`; ~L1812 – 1856: the `typewriter*` props, `onTypewriterBegin` with `pdfTypewriterPrefsStore` defaults, `renderTypewriterEditor`) WITHOUT the right-panel parts; `interactionTool` `'typewriter'` for the active tool `typewriter`; pass `typewriterToolbar={false}`; `renderTypewriterEditor` renders `PdfTypewriterEditor` only when `TYPEWRITER_INPUT_MODE === 'inPlace'` (else null: the layer paints the session, the screen shows the field); call `loadTypewriterFonts()` once when a PDF with typewriter rows opens or the tool is picked; expose `surface.typewriter` (T017); commit an open session when the book changes / the surface unmounts.
- [X] T020 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: open / close layer `typewriterEdit` from `surface.typewriter?.session` (pattern of the `mark` layer); when it closes by a tap (`tap-middle`) or Back (`useBackClose` while open) call `surface.typewriter.commit()`; render a "Done" button (`reader.phone.typewriter.done`) in the format row slot (T027 replaces the slot) that commits; when `TYPEWRITER_INPUT_MODE === 'field'` render `MobileTypewriterTextField` above the keyboard (same `visualViewport` offset as `MobileMarkTextBar`).
- [X] T021 [US1] Caret reveal (research R3): while a session is open, on `visualViewport` `resize` / `scroll` and on session `selection` changes, read the caret's client rect (in place: the editor's DOM selection; field mode: the session box's last line) and the visible band (`visualViewport` minus the format row / field height), and scroll the zoom viewport by core `scrollToRevealCaret(…, margin 16)` (Page view: pan only, never a turn). Put the effect in `MobileReaderScreen.tsx`, using `surface.zoom.panBy` (020-3).
- [X] T022 [US1] Undo / Redo routing: in `MobileReaderScreen.tsx` show the chip's Undo / Redo pair (020-3 `drawing` prop of `MobileActiveToolChip`) also while a session is open with no tool active (render the pair alone at the chip's place); while a session is open, Undo / Redo call `typewriterEditorStore.undo / redo` with `canUndo = undoStack.length > 0`, `canRedo = redoStack.length > 0`; otherwise `pdfUndo` / `pdfRedo` as today.
- [X] T023 [US1] Run `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint`, `npm run sdk:test`; fix every error in the touched files.
- [ ] T024 [US1] Device pass: quickstart.md rows 1 – 3, 10, 11, 14, 15; note each result in the commit message. — **Device pass pending** (automated checks of T023 pass).

**Checkpoint**: notes can be created, typed, kept above the keyboard, committed and reopened.

---

## Phase 4: User Story 2 — Format text like on the computer (Priority: P1)

**Goal**: the format row above the keyboard (B · I · U · S · Colour · Size · Align · Aa) and the full "Aa" panel, acting
on the selected range / the caret / the whole box exactly as the computer.

**Independent Test**: quickstart.md rows 4 – 6, 13.

- [X] T025 [P] [US2] In `source/app/screens/Reader/phone/components/MobileReaderIcons.tsx` add `bold`, `italic`, `underlineText`, `strikeText`, `alignLeft`, `alignCenter`, `alignRight`, `alignJustify`, `textSize`, `formatMore` (Aa) in the file's style.
- [X] T026 [US2] Create `source/app/screens/Reader/phone/components/MobileTypewriterStyleControls.tsx`: props `{ values (from typewriterFormatValues or a whole style), onFamily, onSize, onColor, onFlag(key), onAlign, target: 'session' | 'note' | 'defaults' }`; controls ≥ 44 pt: font family list (core `typewriterFamilies`; italic disabled when `familyHasItalic(family)` is false, with the computer's reason), size (the computer's sizes within `TYPEWRITER_MIN_SIZE … TYPEWRITER_MAX_SIZE`, shown in pt; a refusal shown with the computer's message), colour (`MobileHexColorPicker`), B / I / U / S toggles (`aria-pressed`, "mixed" = not pressed + `reader.sidebar.typewriter.mixed`), alignment radio group; the hint line of the computer per target (`reader.sidebar.typewriter.selectedText` / `nextTyped` / `wholeBox` / `defaults`).
- [X] T027 [US2] Create `source/app/screens/Reader/phone/components/MobileTypewriterFormatRow.tsx`: fixed above the keyboard (`visualViewport` offset), ONE row: Bold · Italic · Underline · Strikethrough (toggles from `typewriterFormatValues`) · Colour (swatch) · Size (current pt) · Align (icon of the current one; tap → `formatAlign(nextTypewriterAlign(current))`, label `reader.phone.typewriter.alignNext`) · "Aa" (`reader.phone.typewriter.more`) + Done; every button `onPointerDown={(e) => e.preventDefault()}` so the editor (or field) keeps focus and selection; B / I / U / S → `typewriterEditorStore.toggleFlag`, Colour / Size / Aa → open a sheet (T028). Mount it from `MobileReaderScreen.tsx` while a session is open (replacing T020's Done slot).
- [X] T028 [US2] In `MobileReaderScreen.tsx` add the Colour sheet (`MobileHexColorPicker` → `formatStyle({ color })`), the Size sheet (the computer's sizes → `formatStyle({ size })`, refusal message as a toast) and the "Aa" sheet (`MobileTypewriterStyleControls` target `session`); when any of them closes, refocus the editor (in place) or the field and restore the session selection (`typewriterEditorStore.rebuild` / the field's `setSelectionRange`).
- [ ] T029 [US2] Run the checks of T023; device pass quickstart.md rows 4 – 6, 13. — **Device pass pending** (automated checks pass).

---

## Phase 5: User Story 3 — Select, move, resize, edit, delete (Priority: P1)

**Goal**: a tap selects a note (handles ≥ 44 pt, panel Edit · Properties · Delete); body drag moves, handles resize; a
second tap / Edit edits; each change is one history step; notes in the Notes list.

**Independent Test**: quickstart.md rows 7, 8, 11 (US3 part), 12.

- [X] T030 [US3] In `useReadingSurface.tsx`: `onTypewriterSelect` selects the note (`pdfHighlights.focusHighlight(id)`) and clears a stroke / shape selection (and the reverse in `selectStroke` / `selectShape`); `surface.drawing.selection` reports `{ kind: 'typewriter', note }`; `deleteSelected` deletes the row; `clearSelection` clears it; pass `onTypewriterBox={moveTypewriter}`, `onTypewriterEdit`, `onTypewriterDelete`, `onTypewriterProperties` (→ open the Properties sheet, T031).
- [X] T031 [US3] In `source/app/screens/Reader/phone/components/MobileDrawingSelectionSheet.tsx` add the `typewriter` branch: title `reader.pdf.typewriter.toolbar`, buttons Edit (`reader.pdf.typewriter.edit` → `surface.typewriter.edit(id)`), Properties (`reader.pdf.typewriter.properties` → a sheet with `MobileTypewriterStyleControls` target `note`, each change `surface.typewriter.formatNote(id, change)` = one history step for the whole box), Delete (`reader.pdf.typewriter.deleteNote`).
- [X] T032 [US3] Notes list: in `useReadingSurface.tsx` include typewriter rows in the PDF `markStore.list`; `open` / `jump` of one jumps to it and selects it (as shapes); in `source/app/screens/Reader/phone/components/MobileMarksSheet.tsx` label it `reader.sidebar.notes.types.typewriter` with its page and its text (`note`) as the excerpt; in `MobileReaderScreen.tsx` the Notes list closes when a typewriter row is opened (as for shapes).
- [ ] T033 [US3] Run the checks of T023; device pass quickstart.md rows 7, 8, 11, 12. — **Device pass pending** (automated checks pass).

---

## Phase 6: User Story 4 — Defaults for new notes (Priority: P2)

**Goal**: the Typewriter tool's options set the defaults of new notes (persisted, reset by Reset App Settings).

**Independent Test**: quickstart.md row 9.

- [X] T034 [US4] In `source/app/screens/Reader/phone/components/MobileDrawOptions.tsx` (`DrawToolOptions`) add `typewriter` → `MobileTypewriterStyleControls` target `defaults`, bound to `usePdfTypewriterPrefsStore` (its existing setters; the whole default style + alignment), with the hint `reader.sidebar.typewriter.defaults`.
- [ ] T035 [US4] Run the checks of T023; device pass quickstart.md row 9 (incl. Reset App Settings). — **Device pass pending** (automated checks pass).

---

## Phase 7: Polish & cross-cutting

- [X] T036 [P] Add "Typewriter (spec 020-4)" to `docs/implementation_plan/phone_reader.md`: the computer's pieces reused, the input mode chosen by the trial (`typewriterInputMode.ts`) and the field fallback, the format row / style controls targets, caret reveal, layer `typewriterEdit`, Undo / Redo routing, the renderer's optional `typewriterToolbar` / `coarseHandles`, the Mobile store rule.
- [X] T037 [P] Extend the phone reader paragraph of `CLAUDE.md` with one sentence on 020-4 (the computer's Typewriter on the phone, per-range formatting from the row above the keyboard; trial-picked input mode; never written into the PDF).
- [X] T038 Run `npm run check`; confirm `git diff --stat` shows the shared renderer changed only by optional additions and nothing under `source/app/screens/Reader/components/` or `source/app/platforms/electron/` changed.
- [X] T039 Set **Status** in `specs/020-phone-reader-tools/020-4-typewriter/spec.md` to "Implemented" (with the trial result and any device rows still open) and commit + push to the working branch.

---

## Dependencies & execution order

- Phase 1 → Phase 2 → US1 → US2 → US3 → US4 → Phase 7.
- Phase 2: tests T002 – T006 first (parallel); T007, T008, T009, T012 in parallel; T010 after T005 / T006; T011 alone (big
  file); T013 after T007; T014 after T013; T015; **T016 (device trial) gates the input mode** used from T019 on.
- US1: T017 → T018 → T019 → T020 → T021 → T022 → T023 → T024 (screen file in order).
- US2 needs US1's session (T019 / T020): T025 ∥ T026 → T027 → T028 → T029.
- US3 needs T019 and 020-3's selection sheet: T030 → T031 (uses T026) → T032 → T033.
- US4 needs T026: T034 → T035.
- Phase 7: T036 ∥ T037 → T038 → T039.

## Parallel examples

```text
# Phase 2 tests
T002 typewriter-phone.test.ts · T003 phone-reader-chrome.test.ts · T004 phone-reader-tools.test.ts · T005 stores.test.ts · T006 bridge.test.ts
# Phase 2 implementation
T007 typewriter-phone.ts · T008 phone-reader-chrome.ts · T009 phone-reader-tools.ts · T012 catalogues
# US2
T025 icons · T026 MobileTypewriterStyleControls.tsx
# Docs
T036 phone_reader.md · T037 CLAUDE.md
```

## Implementation strategy

1. **Trial first**: Phase 2 ends with the keyboard trial (T016) on a real phone — it decides in place vs field before
   any story is built on it. Without a device the input mode stays `'field'` (safe: IME-proof).
2. **MVP** = Phase 2 + US1 + US2 (T001 – T029): typing and per-range formatting — the computer's Typewriter as users see
   it. Ship US1 and US2 together (US1 alone would show unformattable notes, against FR-007a).
3. **Increments**: US3 (editing existing notes), then US4 (defaults).
4. Device-check with quickstart.md after each story, then Polish.
