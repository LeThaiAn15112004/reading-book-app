---

description: "Task list for 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes) on the phone"
---

# Tasks: 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes)

**Input**: Design documents from `specs/020-phone-reader-tools/020-3-pdf-drawing/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/drawing.md](contracts/drawing.md), [quickstart.md](quickstart.md); 020-1 and 020-2 shipped.

**Tests**: the plan puts pure rules in core and the Mobile Ink storage in the native host, both with vitest — those tests
are included and written first. The phone UI has no test runner: typecheck / lint + the device pass of quickstart.md.

**Organization**: US1 (P1) = Freehand + Eraser + selecting a stroke + Undo / Redo + the two-finger / edge rules; US2 (P2)
= Shapes (draw, select, resize, recolour, Notes list). Storage, core rules and the renderer's optional additions are
foundational.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task) · **[Story]**: US1 / US2
- Paths from the repository root. Phone reader = `source/app/screens/Reader/phone/`; Mobile host =
  `source/app/platforms/native/`; PDF renderer = `source/app/components/reader/renderers/pdf/PdfRenderer.tsx`.
- Rule for every task: Desktop behaviour stays unchanged (parent FR-017) — shared code only gains OPTIONAL props / api
  methods / read-only exports that Desktop never uses; nothing is ever written into the PDF file (FR-012).

---

## Phase 1: Setup

- [X] T001 Run `npm run sdk:test`, `npm run mobile:test`, `npm run mobile:typecheck:web` and `npm run lint` from the repository root and record any failure that exists before the change (do not fix unrelated ones).

---

## Phase 2: Foundational (blocks both stories)

### Tests first (must fail before their implementation)

- [X] T002 [P] In `source/app/platforms/native/tests/stores.test.ts` add `describe('MobileOverlayStore ink (spec 020-3)')`: `saveInk` inserts a `type: 'ink'` row and `listInk(bookId)` returns it as a `PdfInkRecord` (same `ink`, `colorHex`, `opacity`); saving again with its `id` updates it and keeps `createdAt`; `saveInk` with the id of a highlight row returns `null` and leaves the highlight (never converted); `deleteInk(bookId, id)` → `true` then the row is gone; `listInk` of another book returns `[]`; ink rows are NOT returned by `listHighlights`. Use the existing in-memory driver of this file.
- [X] T003 [P] In the same file add shape saves: `saveHighlight` with `styleKind` `'rectangle'` / `'ellipse'` and a `pdfAnnotation` carrying `shape` succeeds; `'line'` / `'arrow'` succeed only when `pdfAnnotation.shape.line` is present; a shape kind WITHOUT `pdfAnnotation.shape` throws `OverlayValidationError`; a `'highlight'` that carries `pdfAnnotation.shape` throws; `'typewriter'` / `'attachment'` / `'textbox'` stay refused.
- [X] T004 [P] In `source/app/platforms/native/tests/bridge.test.ts` add: `overlay.saveInk` returns an `InkDto` (`locatorRef`, `pdfInkRef`, `colorHex`, `opacity`) for a valid stroke and `null` for each of: missing `bookId`, unparsable `locatorRef`, unparsable `pdfInkRef`, a stroke whose page disagrees with the locator (`isConsistentPdfInk` false), a colour that is not hex, `opacity` `0` / `1.5` / `NaN`; `overlay.listInk` returns the saved stroke; `overlay.deleteInk` → `{ ok: true }` then `listInk` is empty; a bad `deleteInk` input → `{ ok: false }`.
- [X] T005 [P] In `source/core/tests/app-models/reader-gesture.test.ts` add tests for `classifyTwoFingerMove` (contract "Core"): a spread change ≥ `PINCH_MAX_SPREAD_PX` → `'pinch'` (in both views, even when the move is long); Scroll view, parallel move → `'pan'`; Page view, `zoomEdge === null`, parallel horizontal move past the 020-1 swipe distance → the same result as `recognizeTwoFingerSwipe` (`'swipe-next'` leftwards / `'swipe-prev'` rightwards); Page view zoomed with `{ left: false, right: false }` → `'pan'`; zoomed with `right: true` and a leftwards move → `'swipe-next'`, with `left: true` and a rightwards move → `'swipe-prev'`; a tiny move → `null`. And `startsInSystemEdge`: `x = 10` and `x = width − 10` → true, `x = 24` / `width − 24` → false, middle → false; `SYSTEM_EDGE_PX === 24`.
- [X] T006 [P] In `source/core/tests/app-models/phone-reader-chrome.test.ts` add: `initialChromeState().eraserMode === 'stroke'`; `{ type: 'eraser-mode', mode: 'partial' }` sets it (same mode → same state object); `open-book` resets it to `'stroke'`; `layer-open 'drawingSelection'` then `tap-middle` closes it; `tool-pick` / `tool-clear` leave an open `drawingSelection` layer as it is; with it open `swipesAllowed` is false.

### Implementation

- [X] T007 In `source/app/platforms/native/stores/overlay-store.ts` add `listInk(bookId): Promise<PdfInkRecord[]>`, `saveInk({ id?, bookId, locator, colorHex, opacity, ink, createdAt? }): Promise<PdfInkRecord | null>` and `deleteInk(bookId, id): Promise<boolean>`, written like Desktop's `SqliteOverlayStore` methods (`source/app/platforms/electron/persistence/sqlite-overlay-store.ts` ~L427–470) but with this file's async helpers (`queryAll`, `runOne`, `nowIso`, `newId`, `this.createdAtOf`): statements `q.selectInk` / `q.upsertInk` / `q.deleteInk` and `overlayCodec.inkFromRow` / `overlayCodec.buildInkNoteJson` from `@core` (`source/core/src/db/overlay/`); `upsertInk` with 0 changes → `null` ("another kind of row is never converted").
- [X] T008 In the same file add `'rectangle'`, `'ellipse'`, `'line'`, `'arrow'` to `MOBILE_WRITABLE_STYLE_KINDS` and, in `validateHighlightInput`, Main's shape rule (`source/app/platforms/electron/ipc/overlay.ipc.ts` ~L352–356): "a shape kind must carry `pdfAnnotation.shape`; `line` / `arrow` must carry `shape.line`, the others must not; no other kind may carry a shape" — use `isShapeStyleKind` from `@core`. Update the file's header comment (shapes are now created on Mobile).
- [X] T009 In `source/app/platforms/native/bridge/overlay.ts` replace `listInk: async () => []`, `saveInk: notAvailable(...)`, `deleteInk: notAvailable(...)` with real calls inside `writes.run` (writes only), validating exactly like Main's `overlay:saveInk` / `deleteInk` (`overlay.ipc.ts` ~L417–465): trimmed `bookId`, `parseLocatorRef(locatorRef)`, `parsePdfInkRef(pdfInkRef)` + `isConsistentPdfInk(locator, ink)`, `isValidHexColor(colorHex.trim())`, `opacity` default 1 and `0 < opacity ≤ 1`; map results with a `toInkDto` (same fields as Main's: `locatorRef = JSON.stringify(locator)`, `pdfInkRef = packPdfInkRef(ink)`); any thrown error → `null` / `{ ok: false }`. Update the file's header comment ("PDF ink … do not exist on Mobile" → only the PDF file sync does not).
- [X] T010 [P] In `source/core/src/app-models/reader-gesture.ts` add `SYSTEM_EDGE_PX = 24`, `startsInSystemEdge(x, screenWidth)` (strictly inside the band on either side) and `classifyTwoFingerMove(start, now, { view, zoomEdge })` per contracts/drawing.md, reusing `recognizeTwoFingerSwipe` and `PINCH_MAX_SPREAD_PX`; export all three from `source/core/src/app-models/index.ts`.
- [X] T011 [P] In `source/core/src/app-models/phone-reader-chrome.ts` add `ChromeLayer` `'drawingSelection'` (comment: spec 020-3, the selected stroke / shape panel), `ChromeState.eraserMode: 'stroke' | 'partial'` (default `'stroke'` in `initialChromeState`, so `open-book` resets it), event `{ type: 'eraser-mode'; mode }`; in `source/app/screens/Reader/phone/logic/phoneReaderChromeStore.ts` copy `eraserMode` in `dispatch`'s `set(...)` and add `setEraserMode(mode)`.
- [X] T012 [P] In `source/core/src/app-models/phone-reader-tools.ts` make `hasOptions` true for `pen`, `shape`, `eraser` as well as the mark tools (keep `typewriter` false; e.g. a 6th `tool(...)` argument or an explicit list) — do NOT ship them yet (T018 / T030 do); update the "gives the six Mark text tools options … and no other tool" test in `source/core/tests/app-models/phone-reader-tools.test.ts` to "the Mark text tools, Freehand, Shapes and the Eraser".
- [X] T013 In `PdfRenderer.tsx` add to `PdfRendererApi` (optional for callers, always provided): `cancelGesture(): void` — drops an ink draft (`inkDraftRef`, `setInkDraft(null)`, its rAF), a shape draft, an eraser sweep and a stroke / shape move or resize in progress WITHOUT calling any `on*` save callback, and releases pointer capture; `isSelectionAt(x, y): boolean` — true over the selected stroke (`selectedInkId`) or shape (`selectedShapeId`) or any of their handles. Add the optional prop `coarseHandles?: boolean`: when true, handle hit tests use a radius of at least 22 CSS px (44 × 44 pt) — the painted handles may stay as they are. Desktop passes neither; its behaviour must not change.
- [X] T014 [P] In `source/app/screens/Reader/logic/pdfInk/pdfUndoRouter.ts` export `pdfCanUndo()` / `pdfCanRedo()`: whether `pdfUndo()` / `pdfRedo()` would change something (walk `order` / `redoOrder` from the end and skip entries whose store has nothing to undo / redo, exactly as `pdfUndo` / `pdfRedo` do), read-only — no change to the router's state.
- [X] T015 [P] Add to `source/core/src/i18n/catalogue/en/reader-phone.ts` and `vi/reader-phone.ts` the block `drawing: { selectedShape, deleteShape, eraserMode }` per contracts/drawing.md "Strings" (EN "Selected shape" / "Delete shape" / "Eraser mode"; VI "Hình đã chọn" / "Xoá hình" / "Chế độ tẩy", no "bạn"). Everything else reuses the computer's keys listed there.
- [X] T016 Run `npm run sdk:test`, `npm run sdk:typecheck:tests`, `npm run mobile:test`, `npm run typecheck`: T002 – T006 pass, Desktop compiles unchanged.

**Checkpoint**: the phone can store strokes and shapes; core knows the touch rules; the renderer can cancel a press and
report its selection. Nothing new is visible yet.

---

## Phase 3: User Story 1 — Draw and erase freehand (Priority: P1) 🎯 MVP

**Goal**: on a PDF, Freehand (4 styles) and the Eraser (Stroke / Partial) with one finger; two fingers zoom / pan /
scroll / turn; the system Back edge stays free; a stroke can be selected, moved, resized, restyled, deleted; Undo / Redo
by the chip.

**Independent Test**: quickstart.md rows 1 – 8, 11, 12, 15 (draw two strokes, erase one, undo / redo, reopen: the
remaining stroke is in place; the PDF file's SHA-256 is unchanged).

### Surface wiring

- [X] T017 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts` add `SurfaceDrawing { selection: { kind: 'stroke'; stroke: PdfInkMark } | { kind: 'shape'; shape: PdfShapeMark } | null; clearSelection(); updateStroke(patch); deleteSelected(); recolourShape(hex); undo(); redo(); canUndo: boolean; canRedo: boolean; cancelGesture(); isSelectionAt(x, y): boolean }` and `drawing?: SurfaceDrawing` (PDF only) on `ReadingSurface`.
- [X] T018 [US1] In `source/core/src/app-models/phone-reader-tools.ts` set `shippedOnPhone: true` for `pen` and `eraser`; update the shipped-tools tests in `source/core/tests/app-models/phone-reader-tools.test.ts` ("lists … for every format": PDF now also lists `{ group: 'draw', tools: ['pen', 'eraser'] }`, EPUB / TXT / Markdown unchanged).
- [X] T019 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx` (PDF branch only): call `useReaderPdfInk({ bookId, isPdfSurface, setToast })` (`screens/Reader/logic/hooks/useReaderPdfInk.ts`) and import `../../logic/pdfInk/pdfUndoRouter` (so its store subscriptions run); read `usePdfInkPrefsStore` (`tool`, `styles`) into `inkPen = { penStyle: tool, ...styles[tool] }` like `ReaderScreen` (~L594); derive `interactionTool` from the chrome store's `activeTool` (`pen` → `'pen'`, `eraser` → `'eraser'`, `shape` → `'shape'`, else `'select'`) instead of the constant `TOOL` for the PDF renderer; pass `inkStrokes={pdfInk.strokes}`, `selectedInkId={pdfInk.selectedId}`, `inkPen`, `onInkStroke={pdfInk.commitStroke}`, `onInkSelect={pdfInk.select}`, `onInkMove={pdfInk.moveStroke}`, `onInkResize={pdfInk.resizeStroke}`, `eraserMode={chrome.eraserMode}`, `onInkErase={pdfInk.eraseStrokes}`, `onInkPartialErase={pdfInk.applyPartialErase}`, `coarseHandles` — and NO `renderInkToolbar`. Build `surface.drawing` (T017) from `pdfInk` + `pdfUndo` / `pdfRedo` / `pdfCanUndo` / `pdfCanRedo` (re-read whenever `pdfInk.strokes` or `pdfHighlights.highlights` change) + `pdfApiRef.current?.cancelGesture` / `isSelectionAt`. Ink strokes are NOT added to `surface.marks` (Notes list, as on the computer).
- [X] T020 [US1] Run `npm run mobile:typecheck:web` and `npm run typecheck`.

### Touch rules (FR-008)

- [X] T021 [US1] In `source/app/screens/Reader/phone/logic/usePhonePageGestures.ts` extend the main-document touch handling while `twoFingerAllowed()` (a Draw tool is active): on the second finger call a new option `onTwoFingerStart?.()` (the screen passes `surface.drawing.cancelGesture`), then on each move classify with core `classifyTwoFingerMove(start, now, { view, zoomEdge: o.zoomEdge?.() ?? null })` and act through new options: `'pinch'` → `onPinch(scale, midpoint)`, `'pan'` → `onPan(dx, dy)` (deltas since the last move), `'swipe-next' | 'swipe-prev'` → `o.turn(...)` once per gesture (keep 020-1's existing behaviour for a fitted Page view). Also skip one-finger page gestures for a press where a new option `isSelectionAt?.(x, y)` is true (like `startedOnMarkOrLink`).
- [X] T022 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx` wire T021: `onTwoFingerStart` → `surface.drawing?.cancelGesture()`; `onPinch(scale, mid)` → the zoom viewport's `applyFocalZoom(clampZoom(zoomAtStart × scale), focalFromClient(mid.x, mid.y))` (get the handle through a new `surface.zoom.viewport()` accessor or an equivalent exposed by `useReadingSurface`, keeping `zoom.zoomViewportRef` private to the surface); `onPan(dx, dy)` → `scrollBy(-dx, -dy)` on the viewport element; `isSelectionAt` → `surface.drawing?.isSelectionAt`.
- [X] T023 [US1] In `MobileReaderScreen.tsx` add the edge band: while `isDrawTool(activeTool)`, a capture-phase `pointerdown` listener on `surfaceRef.current` calls `event.stopPropagation()` (and `preventDefault()`) when core `startsInSystemEdge(event.clientX, window.innerWidth)` — the renderer then never starts a stroke there; removed when no Draw tool is active.
- [X] T024 [US1] In `MobileReaderScreen.tsx` add the selection guard: while `surface.drawing?.selection` is non-null, a non-passive `touchstart` listener on `surfaceRef.current` calls `preventDefault()` when `surface.drawing.isSelectionAt(touch.clientX, touch.clientY)` (no native scroll / zoom while a stroke is moved or resized); removed when nothing is selected.

