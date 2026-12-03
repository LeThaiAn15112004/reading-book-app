# Phone reader (spec 019) — implementation map

Spec: `specs/019-mobile-reader-redesign/` (spec, plan, research R1–R13, contracts, quickstart, tasks).

The phone reader keeps the shared reading engine (renderers, stores, core hooks) and rebuilds the chrome around it on
two holders: ONE reading surface and ONE chrome store. No migration, no new IPC channel, no Main change.

## Core (pure, `source/core/src/app-models/`)

| Module | What | Tests |
|---|---|---|
| `phone-reader-chrome.ts` | `reduceChrome(state, event)`: bars, ordered layer stack (`selection · toc · marks · appearance · mark · confirm`), slider flag, toast, top inset; `swipesAllowed`, `idleTimerRunning`; `CHROME_IDLE_MS` 4 s, `CHROME_TOAST_MS` 2.4 s | `tests/app-models/phone-reader-chrome.test.ts` |
| `reader-gesture.ts` | Two separate recognizers — `recognizeTap` (single tap: < 10 px, < 350 ms; edge / middle) and `recognizeSwipe` (page-turn swipe) — ranked by `classifyGesture` (swipe > tap > none; thresholds of R2), and `isSwipeCandidate` (the page follows the finger) | `tests/app-models/reader-gesture.test.ts` |
| `paged-selection-scroll.ts` | EPUB Page view, selecting across pages: `selectionEdgeAt` (the selection's moving end is on the last lines of the page / past it — or the first lines / before it when selecting backwards) + page-boundary helpers. `renderers/epub/epubjs/selection-page-snap.ts` (Desktop too) locks every scroll the browser makes while the drag lasts (epub.js's box, the boxes around it, the section document) and turns ONE whole page after the end has stayed at the edge for 500 ms (`SELECTION_EDGE_DWELL_MS`); the page is never left between two pages. Accepted limits: a selection never crosses a section (chapter) boundary — each section is its own iframe; after a turn Android may not move the selection onto the new page until the finger moves a little | `tests/app-models/paged-selection-scroll.test.ts` |
| `reader-place.ts` | `chapterNameFor` (last contents entry at or before the place), `placeFor` (FR-010a per format / view), `bookmarkLabelFor` | `tests/app-models/reader-place.test.ts` |

## Shared UI

- `screens/Reader/logic/readerPlace.ts` — the book's own contents as `ContentsEntry[]` (EPUB: spine index via the new
  `EpubRendererApi.getSpineHrefs()`; PDF: outline page; Markdown: heading index), `currentChapterName`,
  `formatPlaceDetail`. Used by Desktop `ReaderScreen` (new bookmark labels) and the phone. `useReaderBookmarks` now
  prefers the caller's label over `epubNav.label` (which can be a file name). `FAKE_CHAPTERS` only for the demo surface.
- Optional renderer props (Desktop unchanged when absent): `TxtRenderer` editing callbacks + `onSelectionChange`;
  `EpubRenderer.onPagePointer` (frame pointer stream in outer coordinates; sets `touch-action: pan-y pinch-zoom` on the
  frame); `PdfRenderer.tapZones` (false = blank click reports only `onBlankClick`).
- Mark stores open by identity: `openHighlight(id)` (PDF / Markdown / TXT, rect optional), EPUB `openHighlightById(id)`.
- `useReaderNavigation.highlightShortcutsRef` is optional (the phone has no keyboard shortcuts).
- `hooks/app/backCloseStore.ts` steps over the history entry of a layer that closed under another one.

## Phone (`screens/Reader/phone/`)

