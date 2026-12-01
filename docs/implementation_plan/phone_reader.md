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

Today only Highlight / Underline / Strikethrough are shipped, so the panel shows the Mark text group alone; the
two-finger turn and "Fix it" are covered by core tests until 020-3 / 020-6 / 020-7 ship tools that use them.

## Mobile bridge

`platforms/native/bridge/txt.ts` `txt.commit` — marks only (contract `contracts/mobile-txt-commit.md`), rows written
by `MobileOverlayStore.commitTxtAnnotations` in one host transaction. Tests: `platforms/native/tests/txt-commit.test.ts`.

## Not verified yet (device)

The quickstart's device rows — R2 gate D1–D4 (swipe vs. long-press selection on the real WebView), finger-following
on EPUB frames, zoomed-PDF edge swipes, TalkBack — have not been run. If D1–D3 fail only while the page follows the
finger, take the fallback of research R2 (slide on release) and record it in `plan.md`.