### Selection panel, Undo / Redo, options

- [X] T025 [P] [US1] In `source/app/screens/Reader/phone/components/MobileReaderIcons.tsx` add `pen` (freehand curve), `eraser`, `shape` (square + circle), `undo`, `redo` in the file's style; map `pen` / `eraser` / `shape` in `components/phoneToolMeta.ts` `toolIcon`.
- [X] T026 [US1] Create `source/app/screens/Reader/phone/components/MobileDrawingSelectionSheet.tsx` (a `MobileSheet` with `dim={false}`, layer `drawingSelection`): for a stroke — title `reader.chrome.ink.selectedStroke`; style radio group of the four `INK_PEN_STYLES` (`reader.chrome.ink.styles.*`); colour (`MobileHexColorPicker`); thickness slider over `INK_PEN_PRESETS[style].widthMin … widthMax` labelled `reader.chrome.ink.thickness` with the value as `reader.chrome.ink.points` (`inkWidthToPoints`); opacity slider over `opacityMin … opacityMax` labelled `reader.chrome.ink.opacity`, replaced by the text `reader.chrome.ink.penOpaque` for the Pen; Delete (`reader.chrome.ink.deleteStroke`). Each change calls `surface.drawing.updateStroke(patch)` ONCE when the slider is released (one undo step, like `PdfInkPanel`); every control ≥ 44 × 44 pt, `<input type="range">` with a label. Back (`useBackClose`) and the sheet's close = `surface.drawing.clearSelection()`. Leave a `shape` branch for T033.
- [X] T027 [US1] In `MobileReaderScreen.tsx` open / close layer `drawingSelection` from `surface.drawing?.selection` (same pattern as the `mark` layer) and render `MobileDrawingSelectionSheet` while it is open; when the layer closes by a tap (`tap-middle`) clear the selection.
- [X] T028 [US1] In `source/app/screens/Reader/phone/components/MobileActiveToolChip.tsx` add optional props `drawing?: { canUndo; canRedo; undo; redo }`; when present render two buttons after the chip (icons `undo` / `redo`, labels `common.actions.undo` / `redo`, `disabled` from `canUndo` / `canRedo`, ≥ 44 × 44 pt); `MobileReaderScreen.tsx` passes `surface.drawing` while `isDrawTool(activeTool)`.
- [X] T029 [US1] Create `source/app/screens/Reader/phone/components/MobileDrawOptions.tsx` and route to it from `components/toolOptions.tsx`: `pen` → style radio group (`INK_PEN_STYLES`, `reader.chrome.ink.drawingStyle`) + that style's colour / thickness / opacity (same controls as T026, writing `usePdfInkPrefsStore` `setTool` / the per-style setters — check its exported actions); `eraser` → a radio group (`reader.phone.drawing.eraserMode`) of `reader.chrome.strip.strokeEraser` / `partialEraser` with their `…Hint` texts, writing `phoneReaderChromeStore.setEraserMode`. Shapes come in T034.
- [X] T030 [US1] Run `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint`, `npm run sdk:test`, `npm run mobile:test`; fix every error in the touched files.
- [ ] T031 [US1] Device pass: `npm run android`, quickstart.md rows 1 – 8, 11, 12, 15 on a PDF; note each result in the commit message.

