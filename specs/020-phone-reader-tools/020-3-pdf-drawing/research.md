# Research: 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes)

No `NEEDS CLARIFICATION` is left in the Technical Context. The rule of the clarification session is "the phone draws
exactly what the computer draws"; the decisions below map that rule onto the code the computer already has, and say
what the phone adds only because it is touched with fingers.

## R1 — What the computer actually offers (the parity inventory, read from the code)

- **Finding** (Desktop `ReaderScreen` + stores, 2026-12-02):
  - **Freehand** (tool id `pen`, label `reader.chrome.tools.pen` = "Freehand"): four styles `INK_PEN_STYLES` (`pen`,
    `pencil`, `marker`, `brush`; core `ink/ink-pen-styles.ts`), each with its own colour / width / opacity
    (`INK_PEN_PRESETS`: ranges, Pen opacity fixed at 1), remembered in `pdfInkPrefsStore` (`readmate.pdfInkPrefs.v1`).
  - **Eraser**: `eraserMode` `'stroke' | 'partial'` held in `ReaderScreen` state (per reading session, not stored);
    ONE fixed radius (`INK_ERASER_RADIUS_PX.default`, the min / max constants are unused); acts on Ink strokes only.
  - **Shapes**: `PDF_SHAPE_KINDS` (rectangle, ellipse, line, arrow) with colour / width / opacity for the NEXT shape in
    `pdfShapePrefsStore` (`readmate.pdfShapePrefs.v1`); a shape is a `notes` row in `pdfHighlightsStore`.
  - **After drawing**: a stroke is selected by a press in Select mode → handles (move / resize, `onInkMove` /
    `onInkResize`) + `PdfInkPanel` (style, colour, thickness, opacity, Delete). A shape is selected the same way →
    handles (`onShapeResize`; body drag moves) + quick toolbar (colour keeping its opacity, Delete).
  - **Notes list**: shapes are listed (they are annotation rows); Ink strokes are NOT (decision Q3 of
    `docs/implementation_plan/pdf_freehand_ink_eraser_plan.md`).
  - **Undo / Redo**: ONE PDF history interleaving Ink (`pdfInkStore`) and annotation rows (`pdfHighlightsStore`) —
    `logic/pdfInk/pdfUndoRouter.ts` (`pdfUndo`, `pdfRedo`).
  - **Other readers' graphic objects** (`pdfGraphicsStore`): edited by writing into the file — left out on the phone
    (clarification 2, parent FR-012).
- **Decision**: the phone offers exactly this; the spec was corrected on the four points where it said more (eraser
  size, strokes in the Notes list, thickness / opacity of a saved shape, a drawing-only undo).
- **Rationale**: the user's rule; nothing new to store or to keep in step with the computer.

## R2 — Rendering and the pen itself: the shared `PdfRenderer`, unchanged for Desktop

- **Finding**: `PdfRenderer` already takes every drawing input as props (`inkStrokes`, `inkPen`, `onInkStroke`,
  `selectedInkId`, `onInkSelect`, `onInkMove`, `onInkResize`, `eraserMode`, `onInkErase`, `onInkPartialErase`,
  `shapes`, `shapePen`, `onShapeCreate`, `onShapeSelect`, `selectedShapeId`, `onShapeResize`) and picks the gesture from
  `interactionTool` (`pen` / `eraser` / `shape` / `select`). Strokes are normalized to the page box, sampled with
  `getCoalescedEvents`, painted once per frame — so rotation (re-layout) and handwriting speed are already handled.
  `renderInkToolbar` / `renderShapeToolbar` are optional.
- **Decision**: the phone passes the same props from `useReadingSurface` (the only per-format branch), with
  `interactionTool` derived from the active tool (`pen` → `'pen'`, `eraser` → `'eraser'`, `shape` → `'shape'`, else
  `'select'`). It passes NO `renderInkToolbar` / `renderShapeToolbar`: the phone shows its own selection panel (R6).
  The renderer gains only OPTIONAL additions the computer never uses (R3, R5).
