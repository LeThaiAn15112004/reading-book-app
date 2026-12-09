# Contract: Phone UI Inside `src/`

Implements FR-012a, FR-012b and FR-012c. Library, Settings and other screens: additive only. Reader: a separate
Mobile Reader UI (decided 2026-11-03), see "Mobile Reader UI" below.

## Platform signal

New `src/platform/` helper:

```ts
isMobileHost(): boolean                     // true only when the Mobile entry declares it
isFeatureAvailable(feature: AppFeature): boolean   // always true when not on the Mobile host
```

Electron never sets the signal, so every Desktop result is the existing behaviour. Phone-only components check the signal. Width alone is not enough, because a phone in landscape can exceed 900 px.

## CSS

- `src/styles/phone.css` has rules only inside `@media (max-width: 899.98px)`. Desktop's minimum window width is 900 px, so Electron can't match them.
- **Check needed**: Electron window zoom could change the layout width. M5 confirms that Desktop's zoom keeps these rules inactive, or scopes them under a `data-mobile-host` attribute set by the signal. Scoping is the default if there is any doubt.
- Existing Tailwind classes are not rewritten.
- Safe areas use `env(safe-area-inset-*)`.
- Hard-coded widths in JavaScript (for example the 282 px and 506 px book menu) are handled case by case in phone branches.

## Gating

| Area | Method |
|---|---|
| Reader toolbar | `src/reader/capabilities.ts`: on Mobile, surfaces do not declare `textEdit`, `search`, `readAloud`, `translate`, `snapshot`, `wordCount`, attachments, shapes, ink or typewriter tools |
| Library and Import | Hide cloud, URL, audiobook ZIP, annotation import and export |
| Settings | Show Appearance and reading defaults; hide storage, updates, background, notifications and models |
| Titlebar, menubar | Replaced on the phone by a compact navigation component |

Hidden, never disabled, matching the toolbar's existing rule.

**As built (M5, T065–T073)**:

| Area | Where | What |
|---|---|---|
| Signal | `src/platform/index.ts` | `isMobileHost()` reads `window.__READMATE_HOST__`; `isFeatureAvailable(AppFeature)` with `cloudSources`, `urlImport`, `audiobooks`, `annotationTransfer`, `storageSettings`, `notificationSettings`, `keyboardShortcuts`, `updates`, `fileSystemActions`, `desktopChrome` |
| Reader toolbar | `src/reader/capabilities.ts` | Removed on the Mobile host: `textEdit`, `search`, `readAloud`, `translate`, `snapshot`, `wordCount`, `attachments`, `inkAnnotations`, `shapeAnnotations`, `typewriterAnnotations`, `fileAttachments`; TXT also loses `markupAnnotations` (read-only) |
| Import | `components/import/ImportMenu.tsx` | Only "Add file" |
| Library | `LibraryTopBar.tsx`, `BookItemMenu.tsx` | No annotation import / export, no "Open file location" / "Copy file path"; the book menu is a bottom sheet and its collection list opens inline |
| Settings | `settingsNavStore.ts`, `SettingsSidebar.tsx`, `AdvancedSettings.tsx`, `resetAppSettings.ts` | Sections: Appearance, Privacy, Advanced (without Updates), About; the section rail stays collapsed (icons); Reset App Settings resets only the groups that exist (no Main-owned notifications / background) |
| Chrome | `chrome/PhoneNav.tsx`, `App.tsx` | Library, Collections, Reading, Settings instead of `AppTitlebar` + `AppMenubar` (Cloud Sources is reached only from the menubar); at the bottom since spec 013 |
| Long press | `platform/long-press.ts` | `{...withLongPress(handler)}` on the 4 Library cards; in Electron it is `{ onContextMenu: handler }`. The Reader's right-click menus are the Mobile Reader's (T103) |
| CSS | `styles/phone.css` | Every rule under `[data-mobile-host]`; width rules also inside `max-width: 899.98px`. `.hover-reveal` marks controls that only appear on hover |
| Library (spec 013) | `screens/Library/phone/` (`MobileLibraryHub`, lazy chunk), `components/book/PhoneBookSheet.tsx`, core `app-models/library-phone.ts` | Phone Library home: header (search + 44 px "+" = Add file), filter chips All / Recent / Favourites / Completed, Continue Reading carousel (All without search) with "Read again" (`library.restartBook`, both hosts), toolbar (count · sort · Grid / List, stored `table` = phone List), one scroll container; book sheet in a fixed order. `PhoneNav` is a bottom tab bar (icons over labels, opaque `bg-lib-bg-deep`, rendered after the content in `App.tsx`); a dev-only 320 × 50 `AdSlot` sits above it on the Library hub only (nothing, zero height in release builds; no network / SDK). Spec `specs/013-mobile-library-screen/` |