**Checkpoint**: US1 complete — Freehand and the Eraser ship.

---

## Phase 4: User Story 2 — Add shapes (Priority: P2)

**Goal**: rectangle / ellipse / line / arrow from the Shapes tool; tap a shape to select it (handles, colour, Delete);
shapes in the Notes list.

**Independent Test**: quickstart.md rows 9, 10, 13, 14 (add an arrow and a rectangle, resize the rectangle, undo once,
reopen: both in place; the Notes list shows them).

- [X] T032 [US2] In `source/core/src/app-models/phone-reader-tools.ts` set `shippedOnPhone: true` for `shape`; update the tests in `source/core/tests/app-models/phone-reader-tools.test.ts` (PDF draw group `['pen', 'shape', 'eraser']`, catalogue order).
- [X] T033 [US2] In `useReadingSurface.tsx` (PDF branch): build `pdfShapes` from `pdfHighlights.highlights` exactly like `ReaderScreen` (~L670–680: `isShapeStyleKind`, `h.shape`, `rects[0]`, `pageIndex = page − 1`) and pass `shapes={pdfShapes}`, `selectedShapeId` (the focused row when it is a shape), `onShapeSelect` (select → `pdfHighlights.focusHighlight(id)`, null → clear it), `shapePen` from `usePdfShapePrefsStore` (`kind`, `colorHex`, `width`, `opacity`), `onShapeCreate={(pageIndex, kind, geometry) => pdfHighlights.createShape(pageIndex, kind, geometry, { colorHex, opacity })}`, `onShapeResize={pdfHighlights.updateShapeGeometry}` — NO `renderShapeToolbar`. Selecting a shape clears the stroke selection and the other way round. `surface.drawing.selection` reports a selected shape; `recolourShape(hex)` = `pdfHighlights.updateHighlightColor(id, shapeColorHex(hex, shapeOpacityOf(old.colorHex)))` ("the colour edit keeps the shape's opacity"); `deleteSelected` deletes the shape row. `surface.marks` (Notes list) now = text marks + shapes; `openMark(id)` of a shape = jump to it and select it (never `MobileMarkSheet`); shapes stay out of `annotations` (text painting) as today.
- [X] T034 [US2] In `MobileDrawingSelectionSheet.tsx` implement the `shape` branch: title `reader.phone.drawing.selectedShape`; colour (`MobileHexColorPicker`, value `shapeStrokeHex(shape.colorHex)`) → `recolourShape`; Delete (`reader.phone.drawing.deleteShape`); nothing else (as on the computer). In `MobileDrawOptions.tsx` add `shape` → kind radio group (`PDF_SHAPE_KINDS`, `reader.chrome.shape.shapeType`, `reader.chrome.shape.kinds.*`) + colour / thickness (`PDF_SHAPE_MIN_STROKE … PDF_SHAPE_MAX_STROKE`) / opacity (0.05 – 1) writing `usePdfShapePrefsStore` `setKind` / `setColor` / `setWidth` / `setOpacity`.
- [X] T035 [US2] In `source/app/screens/Reader/phone/components/MobileMarksSheet.tsx` make sure a shape row shows its kind name (`reader.chrome.shape.kinds.*`) and page, and a tap calls `onOpenMark` → the surface selects it (T033); check that `MobileMarkSheet` never opens for a shape.
- [X] T036 [US2] Run `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint`, `npm run sdk:test`, `npm run mobile:test`; fix every error in the touched files.
- [ ] T037 [US2] Device pass: quickstart.md rows 9, 10, 13, 14; note each result in the commit message.

