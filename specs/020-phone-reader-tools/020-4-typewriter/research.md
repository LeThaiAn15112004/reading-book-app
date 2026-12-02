# Research: 020-4 — Typewriter note on a PDF page (as on the computer)

The rule is "the phone's Typewriter is the computer's" (spec 005), file writing excepted. The decisions below map it
onto the code the computer already has and say what the phone adds because it is typed on a phone keyboard.

## R1 — What the computer has, and what is reused as is

- **Finding** (2026-12-03):
  - Model + layout in core `src/typewriter/` (`typewriter-doc`, `typewriter-edit` — `editText`, `applyStyle`,
    `toggleStyle`, `applyAlign`, `typingStyle` —, `typewriter-layout`, `typewriter-fonts`, `typewriter-box`).
  - Renderer: `PdfRenderer` takes `typewriters`, `selectedTypewriterId`, `editingTypewriterId`, `typewriterEditing`,
    `onTypewriterBegin` / `Select` / `Box` / `Edit` / `Delete` / `Properties` / `Outside`, `renderTypewriterEditor`
    (interaction tool `typewriter`); `PdfTypewriterLayer` paints notes, `PdfTypewriterSelection` gives outline + 8 handles
    + body move + a compact toolbar (Properties, Delete); `PdfTypewriterEditor` is the in-place editor.
  - Stores: `typewriterEditorStore` (the open editing session: text, doc, selection, pending style, its own typing
    undo / redo; `begin`, `beginEdit`, `change`, `select`, `formatStyle`, `toggleFlag`, `formatAlign`, `end`),
    `pdfTypewriterPrefsStore` (`readmate.pdfTypewriterPrefs.v1`, defaults of new notes, already in Reset App Settings),
    `pdfHighlightsStore.createTypewriter` / `updateTypewriter` / `formatTypewriter` (rows of the shared history),
    `typewriterFormatValues` (what the controls show for a selection, incl. "mixed").
  - Fonts: `components/reader/renderers/pdf/typewriterFonts.ts` loads the Noto files with `import.meta.glob`; they are
    already in the WebView build (`web-dist`, ~6.3 MB), and `pdf-font-embed.ts` is the boundary exception R8 allows.
  - Desktop-only: the right-sidebar Properties panel (`TypewriterPropertiesPanel`, `TypewriterFormatControls` — mouse-sized,
    sidebar frame), "not in the file" (`typewriterFileStatusStore` — file writing).
- **Decision**: the phone reuses the model, the layout, the renderer, the editor store, the prefs store and the
  highlights-store actions unchanged; it builds only phone controls (format row, "Aa" / Properties / options sheets,
  selection panel) and the touch / keyboard glue. No "not in the file" on the phone (FR-009a).
- **Rationale**: one layout for both hosts is what makes notes look identical (SC-402).

## R2 — Typing on a phone keyboard: in place first, the text field if the trial fails (parent FR-023)

- **Finding**: `PdfTypewriterEditor` is model-authoritative: it cancels `beforeinput` and applies edits itself; a
  composition is applied on `compositionend`. Android keyboards (Gboard, Samsung) compose almost everything — words,
  Vietnamese Telex / VNI marks, predictions — and often reopen the composition on the previous word when backspacing;
  `beforeinput` inside a composition is not cancelable. Whether the editor stays exact there is unknown until tried.
- **Decision**: a **device trial gate first** (task 1 of the story): a debug page in the dev build that logs the input
  event sequence and compares the saved text with a scripted typing list (SC-401: 20 notes, Gboard + Samsung, Vietnamese,
  deletions, corrections, predictions). Pass → the in-place editor as on the computer. Fail → the **fallback text field**
  (`MobileTypewriterTextField`): a real `<textarea>` under the box whose value is the note's text; the browser does all
  IME work; each `input` is turned into ONE model edit by diffing old / new text (common prefix / suffix →
  `editText(doc, text, { start, end, insert })` with `typingStyle` at the caret) and its `selectionStart / End` drive
  `typewriterEditorStore.select`, so formatting acts on the field's selection exactly as on the page. The box on the page
  shows the result live (the layer paints the session).
- **Rationale**: the fallback is IME-proof by construction (the textarea owns composition), and keeps per-range
  formatting — so the spec still holds if in-place typing fails.
- **Alternatives**: forcing `inputmode` / disabling suggestions — rejected (Gboard ignores it for Telex; it also degrades
  typing); a hidden textarea mirrored to the page — rejected (the caret on the page would lie during composition).

## R3 — Keeping the box above the keyboard