## Touch replacements

| Desktop action | Phone |
|---|---|
| Right-click book, note or page menu | Long press opens the same menu |
| Hover-only controls | Always visible, or in an overflow menu |
| Keyboard shortcuts | Not required |
| Text selection + floating toolbar | Must not collide with OS selection callouts; validated at M2 |
| Sidebars | Full-width sheets |
| Page turn | Swipe and tap zones, reusing existing page-turn logic where possible |

Interactive targets on phone screens are at least 44 px.

## Mobile Reader UI

Decided by the user on 2026-11-03, after T024 found that CSS and small branches cannot give a usable phone Reader.

### Rules

- **Desktop unchanged**: Electron always gets the existing `ReaderScreen`, with the same behaviour and look.
- **Selection**: `src/screens/ReaderRoute.tsx` picks `MobileReaderScreen` when `isMobileHost()` is true, never by
  width (a phone in landscape can be over 900 px). It is loaded with `React.lazy`, so Desktop never loads its code.
- **Reuse, do not copy**: the Mobile Reader uses the same zustand stores, reader hooks (`useReaderBookOpen`,
  `useReaderSessionBridge`, `useReaderNavigation`, `useReaderBookmarks`, `useReaderHighlights`,
  `useReaderMdHighlights`, `useReaderPdfHighlights`), format renderers (`src/reader/renderers/*`),
  `getReaderCapabilities` and the bridge (`src/bridge/*`).
- **No Mobile-only stores** unless the reason is written in "Mobile-only state" below. UI-only state (which sheet is
  open, whether the bars are visible) is component state.
- **Small steps**: the wiring both Readers need leaves `ReaderScreen.tsx` one area at a time (FR-012c).

### First-release scope of the Mobile Reader

| In | Out (hidden on Mobile, unchanged on Desktop) |
|---|---|
| Open EPUB, PDF, TXT, Markdown; loading, error and missing-file states | Text editing of TXT (`txt.commit` is not in the first release, so TXT is read-only and has no markup) |
| Page turn by tap zones and swipe; PDF zoom by pinch or buttons | Ink, shapes, typewriter, file attachments, graphic objects |
| Table of contents, progress, go to position | Search, read aloud, translation, snapshot, word count |
| Position saved and restored (`overlay:saveSessionState`, same `reading_state_json`) | Export PDF, annotation import / export, relink, signature checks |
| Bookmarks: add, list, jump, remove | Right sidebar panels other than notes and bookmarks |
| EPUB, PDF and Markdown text highlights and notes: select, colour, note, edit, delete, list | Keyboard shortcuts, hover cards, resize handles |
| Reading appearance: theme, font size, line height, margins, through the existing prefs stores | Multi-tab reading, titlebar and menubar |

### Layout

- Full-screen page; tap the centre to show or hide the bars.
- Top bar: back to Library, title, overflow menu. Bottom bar: progress slider, TOC, bookmarks and notes, appearance.
- Each panel is a bottom sheet over the page, never a docked sidebar.
- Text selection: the native selection handles, then an action bar for highlight colours and note, placed so it does
  not cover the OS callout. A long press on an existing mark opens its menu.
- Targets at least 44 px; safe areas through `env(safe-area-inset-*)`; the page resizes with the soft keyboard when
  a note is edited.

### Moving wiring out of `ReaderScreen.tsx` (FR-012c)

