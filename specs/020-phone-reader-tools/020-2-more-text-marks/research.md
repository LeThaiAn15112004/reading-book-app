# Research: 020-2 — Squiggly, Replace, Insert on the phone

No `NEEDS CLARIFICATION` was left in the Technical Context. The decisions below settle how the clarified spec maps onto
the code the computer already has (parent FR-010: same marks, same look).

## R1 — What an Insert mark IS, per format (the computer is not uniform)

- **Finding**: the computer makes Insert two ways. With the armed Insert tool a click marks a POINT: PDF
  (`pdfHighlightsStore.beginInsert` → `commitInsert`, a `caret: true` box, colour `INSERT_CARET_COLOR`) and Markdown
  (`mdHighlightsStore.beginInsert` → `commitInsert`, a collapsed point with before / after text, `MD_INSERT_CARET_COLOR`).
  EPUB and TXT have no insertion point: an armed Insert over a selection makes a RANGE row of kind `insert`, drawn as a
  dashed underline (`marks-controller.ts`, `txtMarkStyle.ts`).
- **Decision**: the phone makes exactly the computer's row for each format —
  PDF / Markdown: a caret at the END of the selection (the point-insert row, built from the selection's last line);
  EPUB / TXT: the range-insert row over the selection (dashed underline).
- **Rationale**: FR-010 (the same data must look the same on both hosts); no new mark geometry, no new renderer code.
  The spec's scenario 3 ("a caret at the end of the selection") is corrected to say this per format.
- **Alternatives**: a caret in every format — rejected, EPUB / TXT would need a new mark shape that the computer could
  not draw; a range in every format — rejected, PDF / Markdown Insert marks would then differ from the computer's.

## R2 — Text first, then ONE atomic mark (FR-011b)

- **Decision**: when Replace / Insert is chosen, the phone takes a **snapshot** of the pending selection (what
  `markPending` reads today: EPUB `highlights.selectionMenu`, PDF `pdfSelectionMenu.menu.selection`, Markdown
  `live.mdSelection`, TXT `live.txtSelection`) and opens the input bar. On Done with non-empty text the mark is created
  from the snapshot WITH its note in one save: an optional `note` argument is added to EPUB `createHighlight`, PDF / MD /
  TXT `createFromSelection` (absent = today's behaviour, so the computer is unchanged); PDF / MD caret marks already take
  their text in `commitInsert(text)`. When a note is given the store does not open its own note popup
  (`activeHighlight` stays null), so the phone's mark sheet does not open by itself.
- **Rationale**: "cancel = no mark" holds without a delete-after-create; there is never a Replace / Insert row without
  its text (FR-011a); focusing the input may collapse the page's DOM selection (PDF / Markdown / TXT share the
  document), so the pending selection must not be read again after the bar opens.
- **Alternatives**: create then `setNote` — rejected (two saves; a failed second save leaves a Replace without text);
  keep the DOM selection alive while typing — rejected (impossible once the input has focus).

## R3 — Colours (FR-011d)

- **Decision**: Insert is always made in `#ec407a` (the computer's caret pink, `INSERT_CARET_COLOR` /
  `MD_INSERT_CARET_COLOR`), in every format; Replace / Squiggly use the current mark colour (020-1 FR-003d). Making an
  Insert never changes the current colour: the PDF / MD caret path never touches `lastUsedColorHex`; on the EPUB / TXT
  range path the phone puts the current colour back after the create (those stores record the colour they were given).
- **Rationale**: the user's decision (clarification 5); pink keeps a small caret visible.

## R4 — The line-style button (FR-011)

- **Decision**: in `MobileSelectionBar` one button (icon = the current line kind's icon, default underline) opens a
  small popover beside the column — the same pattern as the colour popover — with Underline, Squiggly, Strikethrough.
  A tap marks the selection in that kind and closes it. Only one popover (colour or line style) is open at a time;
  Back closes it before the selection (a `useBackClose` entry, as the colour popover has).
- **Rationale**: 2 taps (SC-201), the column stays at 8 buttons.

## R5 — The input bar above the keyboard (FR-011b)

- **Decision**: new `MobileMarkTextBar`: fixed to the bottom; its bottom offset follows `window.visualViewport`
  (`innerHeight − (visualViewport.height + visualViewport.offsetTop)`) so it sits just above the keyboard whether the
  Android WebView resizes or overlays; falls back to the safe-area bottom. A single-line input (16 px, auto-focused,
  `enterKeyHint="done"`), a label ("Replace with" / "Text to insert", the computer's placeholder keys), Done (disabled
  while the text is empty after trimming) and Cancel. Enter = Done.
- **Rationale**: always visible above the keyboard (edge case); one field, no sheet.

## R6 — Where the input bar lives in the chrome

- **Decision**: a new chrome layer `'markText'` in core `phone-reader-chrome.ts`. Opening it closes nothing else; Back /
  Cancel / a tap on the page close it (= no mark). While it is open the selection bar is not shown and the active-tool
  chip is hidden (a layer covers the page).
- **Rationale**: Back closes the innermost first (020-1 FR-004); the same layer stack decides chip, gestures and
  selection watching.

## R7 — Shipping the three tools in the Tools panel (FR-011c)

- **Decision**: set `shippedOnPhone: true` for `squiggly`, `replace`, `insert` in `PHONE_TOOLS`. In
  `useReadingSurface`'s active-mark-tool effect: Squiggly marks at once (it joins `MARK_STYLES`); Replace / Insert open
  the input bar with a snapshot of each finished selection; Cancel leaves the tool active.

## R8 — The mark panel (FR-011a)

- **Decision**: `MobileMarkSheet` style choices become the four line kinds (Highlight, Underline, Squiggly,
  Strikethrough). For a Replace / Insert mark the style group is not shown and the note field is labelled with the
  computer's placeholders; closing with an empty field keeps the previous text (an empty save is skipped).

## R9 — Pure rules in core

- **Decision**: new `source/core/src/app-models/phone-text-marks.ts` — `LINE_MARK_KINDS`, `TEXT_MARK_KINDS`,
  `isLineMarkKind`, `isTextMarkKind`, `normalizeMarkText(text) → string | null` (trim ends; null when empty),
  `insertShapeFor(format) → 'caret' | 'range'`, `INSERT_MARK_COLOR = '#ec407a'` (equal to the app constants; a test
  pins it). Unit-tested in `source/core/tests/app-models/phone-text-marks.test.ts`.