- **Alternatives**: a phone-only drawing layer — rejected (two implementations of the same marks, FR-010).

## R3 — Two fingers while a Draw tool is active (FR-008)

- **Finding**: with a Draw tool the renderer sets `touch-action: none` on the pages, so the WebView neither pinches nor
  scrolls by itself; it also starts a stroke on the first finger and ignores any non-primary pointer (`isPrimary`).
  020-1 already recognizes a two-finger swipe (`recognizeTwoFingerSwipe`, `usePhonePageGestures` touch listeners).
- **Decision**: the phone drives every two-finger gesture itself:
  - a second finger cancels the one-finger draft at once (nothing saved): new optional `PdfRendererApi.cancelGesture()`
    (drops the ink / shape / eraser draft and releases capture);
  - core `reader-gesture.ts` gains `classifyTwoFingerMove(start, now, { view, zoomEdge })` → `'pinch' | 'pan' |
    'swipe-next' | 'swipe-prev' | null`: a spread change ≥ `PINCH_MAX_SPREAD_PX` is a pinch; a parallel move in Scroll
    view or on a zoomed page that can still move that way is a pan; in Page view, a fitted page (or one at its edge in
    that direction) gives the 020-1 swipe;
  - pinch → app zoom through `ReaderZoomViewportHandle.applyFocalZoom(next, focalFromClient(midpoint))` (PDF is in
    `native` zoom mode: crisp re-render, the same zoom the Appearance sheet sets); pan / scroll → `scrollBy` on the zoom
    viewport element.
- **Rationale**: `touch-action` cannot be changed in the middle of a touch, so "one finger draws, two fingers move" must
  be one handler; app zoom keeps the page coordinates the renderer reads.
- **Alternatives**: `touch-action: pinch-zoom` — rejected (the browser zoom then fights the app zoom, and one-finger
  panning of a zoomed page would still need code); drawing only after a short hold — rejected (lag, SC-004).

## R4 — The system Back gesture (FR-008, edge case)

- **Decision**: while a Draw tool is active, a press that starts within `SYSTEM_EDGE_PX` (24 px) of the screen's left or
  right edge is not given to the renderer (a capture-phase `pointerdown` listener on the reading surface stops it), so a
  stroke never starts from the system gesture area and the Back swipe stays the system's. Pure rule:
  `startsInSystemEdge(x, screenWidth)` in core.
- **Rationale**: Android gesture navigation takes edge swipes first anyway; the band makes the behaviour the same on
  3-button navigation and keeps accidental edge strokes out.

## R5 — Selecting, moving and resizing with a finger (clarification 4)

- **Finding**: in Select mode the renderer already selects a stroke / shape on a press (`beginInkMove`, shape hit test)
  and moves / resizes it while the pointer is held. On a phone a one-finger drag would also scroll natively (Scroll view)
  or be classified as a page swipe (Page view); the renderer's handles are mouse-sized.
- **Decision**:
  - new optional `PdfRendererApi.isSelectionAt(x, y)`: true over the selected stroke / shape or one of its handles;
  - while something is selected, the phone adds a non-passive `touchstart` listener on the surface that calls
    `preventDefault()` when the touch starts where `isSelectionAt` is true (no native scroll / zoom for that touch), and
    `usePhonePageGestures` ignores such a press (no page turn);
  - new optional renderer prop `coarseHandles` (phone only): handle hit areas of at least 44 × 44 pt (22 px radius); the
    painted handle size may stay as is.
  - Deselect: a tap on blank page (the renderer's own blank handling clears the selection) or Back (`useBackClose` on the
    selection panel).
- **Rationale**: the renderer's selection code is reused as is; only the touch-specific parts are added, behind flags.

## R6 — The selection panel and the tool options on the phone