Today most logic already sits in hooks and stores; what `ReaderScreen.tsx` owns is the glue between them: derived
values (`mdSource`, `mdToc`, initial positions, `readingStyle`, sidebar highlight lists), refs shared between hooks
(`epubApiRef`, `pdfApiRef`, `txtApiRef`, `mdApiRef`) and the order in which hooks receive each other's results.

Steps, each its own change and each checked before the next:

| Step | Moves | To |
|---|---|---|
| 1 | Pure derivations: Markdown source and TOC, TXT and Markdown initial positions | Pure functions in `src/screens/Reader/logic/reader-core/` |
| 2 | `readingStyle` from global prefs and per-book overrides | A pure function next to step 1 |
| 3 | Book open + session + navigation for the 4 formats, with the renderer refs | One hook, `useReaderCore`, called by `ReaderScreen` with the same arguments in the same order |
| 4 | Bookmarks and text highlights (EPUB, PDF text, Markdown) on top of step 3 | The same hook, or a second one beside it |

Not moved: anything only Desktop uses (PDF tools, attachments, translation, read aloud, search, export, sidebars,
toolbar, dialogs). If a step needs to change what a hook does, not only where it is called, it stops and is reported.

After each step: Desktop `typecheck`, `lint`, `npx vite build`, `spike:reader:toolbar`, `spike:session:roundtrip`,
`spike:txt:store`, the PDF annotation spikes when step 4 touches PDF; and a manual Desktop check that a book of each
format opens at its saved position, turns pages, and keeps highlights, notes and bookmarks after a restart. Desktop
E2E is run only if the user agrees.

### As built (T101–T103, 2026-11-05; before the device checks T094–T095, at the user's request)

| Part | Where | What |
|---|---|---|
| Selection | `screens/ReaderRoute.tsx` | `isMobileHost()` → `React.lazy(() => import('./Reader/phone/MobileReaderScreen'))` in `Suspense`; Electron never starts the import. R10: Desktop `vite build` gains one chunk `MobileReaderScreen-*.js` (25 KB); the main chunk grows 502 bytes (the lazy loader) |
| Screen | `screens/Reader/phone/MobileReaderScreen.tsx` | `useReaderCore`, `useReaderAnnotations` (`activeAnnotationTool: null`), `useReaderTxt`, `usePdfSelectionMenu`, `useReaderZoomControls`, the derivations and `readingStyleFor`; the four renderers with tool `select`; `ReaderOpenStatus` for loading and errors (no "Locate file": a missing book is imported again) |
| Bars | `phone/components/MobileReaderBars.tsx` | Top: back (flushes through `leaveToLibrary`), title, bookmark here, PDF zoom − / +. Bottom: previous / next, progress slider (`nav.goToProgress` when the finger lifts), Contents, Notes, Aa. A tap in the middle (EPUB / PDF `onCenterTap`, Markdown / TXT margin) shows or hides them; scrolling Markdown / TXT hides them |
| Page turn | `MobileReaderScreen.tsx` | Edge tap zones (14 % of the width, middle 64 % of the height) and the bottom bar call `nav.switchPage`. **Swipe is not built**: R2 decides it (T095) |
| Sheets | `phone/components/MobileSheet.tsx`, `MobileTocSheet.tsx`, `MobileMarksSheet.tsx`, `MobileMarkSheet.tsx` | Contents (EPUB TOC, PDF outline, Markdown headings, same handler as the sidebar); Bookmarks / Notes tabs (add / remove here, jump, remove, edit); Appearance (`AaSettingsPanel` as is); a mark's sheet (5 preset colours, highlight / underline / strike, note, copy, delete), opened by a tap or long press on the mark |
| Selected text | `phone/components/useLiveSelection.ts`, `MobileSelectionBar.tsx` | While a native selection exists in the page (or an EPUB iframe) the bottom bar offers "Mark selection", which dispatches the `contextmenu` the renderer already handles at the selection; once the renderer reports it (or the WebView fired `contextmenu` itself), Highlight / Underline / Note / Copy call the same store actions as Desktop's selection menu. The bar sits at the bottom, away from the OS callout |
| PhoneNav | `chrome/PhoneNav.tsx` | Hidden on `/reader/*` (the Mobile Reader has its own top bar) |
| TXT | | Read-only: no selection bar, marks drawn but not opened, `editable={false}` |
| PDF | | One page per view, `scroll` flow; only text markup is drawn and listed |