**Checkpoint**: US2 complete — Shapes ship.

---

## Phase 5: Polish & cross-cutting

- [X] T038 [P] Add a section "Drawing (spec 020-3)" to `docs/implementation_plan/phone_reader.md`: the computer's renderer props / stores reused, Mobile Ink storage (shared statements, Main's validation, no migration), two-finger rule + draft cancel, edge band, selection guard + `coarseHandles`, `MobileDrawingSelectionSheet`, Undo / Redo by the chip (`pdfCanUndo` / `pdfCanRedo`), `eraserMode` in the chrome state, the four parity corrections.
- [X] T039 [P] In `CLAUDE.md`: extend the phone reader paragraph with one sentence on 020-3 (Freehand / Eraser / Shapes on PDF exactly as the computer; other apps' graphic objects view-only; Undo / Redo by the chip); update the Mobile bridge bullet so PDF ink is no longer listed as unavailable (only the PDF file sync is).
- [X] T040 Run `npm run check`; confirm `git diff --stat` shows the shared renderer / router changed only by optional additions and nothing else under `source/app/screens/Reader/components/` or `source/app/platforms/electron/` changed.
- [X] T042 Review fix (2026-12-03): a selected stroke did not move by body drag on the phone — `PdfRenderer` moves a stroke in Hand mode only. Optional prop `moveSelectedInkInSelect` (phone only) lets the Select mode move the SELECTED stroke; spec corrected: shapes have no body move on the computer, so not on the phone either. Also: picking a tool clears the drawing selection; opening a shape from the Notes list closes the list.
- [X] T041 Set **Status** in `specs/020-phone-reader-tools/020-3-pdf-drawing/spec.md` to "Implemented" (noting any device pass still open) and commit + push to the working branch.

---

## Dependencies & execution order

- Phase 1 → Phase 2 → Phase 3 (US1) → Phase 4 (US2) → Phase 5.
- Phase 2: tests T002 – T006 (parallel) first; then T007 → T008 → T009 (same Mobile files, in order); T010, T011, T012,
  T014, T015 in parallel; T013 alone (big file); T016 last.
- US1: T017 → T018 → T019 → T020 → T021 → T022 → T023 → T024 (screen file, in order) → T025 ∥ → T026 → T027 → T028 →
  T029 → T030 → T031.
- US2 depends on US1's surface wiring (T019) and selection sheet (T026): T032 → T033 → T034 → T035 → T036 → T037.
- Phase 5: T038 ∥ T039 → T040 → T041.

## Parallel examples

```text
# Phase 2 tests
T002 stores.test.ts (ink) · T004 bridge.test.ts · T005 reader-gesture.test.ts · T006 phone-reader-chrome.test.ts
# Phase 2 implementation (different files)
T010 reader-gesture.ts · T011 phone-reader-chrome.ts + store · T012 phone-reader-tools.ts · T014 pdfUndoRouter.ts · T015 catalogues
# Docs
T038 phone_reader.md · T039 CLAUDE.md
```

## Implementation strategy

1. **MVP** = Phase 2 + US1 (T001 – T031): Freehand and the Eraser with their touch rules, selection and Undo / Redo —
   a complete drawing experience; ship it before Shapes.
2. **Increment** = US2 (T032 – T037): Shapes on the same wiring.
3. Device-check with quickstart.md after each story, then Polish (T038 – T041).
