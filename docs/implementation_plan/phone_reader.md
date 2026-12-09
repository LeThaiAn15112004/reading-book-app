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

## Translate (spec 020-7)

`specs/020-phone-reader-tools/020-7-translate/` — Translate a selection on the phone with the computer's models, on the
device only; plus the computer's FR-018i change (a model download outlives the panel).

| What | Where |
|---|---|
| Engine | `platforms/native/translation/translation.worker.ts` (module Web Worker) → `translation-worker-core.ts` (one resident model, a loading one is parked on a pair switch — the computer's rule; `release`, `unloadIdle`, idle unload after 5 min) → `web-translation-engine.ts`: transformers.js web + ONNX Runtime WASM (`numThreads = 1`, no proxy), `dtype: 'q8'`, `allowRemoteModels = false`, `useBrowserCache = false`, `local_files_only`, `localModelPath = {loopback}/models/{token}/`. `vite.native.config.ts` aliases `onnxruntime-web/webgpu` to the WASM-only bundle (the WebGPU one ships a 27 MB asyncify WASM); the `.mjs` + `.wasm` are `?url` assets of the worker only |
| Manifest | core `config/translation-model-manifest.ts` (generated by `npm run translation:manifest`, pinned revision + size + SHA-256 per file, q8 files only); core `app-models/phone-translation.ts`: `phoneTranslationRoute` (`computer-only` for the multilingual model unless `phoneMultilingualTranslation`), `downloadPrompt` (no space = size + 200 MB), `modelDisplayName`, `modelPercent` |
| Host service | `platforms/native/host/translation-models-service.ts` (`translationModels.*`): validates each manifest entry and builds the Hugging Face URL itself; ONE download line (only its head downloads), 4 MiB `Range` requests, a SHA-256 per file before it moves out of `models/.partial/`, `ready` only when every file verified; pauses in the background / offline, `NO_SPACE`, retries 3 times; state in `translation-models.json` (`translation-models-file.ts`, atomic write, re-checked on start); events `translationModels` `changed` throttled to 500 ms. Expo Go: `NOT_AVAILABLE_ON_PLATFORM` |
| Loopback route | `modules/local-server` Kotlin `/models/{token}/{org}/{name}/{file}` — the launch token, ready files only, six fixed file names, `Range`, `no-store`; iOS answers 404 |
| Bridge / adapter | `bridge/translation.ts` (the existing `DesktopApi['translation']` shape: Main's pre-checks, a model not `ready` → `MODEL_LOAD_FAILED` with no worker message, progress relayed also after a cancel, `unloadIdle` on `background` / `memoryLow`, a new worker after a load failure, remembered source language in `MobileOverlayStore`); `bridge/translation-models.ts` → platform adapter `platforms/translationModels.{native,electron}.ts` (`null` on the computer); `remove` is refused `busy` while a translation uses the model and releases it in the worker first |
| Shared store | `screens/Reader/logic/translation/translationStore.ts` (the computer's): with `translationModels` non-null, `run()` first checks the route's model — `needs-download` (prompt: size, mobile data, no space, offline), `downloading-model` (the line's state + Cancel), `computer-only`; `confirmDownload` / `cancelDownload`; `handleModelChange` translates the waiting selection once its model is ready. The computer skips the step entirely |
| Reader UI | `MobileTranslationSheet` (layer `translate`, no backdrop, ≤ 55 % of the screen: the page stays selectable; the computer's `LanguageCombobox` with `disabledReason` for computer-only targets); the selection bar's Translate button; the Translate tool (`'mode'` kind in `PHONE_TOOLS`) translates each finished pending selection once (`autoMarkStep`, as the Mark text tools) and mirrors the store's `setMode`; chip announcements "Translate mode on / off" |
| More → Storage | `screens/Settings/phone/PhoneStorageSettings.tsx` + `logic/translationModelsStore.ts` (total, rows Ready / Waiting / % / Paused / Failed, Remove with confirmation, Cancel, Retry); `storageSettings` is available on the phone |
| "Ready" message | app-wide `AppToast` (`hooks/app/appToastStore.ts`, `announceOnce`) — on the phone from `useTranslationModelReadyToast` (a change from the line into `ready`), on the computer from the store's progress events (FR-018i) |
| Computer (FR-018i) | Main's model watchers keep a download's progress after the request is cancelled; the worker parks a loading model on a pair switch and refuses to release it while it loads; the store follows every model load app-wide (`startTranslationProgress` in `App.tsx`). Checks: `spike:translation:main`, `spike:translation:responsiveness` |
| Trials | `/spike/translation` (development builds, phone): T1 / T2 / M1 / P1 in `quickstart.md`; the multilingual model stays off on the phone until T2 passes (`tests/config/phone-multilingual-translation-gate.test.ts`) |

Note (as built): the phone's Translate tool does not pass the renderers' `translateModeActive` drag path — a phone
selection is made with a long press and handles, so the finished pending selection is translated, as the Mark text
tools mark it.

## Read Aloud (spec 020-6)

`specs/020-phone-reader-tools/020-6-read-aloud/` — Read Aloud on the phone (Android), on every text format; also on
the computer for PDF, TXT and Markdown (EPUB unchanged). An action of the Tools panel, never the active tool.

| What | Where |
|---|---|
| Native queue | `modules/audio-player/android/…/ReadAloudController.kt` (Android `TextToSpeech`, a queue of sentence items handed by sections, look-ahead, audio focus: a call pauses, it does not resume by itself), `ReadAloudPlayer.kt` (a Media3 `SimpleBasePlayer` view for the media session: play / pause, stop, metadata — no seek), `ReadAloudSessionGlue.kt` (the notification's 3 buttons: speed · play / pause · ■ stop; speed icons `res/drawable/readmate_read_aloud_speed_*`), `ReadAloudRates.kt` (the computer's steps), `ReadAloudModule.kt` |
| Host service | `platforms/native/host/read-aloud-service.ts` + `read-aloud-port.ts` (`readAloud.*` requests, `readAloud` events incl. `rate` from the notification; labels validated, `speed` = one per step) |
| Adapter | `@app/platforms/readAloudEngine` (`.native.ts` → `platforms/native/bridge/read-aloud-engine.ts`; `.electron.ts` = `null`) |
| Core rules | `app-models/phone-read-aloud.ts` (item keys, look-ahead plan, status reducer over native events, rate cycle, voice decision, restart after a move); `text/read-aloud-blocks.ts` (TXT sections); `READ_ALOUD_RATES` |
| Store | `screens/Reader/phone/logic/phoneReadAloudStore.ts` → `phoneReadAloudSession.ts` (one session; speed in `readmate.phoneReadAloudPrefs.v1`, reset by Settings → Reset App Settings through `logic/readAloud/readAloudPrefsReset.ts`) |
| Renderer contract | `components/reader/renderers/readAloud.ts` (`ReadAloudSurfaceApi`): EPUB spine item, PDF page (`pdf/pdfReadAloud.ts`), TXT block (`txt/txtReadAloud.ts`), Markdown piece (`md/mdReadAloud.ts`); shared helpers `readAloudDom.ts`; the sentence is a CSS Custom Highlight, never stored |
| Surface | `useReadingSurface.tsx`: the session gets the mounted renderer's api, the chapter line per format (EPUB chapter, PDF contents entry else "Page n", Markdown heading before the piece, TXT none), "the reader moved" (`userNavigated()`: a turn, the slider, a jump; Scroll view / TXT / Markdown: a rest of 600 ms with the sentence off screen) |
| UI | `MobileReadAloudStrip` (play / pause, speed, stop; the reading area keeps its height clear), `MobileReadAloudVoiceDialog` (layer `readAloudVoice`: open voice settings or read with the default voice) |
| Computer | `screens/Reader/logic/readAloud/readAloudStore.ts` on `readAloudApiRef` + `readAloudAvailable` (`ReaderScreen` passes the mounted renderer's api); a TXT edit while reading stops it |

Accepted limitation (research R9): if the app is killed while the screen is off and the WebView never ran meanwhile,
the book reopens at the last place the WebView showed, not at the last spoken sentence. Also (device finding, spec
FR-019f): the notification can be swiped away only while paused — Android keeps a playing media notification.

## Search and Word count (spec 020-5)

Tools → Search / Word count are actions (layers `search`, `wordCount`): `MobileSearchSheet`, `MobileSearchMatchBar`,
`MobileWordCountSheet` over the computer's `bookSearchStore` / `wordCountStore`. Map: `book_index.md`.

## TXT editing (spec 020-9)

Spec `specs/020-phone-reader-tools/020-9-txt-edit/`; contracts `mobile-txt-edit.md` (storage + bridge) and
`phone-txt-edit-ui.md` (UI).

| Part | Where |
|---|---|
| Storage | the edited text is a file per revision `{documents}/books/{bookId}/edits/r{n}.txt` (UTF-8, `\n`, no BOM), written only by the host service `txtCopies.*` (`host/txt-copies-service.ts`: `write` → `{ sha256, bytes }` via `r{n}.txt.tmp` + move, `read` → `{ text, sha256 } \| null`, `prune(keep)`; paths built by the host from a UUID + a revision, no argument is a path, 4 MiB cap). The original `books/{bookId}/file` is never written. One row per book in `txt_documents` (mobile migration `core/src/db/mobile/migrations/003_txt_documents.sql`, the computer's columns and checks) |
| Open | `bridge/txt.ts` `txt.open`: row + copy whose SHA-256 = `content_sha256` → the copy (`edited: true`); row but copy missing / different → the original + notice `working_copy_lost`; no row → the original, revision 0. Never `source_changed` (the phone's file never changes). `readTxtEditedCopy` is the one "copy when intact" rule, also used by the indexer (`bridge/book-index.ts`) so Search / Word count read the text the reader shows. Sessions `{ revision, text, sourceSha256 }` live in `BridgeContext.txtSessions` |
| Commit order | inside `ctx.writes.run`: shape check → TXT book → CAS `session.revision === baseRevision` (else `conflict`) → every upsert validated against the NEW text → text changed: `txtCopies.write(rev + 1)` FIRST (`write_failed`) → ONE `sql.transaction` (`MobileOverlayStore.commitTxtRevision`: `upsertTxtDocument` + mark upserts + deletes; on failure `db_failed` and the new copy is pruned) → `prune(keep = rev + 1)` → `resetBookIndex` (`remove` + `enqueue`). Prune / index failures are logged, never fail the commit. Marks-only commits keep the revision |
| Removal | `library.removeBook` deletes the row explicitly (`deleteTxtDocumentOfBook`, next to `deleteNotesOfBook`): `sql.transaction` runs without `foreign_keys`, so the phone never relies on `ON DELETE CASCADE`. `files.removeBook` removes `edits/` with the book's folder; the bridge drops the session |
| Limit | core `PHONE_TXT_EDIT_MAX_CHARS` (`txt/txt-text.ts`, 100 000 until trial T1), never above `TXT_EDIT_MAX_CHARS`; gate `source/core/tests/config/phone-txt-edit-limit-gate.test.ts`. Trial page `/spike/txt-edit` (`screens/Reader/phone/debug/TxtEditTrialPage.tsx`, `npm run android:trial` only) measures input → second frame, median / p95. `TxtRenderer` gained `backdropDeferMinChars` (default 100 000 = the computer); the phone passes nothing until T1 gives a number |
| Entry | Tools → Navigate → Edit (`PHONE_TOOLS` `edit`, kind `edit`, TXT only); `availability.edit` = `notReady` / `tooLong` ({limit}) → `MobileToolFixDialog`. Picking it opens the chrome layer `txtEdit`; `MobileReaderScreen` calls `surface.txtEdit.begin()` (`TxtRendererApi.focusAtTop()`: caret at the first visible line, `preventScroll`) |
| While editing | `TxtRenderer` with `editable`, `caretRequest`, `onEdit` / `onUndo` / `onRedo` from `useReaderTxt` and `nativeEditMenu` (the `contextmenu` event is not cancelled, so Android's own Cut / Copy / Paste toolbar shows; no selection bar, no mark sheet, no `onSaveShortcut`). `MobileActiveToolChip`: "Edit" + ✕, Undo / Redo (`UndoRedoButtons`, never take focus), then `MobileTxtSaveLine` (the computer's "Saved" rule, Retry). Announced `reader.phone.edit.modeOn` / `modeOff` |
| Leaving | ✕ or Back with the keyboard closed (FR-021f; `useBackClose` closes `txtEdit`, the reducer drops the tool) → `surface.txtEdit.end()`: blur + `flush()` (not awaited). Leaving the book → `leave()`; app to background → `SessionFlushBridge` runs the session flush handlers |

Differences from the computer (research R11): storage through a host service + mobile migration instead of Main; the
phone's own limit; Edit is an active tool (the computer edits whenever no markup tool is armed); Undo / Redo buttons
instead of Ctrl+Z / Ctrl+Y; the system editing menu instead of the right-click menu; no `source_changed`; no Ctrl+S.
Everything else is the computer's: canonical text and offsets, the edit rule, one history for text and marks, the
debounce (700 ms / max 4 s), the commit plan, validation and error codes, read-only above the limit, the
`text-offset` reading position.

Tests: `platforms/native/tests/txt-copies-service.test.ts`, `txt-bridge.test.ts`, `txt-commit.test.ts`,
`remove-book.test.ts`, `book-text-source.test.ts`, `contract-conformance.test.ts`, `stores.test.ts` (migration 003);
SDK `tests/config/phone-txt-edit-limit-gate.test.ts`, `tests/app-models/phone-reader-tools.test.ts`,
`phone-reader-chrome.test.ts`.

## Mobile bridge

`platforms/native/bridge/txt.ts` `txt.commit` — marks and, since spec 020-9, text revisions (contract
`specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md`, which supersedes
`contracts/mobile-txt-commit.md`); one host transaction per commit (`MobileOverlayStore.commitTxtRevision`). Tests:
`platforms/native/tests/txt-commit.test.ts`, `txt-bridge.test.ts`.

## Not verified yet (device)

The quickstart's device rows — R2 gate D1–D4 (swipe vs. long-press selection on the real WebView), finger-following
on EPUB frames, zoomed-PDF edge swipes, TalkBack — have not been run. If D1–D3 fail only while the page follows the
finger, take the fallback of research R2 (slide on release) and record it in `plan.md`.

Spec 020-4: the keyboard trial (quickstart.md T1 / T2, Gboard + Samsung Keyboard) and the device rows 1 – 16 have not
been run; the input mode stays `field` until T1 passes. Fonts' memory on a low-memory phone is still to be measured
(research R9). In Page view a note at the very bottom of a page fitted to the screen can only be revealed when the
WebView resizes for the keyboard (the zoom viewport then scrolls); check it on the device pass (row 3).

Spec 020-7: the device trials T1 (pair model, the WebView engine), T2 (multilingual model), M1 (responsiveness) and P1
(steps 1 – 12) and the computer's D0 / D1 have not been run; their results go in `quickstart.md` § Results.

Spec 020-9: trial T1 (the phone's edit limit; `PHONE_TXT_EDIT_MAX_CHARS` stays 100 000 until it is recorded), the
editing pass E1 and the keyboard pass K1 (Gboard: Telex, backspace across a line break, predictions, a long paste)
have not been run. Still to see on the device: Android's floating toolbar on a selection while editing (research R8)
and whether the keyboard hides the caret (research R10; no padding added unless it does).