### Mobile-only state

A store may be added here only with: what it holds, why the existing stores cannot hold it, and why component state
is not enough.

- **`screens/Reader/phone/logic/phoneReaderChromeStore.ts`** (spec 019, FR-021). Holds the phone reader's chrome for
  the open book: bars shown / hidden, the ordered stack of open layers (selection bar, Contents, Notes, Appearance,
  mark panel, confirm dialog), the inactivity timer, the slider-dragging flag, the toast and the measured top inset.
  Session-only, reset when another book opens. The existing stores hold book data (highlights, TXT document, session),
  not chrome; component state was the defect spec 019 names: Back (`useBackClose`), auto-hide and swipe page turns
  must all consult the SAME layer stack, from different components. Its rules are the pure core reducer
  `app-models/phone-reader-chrome.ts`. Spec 020-1 adds, in the SAME store and reducer (no new store): the active tool
  (`activeTool`, one at a time, reset when another book opens) and the layers `tools` / `toolOptions` / `toolFix` — the
  active tool decides what a touch on the page does, so Back, the gestures and the selection must read it from the one
  chrome state too. Spec 020-9 adds, again in the SAME store and reducer, the TXT **Edit** tool: a `PHONE_TOOLS` entry
  of the new kind `edit` (TXT only) and the layer `txtEdit`, open exactly while `activeTool === 'edit'` (Back closes
  it, and the tool with it, before leaving the book). No new Mobile-only store: the text, its history, the revision
  and the save state stay in the computer's `screens/Reader/logic/txtDocument/txtDocumentStore.ts`, reached through
  `useReaderTxt` and the reading surface's `txtEdit` (`begin` / `end`, Undo / Redo, save state).
- **`screens/Settings/phone/logic/translationModelsStore.ts`** (spec 020-7, FR-018f / FR-018g). Mirrors the host's
  translation-model list for More → Storage: each model's state (ready / in the download line / failed), the total of
  ready bytes, the Remove in progress and its error. The computer has no such state (Main downloads its models with no
  line and no Storage list), and the shared `translationStore` is per-reader (the open selection, its route and its
  request) — the Storage page shows every model whatever is open, and follows host `changed` events while it is on
  screen, so component state would lose them between mounts of the list. It holds no download logic: every action is
  one `translationModels` call. Spec 020-7 also adds the chrome layer `translate` (the Translate sheet) to the chrome
  reducer above — no other new store.
- **`screens/Reader/phone/logic/phoneReadAloudStore.ts`** (spec 020-6, research R13). Holds the phone's Read Aloud
  session: status (starting / playing / paused / askingVoice …), the sections handed to the native queue and the key
  of the sentence being spoken, the speed (`readmate.phoneReadAloudPrefs.v1`) and the engine state. The computer's
  `readAloudStore` cannot hold it: it speaks one utterance at a time from JS (Web Speech), while the phone hands whole
  sections ahead of time to a native Android TTS queue that keeps reading with the WebView suspended (Home, screen
  lock) and follows the queue's native events back (`itemStarted`, `rate`, `stopped` …). Component state is not
  enough: the session outlives the Tools sheet, the strip and the voice dialog, and the media notification drives it
  while no reader component runs. Its logic is `phoneReadAloudSession.ts` on core `app-models/phone-read-aloud.ts`;
  the renderers are reached only through the shared contract `components/reader/renderers/readAloud.ts`. The chrome
  reducer gains the layer `readAloudVoice` (the "no voice" dialog) — Read Aloud is never the active tool.