- **Decision**:
  - selected stroke → `MobileDrawingSelectionSheet` (non-dimmed bottom sheet, layer `drawingSelection`): style (4),
    colour (`MobileHexColorPicker`), thickness and opacity sliders with the style's preset ranges, Delete — each change
    = `pdfInkStore.updateStroke` (one undo step each, as `PdfInkPanel`);
  - selected shape → the same sheet with colour (opacity kept: `shapeColorHex(hex, shapeOpacityOf(old))`) and Delete;
  - tool options (020-1 long-press on the chip / row, `ToolOptions`): Freehand = style + that style's colour / thickness /
    opacity (`pdfInkPrefsStore`); Shapes = kind + colour / thickness / opacity (`pdfShapePrefsStore`); Eraser = Stroke /
    Partial. `hasOptions` becomes true for `pen`, `shape`, `eraser` (core `PHONE_TOOLS`).
  - the eraser mode lives in the phone chrome state (`eraserMode`, reset by `open-book`) — the computer's per-session
    rule, no new store.
- **Rationale**: the same stores and the same edits as the computer; phone controls are ≥ 44 pt and named.
- **Alternatives**: reuse `InkStyleControls` / `PdfInkPanel` — rejected (mouse-sized, system colour input; the phone has
  its own hex picker from 020-1).

## R7 — Undo / Redo by the chip (clarification 3)

- **Decision**: two buttons next to `MobileActiveToolChip` while a Draw tool is active, calling `pdfUndo` / `pdfRedo`;
  their disabled state comes from two new read-only exports of the router, `pdfCanUndo()` / `pdfCanRedo()`, re-read when
  either store changes.
- **Rationale**: the computer's one history (R1); the router already orders the two stores' edits.

## R8 — Storage on the phone (no migration)

- **Finding**: Desktop keeps Ink strokes in the same `notes` table (`type: 'ink'`, `overlayCodec.buildInkNoteJson` /
  `inkFromRow`, statements `selectInk` / `upsertInk` / `deleteInk` in core `db/overlay/statements.ts`). The phone's
  `overlay.listInk` answers `[]` and `saveInk` / `deleteInk` are `NOT_AVAILABLE_ON_PLATFORM`; shapes are refused because
  `MOBILE_WRITABLE_STYLE_KINDS` lists text markup only.
- **Decision**: the Mobile `overlay-store` gains `listInk` / `saveInk` / `deleteInk` on those shared statements and codec,
  the bridge validates exactly as Main's `overlay:saveInk` (`parseLocatorRef`, `parsePdfInkRef`, `isConsistentPdfInk`,
  colour, `0 < opacity ≤ 1`); `MOBILE_WRITABLE_STYLE_KINDS` adds `rectangle`, `ellipse`, `line`, `arrow` with Main's shape
  check (a shape kind must carry `pdfAnnotation.shape`, `line` / `arrow` must carry endpoints, nothing else may). Same
  mobile schema (`notes` exists in `001_baseline.sql`): no migration. Nothing is written into the PDF (FR-012) — the
  phone has no file sync.
- **Rationale**: the same rows and validation on both hosts (FR-010); contract fixtures in `source/core/tests/contracts/`
  keep them identical.

## R9 — Notes list and painting on the phone

- **Decision**: `useReadingSurface` keeps painting text markup through `annotations` and now paints shapes through
  `shapes` (built like Desktop's `pdfShapes`); `surface.marks` (the Notes list) lists text marks AND shapes, never Ink;
  `openMark` of a shape jumps to it and selects it (`focusHighlight`), never the text mark sheet.

## R10 — Shipping

- **Decision**: `PHONE_TOOLS` `pen`, `eraser`, `shape` → `shippedOnPhone: true` (PDF only), `hasOptions: true`;
  `typewriter` stays for 020-4. CLAUDE.md's "PDF ink … do not exist on Mobile" line is updated.