- **Decision**: while a session is open, the phone reads `window.visualViewport` (as `MobileMarkTextBar`, 020-2) and,
  whenever the keyboard opens / changes or the caret moves, scrolls the zoom viewport so the box's caret line sits above
  the format row (which itself sits above the keyboard). In Page view the page may pan (zoomed) — never turn. Pure rule
  in core: `scrollToRevealCaret(caretRect, visibleRect, margin) → dy`.
- **Rationale**: SC-404; the WebView may overlay or resize on keyboard open — `visualViewport` covers both.

## R4 — The format row and the "Aa" panel (clarification 2)

- **Decision**: `MobileTypewriterFormatRow`: fixed above the keyboard (`visualViewport` offset), one row of 8 controls
  ≥ 44 pt — Bold · Italic · Underline · Strikethrough (toggles with `aria-pressed`, "mixed" shown as not pressed + dot) ·
  Colour (swatch → colour sheet) · Size (current pt → size list) · Alignment (one button cycling left → centre → right →
  justified, its icon = the current one) · "Aa" (full panel). Every button `onPointerDown={preventDefault}` so focus and
  the selection stay in the editor (or the fallback field); actions call `typewriterEditorStore.toggleFlag` /
  `formatStyle` / `formatAlign`; values from `typewriterFormatValues`. Colour / Size / "Aa" open sheets that take focus
  (the keyboard closes): the session and its selection stay in the store and the editor is refocused on close.
- **Shared controls**: `MobileTypewriterStyleControls` (font family list, size, colour with HEX — the phone's
  `MobileHexColorPicker`, bold / italic / underline / strike, alignment) is used by the "Aa" panel (target: the session),
  a note's Properties (target: `formatTypewriter` of that note) and the tool's options (target:
  `pdfTypewriterPrefsStore`). Disabled styles and size refusals come from the same core checks as the computer
  (`typewriterFormatValues`, `fitTypewriterBox` / layout refusal message).

## R5 — Selecting, moving, resizing, editing (US3)

- **Finding**: `PdfTypewriterSelection` handles its own pointer capture for body move and the 8 handles (works in Select
  mode), and shows a desktop toolbar (Properties, Delete).
- **Decision**: optional renderer props (phone only, Desktop unchanged): `coarseHandles` (already from 020-3) is passed
  to `PdfTypewriterSelection` for 44 × 44 pt handle targets; `typewriterToolbar={false}` hides the desktop toolbar — the
  phone shows its own panel instead (`MobileDrawingSelectionSheet` gains a `typewriter` branch: Edit · Properties ·
  Delete). `PdfRendererApi.isSelectionAt` also covers `[data-tw-selected]` and `[data-tw-handle]`, so the 020-3 touch
  guard (no native scroll, no page gesture) applies to notes too. A second tap on the selected note, or Edit, calls the
  renderer's edit path (`onTypewriterEdit`). Selection is one of stroke / shape / note (selecting one clears the others).

## R6 — Gestures and layers

- **Decision**: Typewriter is a Draw tool (`kind: 'draw'`, already in the catalogue): one finger creates (tap = default
  width, drag = rectangle — the renderer's own begin path), two fingers zoom / pan / scroll / turn and cancel a creation
  drag (020-3's handler + `cancelGesture`, extended to the typewriter drag), the edge band applies. An open session is a
  chrome layer `typewriterEdit`: Back commits it (as a tap outside / Done), swipes stay off, the chip's Undo / Redo act
  on the session's own typing history while it is open (as Ctrl+Z on the computer) and on the PDF history otherwise.
  The Undo / Redo pair also shows while a session is open with no tool active (editing from normal reading).

## R7 — Storage on the phone

- **Decision**: `MOBILE_WRITABLE_STYLE_KINDS` adds `typewriter` with Main's rule (`overlay.ipc.ts`): a typewriter row must
  carry `pdfAnnotation.typewriter`, its `note` must pass `isValidTypewriterText`, its box `isValidTypewriterBox`, its colour
  `isTypewriterColor`; no other kind may carry a typewriter doc. No migration. Nothing is written into the PDF.

## R8 — Notes list, tools catalogue

- **Decision**: typewriter rows join `surface.marks` (kind label `reader.sidebar.notes.types.typewriter`, page, text);
  `openMark` / `jumpToMark` of one jumps to it and selects it. `PHONE_TOOLS`: `typewriter` `shippedOnPhone: true`,
  `hasOptions: true` (its options = the defaults of new notes).

## R9 — Fonts on the phone

- **Decision**: `loadTypewriterFonts()` runs the first time a PDF with typewriter notes is opened or the tool is picked
  (as on the computer); until ready the notes paint as soon as it resolves (the layer already waits). Measure memory on
  the device pass (~6.3 MB of files parsed once); if a low-memory phone reloads the book, load faces on demand (the
  family in use) — recorded as a follow-up, not built now.