- **`screens/AudioBook/phone/logic/phoneAudioSheetStore.ts`** (spec 022). Which sheet of the phone audiobook player is
  open (`null` or one of `chapters` / `speed` / `sleep` / `notes` / `options`). The shared `audioPlayerStore` IS the
  listening session (spec 018) and must not know phone sheets; component state would be lost when the lazy player
  route re-renders, and the Note menu (the shared `audioNoteMenuStore`, drawn on the phone as `PhoneNoteMenuSheet`) sits
  above the Notes sheet as its own Back layer. No other Mobile-only store: the phone player, the "Now playing" bar
  (`components/audio/PhoneNowPlayingBar.tsx`) and the lock-screen info push (`phoneMediaSession.ts`) all read
  `audioPlayerStore`; Notes search / chapter filter reuse `audioNoteFilterStore`.

### Phone audiobooks (spec 022, `specs/022-mobile-audiobooks/contracts/phone-audiobook-ui.md`)

- `ReaderRoute` lazy-loads `screens/AudioBook/phone/MobileAudioBookScreen.tsx` for an audio book on the Mobile host:
  cover, title, Book / Chapter timeline (the shared `AudioTimeline`), transport, and a 3 × 2 row (Speed, Sleep,
  Chapters, Notes, Add Note, Options) opening bottom sheets; the player store plays through the native player
  (`@app/platforms/audioElement` → `NativeAudioElement`), so playback continues in the background, on the lock screen
  and in the notification.
- "Now playing" bar: Mobile host only, lazy in `App.tsx`, in the layout flow between the content and `PhoneNav` (the
  content area shrinks — nothing is covered, no CSS variable needed); shown on `/library*` and `/settings*` while the
  player store holds a session; never an ad in it.
- Feature gates: `audiobooks` available on the phone; `audiobookZipImport`, `audiobookTranscription`, `miniPlayer`
  unavailable.

### Risks to verify before building the Mobile Reader

Each is checked on the device in Expo Go, on the feasibility build, before the Mobile Reader UI is built (T094 to
T096). A failure is reported to the user and may change the layout or the scope above.

| # | Risk | How it is checked |
|---|---|---|
| R1 | Long press in the WebView starts the native selection and callout; the renderers' `contextmenu` handlers may not fire, or fire twice | Long press on text and on a mark in each of EPUB (inside its iframe), PDF text layer and Markdown; record which events arrive |
| R2 | Swipe for page turns fights native selection, scrolling and PDF pinch zoom | Prototype tap zones and swipe on the feasibility build; check that selecting text never turns the page |
| R3 | The selection range reported on touch differs from mouse selection (iframe in EPUB, text layer in PDF), so highlights are saved at the wrong place | Make a highlight on the phone, then open the same data on Desktop (after M4) and compare position and text |
| R4 | Renderers assume a desktop-sized container (resize observers, 900 px minimum, two-page PDF view) | Open each format at 360 × 640 and in landscape; rotate while reading |
| R5 | PDF canvases at phone `devicePixelRatio` (often 3) use too much WebView memory | Watch memory while turning 50 PDF pages; cap the render scale if needed |
| R6 | The soft keyboard hides the note editor or resizes the page under it | Edit a note near the bottom of the screen |
| R7 | Moving wiring changes Desktop's effect order (position restore, session flush on close), which no unit test covers | The checks after each step above; ask the user about Desktop E2E after step 3 and step 4 |
| R8 | Hooks were written for Desktop (toasts from `useReaderChromeUi`, Desktop toolbar refs) and pull Desktop-only UI into the Mobile Reader | Step 3 lists every argument `useReaderCore` takes; any Desktop-only one is passed as an option, never imported |
| R9 | A Mobile Reader path reaches a bridge method that is not in the first release | The bridge-call log of T064 during a Mobile Reader journey shows 0 `NOT_AVAILABLE_ON_PLATFORM` |
| R10 | The lazy Mobile Reader chunk is pulled into Desktop's bundle | Compare Desktop `npx vite build` output before and after; the Mobile Reader chunk is never loaded in Electron |

## Desktop verification

After each UI change: `typecheck`, `lint`, `npx vite build`, the related spikes, and a check that `npm run dev` starts. E2E runs only when the user asks. Before release, the user is asked to approve a Desktop E2E run.