| File | Role |
|---|---|
| `logic/useReadingSurface.tsx` | The ONLY per-format branch: builds `ReadingSurface` (`logic/readingSurface.ts`) and the renderer element from `useReaderCore`, `useReaderAnnotations`, `useReaderTxt`, `usePdfSelectionMenu`, `useReaderZoomControls`. PDF Page / Scroll from `book.prefs.viewMode` (Page = `flow="paged"`, fitted to the screen) |
| `logic/phoneReaderChromeStore.ts` | zustand, session-only: chrome state (core reducer) + the idle / toast timers + the renderers' live values (Markdown headings, pending selections, text percent). Reason in `specs/008-shared-core-architecture/contracts/phone-ui.md` |
| `logic/usePhonePageGestures.ts` | Touches (main document) + EPUB frame pointers → classifier; finger-following transform on the page wrapper. Page view: every tap is decided here (one tap rule), the renderer only answers a hit test when the finger goes down (`isMarkAt`: EPUB marks, PDF `isTargetAt` — marks, notes, icons, strokes) and its blank click only closes its own UI. Scroll view: the renderers report taps on their surface; only taps no renderer covers are acted on here |
| `MobileReaderScreen.tsx` | Composition only: bars, sheets, selection bar, mark sheet, toast; layers follow the surface |
| `components/*` | `MobileReaderBars` (one-row bottom bar, fade, slider commits once), `MobileAppearanceSheet` (theme = app setting, view, zoom, text), `MobileSelectionBar` (one step), `MobileMarkSheet` (+ delete confirm layer), `MobileMarksSheet`, `MobileTocSheet`, `MobileSheet` (`useBackClose`), `MobileReaderIcons`, `useLiveSelection` (auto-requests the renderer's selection menu once a selection is stable) |

## Tools entry (spec 020-1)

`specs/020-phone-reader-tools/020-1-tools-entry/` (spec, plan, contracts, quickstart). How a later 020 sub-feature adds
its tool:

1. **Ship it**: set `shippedOnPhone: true` for its id in core `app-models/phone-reader-tools.ts` (`PHONE_TOOLS`,
   catalogue order = the computer's toolbar order). Formats, group and `kind` (`mark` / `draw` / `action`) are already
   there; give it `hasOptions: true` if it has options.
2. **Availability**: when it cannot run right now, report it in `useReadingSurface` →
   `tools.availability[id] = { status: 'unavailable', reasonKey, fix? }`; a `fix.run()` resolving `true` closes the
   "Fix it" dialog (`MobileToolFixDialog`).
3. **Options**: add a case to `components/toolOptions.tsx` (`ToolOptions`); the chip (long-press or its name) and a
   long-press on its Tools row open it.
4. **Icon / label**: `components/phoneToolMeta.ts` (labels reuse `reader.chrome.tools.*`), icon in `MobileReaderIcons`.

| Piece | Where |
|---|---|
| Catalogue, listing, kinds | core `app-models/phone-reader-tools.ts` (`toolsForFormat`, `isMarkTool`, `isDrawTool`) |
| Active tool, layers `tools` / `toolOptions` / `toolFix` | core `app-models/phone-reader-chrome.ts` (`tool-pick { withOptions }`, `tool-clear`, `oneFingerTurnsAllowed`, `twoFingerTurnsAllowed`) |
| Two-finger page turn | core `reader-gesture.ts` `recognizeTwoFingerSwipe` (spread change ≥ `PINCH_MAX_SPREAD_PX` = pinch) → `usePhonePageGestures` `twoFingerAllowed` |
| Mark text tool marks at once | `useReadingSurface` (`markTool` effect, guard reset when the selection clears; `selection` is null while it is active) |
| One current colour per format | `surface.lastColorHex` / `surface.setMarkColor` (the format store's `lastUsedColorHex`); `MobileHexColorPicker` shared by `MobileSelectionBar` and `ToolOptions` |
| UI | `MobileToolsSheet`, `MobileActiveToolChip` (+ `ActiveToolAnnouncer`), `MobileToolFixDialog`, Tools button in `MobileReaderBottomBar` |
| Touch decisions (pure, tested) | core `rowTapAction`, `longPressAction('row' \| 'chip')`, `runToolFix` (false / throw / reject = failed), `fixDialogStillNeeded` (the screen closes the `toolFix` layer when its tool is no longer fixable-unavailable), `autoMarkStep` (each selection marked once; forgotten when it clears) |

Today the six Mark text tools are shipped (020-2 added Squiggly / Replace / Insert), so the panel shows the Mark text
group alone; the two-finger turn and "Fix it" are covered by core tests until 020-3 / 020-6 / 020-7 ship tools that use
them.

## More text marks (spec 020-2)

`specs/020-phone-reader-tools/020-2-more-text-marks/` — Squiggly, Replace and Insert from the selection bar and the
Tools panel, in EPUB, PDF, TXT and Markdown.

| What | Where |
|---|---|
| Kinds, text rule, Insert per format (pure, tested) | core `app-models/phone-text-marks.ts`: `LINE_MARK_KINDS` / `TEXT_MARK_KINDS`, `isLineMarkKind` / `isTextMarkKind`, `normalizeMarkText` (ends trimmed, empty = no mark), `insertShapeFor` (pdf, md → caret; epub, txt → range), `INSERT_MARK_COLOR` `#ec407a`, `pdfInsertPointAtSelectionEnd` (last rect of the last page), `mdInsertContextAtEnd` (32 chars each side) |
| Line-style popover | `MobileSelectionBar`: ONE button → Underline · Squiggly · Strikethrough beside the column (`role="menu"`), one popover at a time (colour or line), Back closes it first. Column: colour · highlight · line style · replace · insert · note · copy · close |
| Text first, one save | `SurfaceSelection.beginText(kind)` (`useReadingSurface` `beginTextMark`) takes a SNAPSHOT of the pending selection (EPUB `pendingSelection` + `selectionMenu`, PDF `pdfSelectionMenuStore.menu`, Markdown `live.mdSelection`, TXT `live.txtSelection`) and returns a `PendingTextMark { kind, commit(text), restore() }`. `commit` makes the mark from the snapshot WITH its text: the four shared stores take an optional trailing `note` (EPUB `createHighlight(colorHex, styleKind, note?)`, PDF / MD / TXT `createFromSelection(selection, styleKind, anchor?, note?)`; with a note the row is saved with it and no note popup opens — the computer never passes it) |
| Insert per format | PDF / Markdown: a caret at the selection's end through the stores' own `beginInsert` + `commitInsert` (PDF point from the last selection rect + the page box aspect; Markdown point = `selection.end`); EPUB / TXT: the range row of kind `insert` (dashed underline). Always `INSERT_MARK_COLOR`; the current colour is put back after an EPUB / TXT Insert |
| Input bar | layer `markText` (core `ChromeLayer`; Back / a tap on the page / Cancel close it = no mark) + `MobileMarkTextBar` (bottom offset follows `visualViewport`, so it sits above the keyboard; Done disabled while `normalizeMarkText` is null; Enter = Done). `MobileReaderScreen` closes the `selection` layer BEFORE opening `markText` (a layer closes every layer above it) and hides the selection bar while it is open; ONE cleanup effect handles every close without Done: from the bar → `restore()` (the selection bar is back), from a tool → the selection is dropped, the tool stays |
| Tools panel | `squiggly` / `replace` / `insert` `shippedOnPhone: true`. Squiggly marks at once (a line kind, the 020-1 `markTool` path); Replace / Insert: the same once-per-selection guard calls `SurfacePageEvents.onTextMarkRequest(pending)` and the screen opens the input bar |
| Mark panel | `MobileMarkSheet`: style switch = the four line kinds, only for a line-kind mark; Replace / Insert: no switch, the note field is labelled with the computer's "Replace with…" / "Text to insert…", an emptied text is never saved |
| Icons | `MobileReaderIcons` `squiggly`, `replace`, `insert` (also `toolIcon`) |

## Drawing (spec 020-3)

`specs/020-phone-reader-tools/020-3-pdf-drawing/` — on PDF the phone draws exactly what the computer draws: Freehand
(Pen / Pencil / Marker / Brush), the Eraser (Stroke / Partial, one fixed size), Shapes (rectangle / ellipse / line /
arrow), and a stroke or shape selected afterwards. Other apps' graphic objects are shown only (the phone never writes
into the PDF).

| What | Where |
|---|---|
| Drawing itself | the shared `PdfRenderer` with the computer's props, passed by `useReadingSurface` (PDF branch): `inkStrokes` / `inkPen` / `onInkStroke` / `onInkSelect` / `onInkMove` / `onInkResize` / `eraserMode` / `onInkErase` / `onInkPartialErase`, `shapes` / `shapePen` / `onShapeCreate` / `onShapeSelect` / `onShapeResize`; `interactionTool` from the active tool; NO floating toolbars |
| Stores (the computer's) | `pdfInkStore` (via `useReaderPdfInk`), `pdfInkPrefsStore`, `pdfShapePrefsStore`, `pdfHighlightsStore` (shapes are its rows), `pdfUndoRouter` (ONE PDF history; `pdfCanUndo` / `pdfCanRedo` read-only exports for the buttons) |
| Storage on the phone | `platforms/native/stores/overlay-store.ts` `listInk` / `saveInk` / `deleteInk` on core `overlayStatements` + `overlayCodec` (no migration); `bridge/overlay.ts` validates like Main's `overlay:saveInk`; shapes accepted with Main's shape rule (`MOBILE_WRITABLE_STYLE_KINDS`; text marks alone in `MOBILE_TEXT_MARK_KINDS`, also used by `txt.commit`) |
| Two fingers (FR-008) | the renderer blocks the browser's pinch / scroll while drawing (`touch-action: none`), so `usePhonePageGestures` reads two fingers: the second finger calls `onTwoFingerStart` → `PdfRendererApi.cancelGesture()` (the stroke is dropped, nothing saved), then core `classifyTwoFingerMove` → `pinch` (`surface.zoom.pinchTo` → `applyFocalZoom`), `pan` (`surface.zoom.panBy` → `scrollBy`), or the 020-1 swipe when the fingers lift (a zoomed page only at the edge already reached) |
| System Back edge | `MobileReaderScreen`: while a Draw tool is active, a capture `pointerdown` within core `SYSTEM_EDGE_PX` (24 px) of either screen edge never reaches the renderer |
| Taps while drawing | a tap is a dot / an Eraser or Shape press, never a bars toggle (both tap paths return early while a Draw tool is active and nothing is open); the chip's ✕ goes back to normal reading |
| Selecting | in normal reading a tap selects (the renderer's Select mode); a selected STROKE also moves by body drag there through the phone-only prop `moveSelectedInkInSelect` (the computer moves strokes in Hand mode only; a shape has no body move on either host — its handles resize it); `coarseHandles` gives 44 × 44 pt handle targets; `PdfRendererApi.isSelectionAt` drives a non-passive `touchstart` guard (no native scroll) and makes `usePhonePageGestures` skip the press; layer `drawingSelection` + `MobileDrawingSelectionSheet` (NO backdrop, so the selection can still be dragged): stroke = style · colour · thickness · opacity · Delete, shape = colour (opacity kept) · Delete; colour changes settle after 400 ms (`useSettledColor`) so a drag is one edit; Back / ✕ / a tap on blank page deselect |
| Undo / Redo | two buttons after `MobileActiveToolChip` while a Draw tool is active |
| Options | `MobileDrawOptions` (via `toolOptions.tsx`): Freehand = style + that style's colour / thickness / opacity; Shapes = kind + colour / thickness / opacity; Eraser = Stroke / Partial (`eraserMode` in the chrome state, reset per book like the computer's per-session state) |
| Notes list | text marks + shapes (kind name + page); a shape row jumps to it and selects it; strokes are not listed |

## Typewriter (spec 020-4)

`specs/020-phone-reader-tools/020-4-typewriter/` — the computer's Typewriter on PDF (create by tap / drag, type,
per-range formatting, select / move / resize / edit / delete, defaults), never written into the PDF from the phone.

| What | Where |
|---|---|
| Reused as is (the computer's) | core `src/typewriter/*` (model, `editText`, layout); `PdfRenderer` Typewriter props + `PdfTypewriterLayer` / `Selection` / `Editor`; stores `typewriterEditorStore` (the session + its own typing undo), `pdfTypewriterPrefsStore` (defaults, already in Reset App Settings), `pdfHighlightsStore.createTypewriter / updateTypewriter / formatTypewriter`, `typewriterFormatValues`, `fitTypewriterBox`; fonts via `typewriterFonts.ts` (loaded once a PDF has notes or the tool is picked) |
| Wiring | `useReadingSurface` (PDF branch) ports `ReaderScreen`'s Typewriter wiring without the right sidebar: `pdfTypewriters`, commit (blank new note discarded, a text that cannot fit keeps the session with `reader.pdf.toast.doesNotFit`), move / resize, edit (the note is deselected first: its panel would cover the format row), `surface.typewriter` (`session`, `commit`, `edit`, `formatNote`, `formatSessionSize` — a size that would make a range / empty box leave the page is refused with the computer's message); the tool / book change / unmount commit |
| Input mode | `logic/typewriterInputMode.ts` `TYPEWRITER_INPUT_MODE`, picked by the keyboard trial (`/spike/typewriter`, dev build only, `source/app/spikes/typewriter-keyboard/`). `field` (default until the trial passes in place): `MobileTypewriterTextField` — a real `<textarea>` above the keyboard; each `input` → `fieldInputEdit` (core `diffTextEdit` → `editText` with the pending style) → ONE `typewriterEditorStore.change`; its selection drives the session's; the page paints the session with `MobileTypewriterDraft` (same layout as a saved note). `inPlace`: `PdfTypewriterEditor` on the page, as on the computer |
| Format row | `MobileTypewriterFormatRow`, fixed above the keyboard (`useKeyboardOverlap`, shared with the 020-2 input bar): B · I · U · S (`toggleFlag`) · Colour · Size · Alignment (cycles with core `nextTypewriterAlign`) · "Aa" · Done; every press cancels `pointerdown` so the editor / field keeps focus and selection. Colour / Size / "Aa" open `MobileTypewriterSessionSheet`; closing it calls `rebuild()` (focus back on the note) |
| Style controls | `MobileTypewriterStyleControls` (font family, size list, colour + HEX, B / I / U / S, alignment; italic disabled with `reader.sidebar.typewriter.noItalic`), targets `session` ("Aa"), `note` (Properties in `MobileDrawingSelectionSheet`: one history step per change), `defaults` (the tool's options, `MobileDrawOptions`) |
| Chrome | layer `typewriterEdit` (core `phone-reader-chrome.ts`) while a session is open: a tap on the page / Back / Done commit; the tap that committed (the renderer commits on the press) is not also a page tap. Caret reveal: core `scrollToRevealCaret` on `visualViewport` changes and caret moves → `surface.zoom.panBy` (never a turn) |
| Undo / Redo | while a session is open the chip's pair (also shown alone when no tool is active, `MobileUndoRedoChip`) is the session's typing history; otherwise the ONE PDF history; the buttons never take focus |
| Renderer (optional, phone only) | `typewriterToolbar={false}` (no compact toolbar), `coarseHandles` passed to `PdfTypewriterSelection` (44 × 44 px targets), `typewriterEditOnTap` (a tap on the selected note edits it with the tool on too); `isSelectionAt` covers `[data-tw-selected]` / `[data-tw-handle]`, `cancelGesture` drops a creation drag |
| Storage | `MobileOverlayStore`: `typewriter` in `MOBILE_WRITABLE_STYLE_KINDS` with Main's rule (doc required and only on this kind, `isValidTypewriterText`, `isValidTypewriterBox`, `isTypewriterColor`); its text is stored untrimmed (bridge + store), as Desktop's store does |
| Notes list | Typewriter rows (kind name + page + text); a row jumps to the note and selects it |

## Mobile bridge

`platforms/native/bridge/txt.ts` `txt.commit` — marks only (contract `contracts/mobile-txt-commit.md`), rows written
by `MobileOverlayStore.commitTxtAnnotations` in one host transaction. Tests: `platforms/native/tests/txt-commit.test.ts`.

## Not verified yet (device)

The quickstart's device rows — R2 gate D1–D4 (swipe vs. long-press selection on the real WebView), finger-following
on EPUB frames, zoomed-PDF edge swipes, TalkBack — have not been run. If D1–D3 fail only while the page follows the
finger, take the fallback of research R2 (slide on release) and record it in `plan.md`.

Spec 020-4: the keyboard trial (quickstart.md T1 / T2, Gboard + Samsung Keyboard) and the device rows 1 – 16 have not
been run; the input mode stays `field` until T1 passes. Fonts' memory on a low-memory phone is still to be measured
(research R9). In Page view a note at the very bottom of a page fitted to the screen can only be revealed when the
WebView resizes for the keyboard (the zoom viewport then scrolls); check it on the device pass (row 3).
