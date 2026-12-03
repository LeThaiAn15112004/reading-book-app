# Feature Specification: 020-4 — Typewriter note on a PDF page (as on the computer)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-4; work stays on `anle-dev`)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012, FR-014 – FR-017 and the FR-023 trial
apply.

**Created**: 2026-12-01 · **Rewritten**: 2026-12-03

**Status**: Implemented (2026-12-03) — automated checks green (`npm run check`); the keyboard trial and the device pass
(quickstart.md T1 / T2 and rows 1 – 16) are still open.

**Trial result**: not run yet (no device in this session) — the IME-proof text-field fallback is used
(`TYPEWRITER_INPUT_MODE = 'field'` in `source/app/screens/Reader/phone/logic/typewriterInputMode.ts`). Run quickstart.md
T1 (in place) and T2 (field) on `/spike/typewriter` in a development build with Gboard and Samsung Keyboard, record the
date, keyboards and failures here, and switch to `'inPlace'` only if T1 gives 20 / 20.

**Depends on**: 020-1 (Tools panel, options sheet, chip), 020-3 (Draw-tool touch rules, selection guard, Undo / Redo by
the chip).

**Reference**: the computer's Typewriter, spec [005-typewriter-note](../../005-typewriter-note/spec.md) — this
sub-feature brings it to the phone with the same behaviour, except writing into the PDF file (parent FR-012).

**Device trial first (parent FR-023)**: typing, deleting, correcting and Vietnamese diacritics with Gboard and Samsung
Keyboard must give exactly the typed text when typing in place on the page. If not: the note's text is typed in a text
field shown under the box (the box on the page shows the result live); formatting still applies to the text selected in
that field or to the whole box (FR-007c).

**Input**: User description: "plan typewriter — it will work like the desktop". Supersedes the parent's clarification of
2026-11-30 ("one style for the whole box"): the phone now formats text per range, as the computer does.

## Clarifications

### Session 2026-12-03

- Q: How close to the computer is the phone's Typewriter? → A: The same: create by tap or drag, type in place, per-range
  formatting (font, size, colour, bold, italic, underline, strikethrough, paragraph alignment), defaults for new notes
  and a note's own properties, select / move / resize / edit / delete, the same limits and the same history — only the
  writing into the PDF file is left out (parent FR-012).
- Q: Where is the Typewriter tool picked on the phone (the phone's "toolbar")? → A: In the Tools panel, Draw group, next
  to Freehand / Shapes / Eraser (PDF only), like the computer's toolbar group; once picked it shows the active-tool chip
  like every tool. No separate button on the reader's bars.
- Q: Which controls does the formatting bar above the keyboard hold? → A: One row: Bold · Italic · Underline ·
  Strikethrough · Colour · Size · Alignment (one button cycling left / centre / right / justified) · "Aa" (the full panel:
  font family, size, colour with HEX, alignment).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a note and type in it (Priority: P1)

With Typewriter picked in the Tools panel (Draw group, as on the computer's toolbar) on a PDF, a tap on the page creates
a text box there (default width, height growing with its
text) and a one-finger drag creates a box of the dragged size; the box opens for typing with the phone keyboard, stays
visible above it, and is saved when the reader leaves it.

**Why this priority**: the tool's core; everything else edits what this creates.

**Independent Test**: on a PDF, tap to place a note, type a Vietnamese sentence with diacritics and a correction, tap
outside; drag a second box and type two lines; reopen the book: both texts are exactly as typed, in place.

**Acceptance Scenarios**:

1. **Given** Typewriter is active, **When** the reader taps the page, **Then** a box opens at that point with a caret and
   the keyboard; **When** the reader drags one finger, **Then** the box takes the dragged rectangle (minimum size as on
   the computer: width ≥ 4 % of the page, height ≥ one line).
2. **Given** a box open for typing, **When** the keyboard covers its place, **Then** the page moves so the box and its
   caret stay visible above the keyboard.
3. **Given** a box with text, **When** the reader taps outside it, presses Back or picks "Done", **Then** the note is saved
   as one change; an empty new box is discarded and leaves nothing.
4. **Given** a long text, **When** it no longer fits, **Then** the box grows downward as on the computer; text is never cut
   off; at 10 000 characters further input is refused with a message.
5. **Given** two fingers while Typewriter is active, **Then** they zoom / pan / scroll / turn as for every Draw tool
   (020-3 FR-008) and no box is created; a press in the system edge band creates nothing.

---

### User Story 2 - Format text like on the computer (Priority: P1)

While typing, a formatting bar above the keyboard offers, in one row, Bold, Italic, Underline, Strikethrough, Colour,
Size, Alignment (one button cycling left / centre / right / justified) and "Aa", which opens the full panel (font family,
size, colour with HEX, alignment). With text selected a change applies to that text only; with just a caret it applies to what is typed
next; on a selected note that is not being edited it applies to the whole box.

**Why this priority**: per-range formatting is what makes it the computer's Typewriter (the user's requirement).

**Independent Test**: type "Ghi chú quan trọng", select "quan trọng", make it bold and red; put the caret at the end, turn
italic on and type " nhé"; centre the paragraph; reopen the book: the styling is exactly as set and matches the same note
made on the computer.

**Acceptance Scenarios**:

1. **Given** a range selected in the box, **When** the reader taps Bold (or changes colour, size, font, underline,
   strikethrough), **Then** only that range changes; the selection stays (the keyboard does not close).
2. **Given** a collapsed caret, **When** the reader turns a style on, **Then** the text typed next has it.
3. **Given** a selected note (not being edited), **When** the reader changes a style in its panel, **Then** the whole box
   takes it.
4. **Given** a paragraph, **When** the reader picks left / centre / right / justified, **Then** that paragraph is aligned.
5. **Given** a font family that lacks bold or italic, **Then** that control is disabled with the computer's reason.
6. **Given** a size that would make the text leave the page, **Then** the change is refused with the computer's message and
   the text is unchanged.

---

### User Story 3 - Select, move, resize, edit, delete (Priority: P1)

In normal reading (and with Typewriter active), a tap on a note selects it: outline, finger-sized handles, and a panel
with Edit, Properties and Delete. Dragging its body moves it, a handle resizes it, Edit (or a second tap) opens it for
typing.

**Why this priority**: notes are corrected and rearranged far more often than created.

**Independent Test**: select a note, move it, resize it, edit one word, delete it, undo three times: it is back as it was
after the move.

**Acceptance Scenarios**:

1. **Given** a note, **When** the reader taps it, **Then** it is selected (outline + 8 handles, each ≥ 44 × 44 pt) and its
   panel shows Edit, Properties, Delete; a tap on blank page or Back deselects.
2. **Given** a selected note, **When** the reader drags its body past the computer's 4 px threshold, **Then** it moves
   (inside its page); **When** the reader drags a handle, **Then** it resizes, never smaller than its text.
3. **Given** a selected note, **When** the reader taps it again or taps Edit, **Then** it opens for typing with the caret at
   the tap.
4. **Given** create, move, resize, a finished edit, a format change or delete, **Then** each is exactly one Undo / Redo step
   (the chip's buttons; the computer's one PDF history).
5. **Given** a note, **When** the reader opens the Notes list, **Then** it is listed with its page and text; a tap jumps to
   it and selects it.

---

### User Story 4 - Defaults for new notes and a note's properties (Priority: P2)

The Typewriter tool's options (long-press the chip or its row, 020-1) set the defaults of NEW notes — font, size, colour,
styles, alignment — remembered across books and restarts and reset by Reset App Settings. A selected note's Properties
show and change that note's own style.

**Why this priority**: the computer's two-mode properties panel; useful but secondary to typing and formatting.

**Independent Test**: set defaults to 18 pt blue italic; place a new note: it starts with them; restart the app: the
defaults are kept; open a note's Properties: it shows that note's own style, and changing it does not change the defaults.

**Acceptance Scenarios**:

1. **Given** the Typewriter options, **When** the reader changes a default, **Then** only notes created afterwards use it.
2. **Given** a note made on the computer with per-range styling, **When** it is shown and edited on the phone, **Then** it
   looks the same and keeps every range's style.

### Edge Cases

- The reader rotates the phone while typing: the box stays at its place on the page, the text and caret are kept.
- The keyboard changes height (emoji / handwriting panel): the box stays visible above it.
- Composing text (Vietnamese Telex / VNI, predictive suggestions) is never committed half-way: the note gets the final
  text only.
- Pasted text arrives as plain text, taking the style at the caret (as on the computer).
- A note made on the computer is "not in the file" there: on the phone it is shown and edited normally (the phone never
  writes the file, so the state has no meaning here).
- A text box another app put inside the PDF is shown as the computer shows it and is not editable on the phone (020-3
  rule for other apps' objects).
- Undo while typing undoes the typing step of the box (as on the computer), not an older history entry.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-007 (Typewriter part)**: On PDF, the phone MUST offer the computer's Typewriter, picked in the Tools panel's Draw
  group next to Freehand / Shapes / Eraser (no separate button on the reader's bars) and shown by the active-tool chip
  while on (020-1): create by tap (default width) or
  one-finger drag (that rectangle), type in place, select, move, resize, edit and delete, with the computer's limits
  (box inside its page, width ≥ 4 % of the page, height ≥ one line and never less than its text, 10 000 characters).
- **FR-007a**: The phone MUST format text per range exactly as the computer does: font family, size, colour, bold,
  italic, underline, strikethrough, and paragraph alignment (left, centre, right, justified); a change applies to the
  selected range, else to the text typed next at a caret, else (selected note, not editing) to the whole box. Notes made
  on either host MUST look the same on the other. (Supersedes the parent's 2026-11-30 "whole box" clarification.)
- **FR-007b**: The font families, the disabled styles and the size refusals MUST be the computer's (same list, same
  reasons, same messages).
- **FR-007c**: While typing, ONE row above the keyboard MUST hold Bold, Italic, Underline, Strikethrough, Colour, Size,
  Alignment (one button cycling left → centre → right → justified, showing the current one) and "Aa" (the full panel:
  font family, size, colour with HEX, alignment). These controls MUST NOT close the keyboard or take the selection from
  the box; their changes show at once on the page; each is ≥ 44 × 44 pt.
- **FR-007d**: The Typewriter options MUST set the defaults of new notes (persisting across books and restarts, reset by
  Reset App Settings); a selected note's Properties MUST change only that note.
- **FR-007e**: Text input MUST give exactly the typed text, including Vietnamese composed with the phone's keyboards; a
  composition is committed only when it is finished.
- **FR-008 (Typewriter part)**: With Typewriter active, one finger creates (tap / drag) and two fingers zoom / pan /
  scroll / turn (020-3 FR-008); a press in the system edge band creates nothing.
- **FR-009 (Typewriter part)**: Create, move, resize, a finished edit, a format change and delete MUST each be one step of
  the computer's one PDF history (Undo / Redo by the chip); Typewriter notes MUST be listed in the Notes list and kept
  with the book.
- **FR-009a**: Notes MUST stay in the phone app (parent FR-012): nothing is written into the PDF, and the phone shows no
  "not in the file" state.
- **FR-009b**: Every control (formatting bar, panel, handles) MUST be ≥ 44 × 44 pt, named for screen readers, announce its
  on / off state, and exist in English and Vietnamese.

### Key Entities

- **Typewriter note**: the computer's row — plain text, its box on the page, and the rich text (base style + styled ranges
  + paragraph alignment); the same data on both hosts.
- **Typewriter defaults**: the style of new notes (font, size, colour, styles, alignment), remembered on the phone only.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-401**: In 20 typed notes mixing Vietnamese diacritics, deletions and corrections on Gboard and Samsung Keyboard,
  100 % of saved texts equal the typed text.
- **SC-402**: A note styled on the phone and the same note styled the same way on the computer look identical (side-by-side
  screenshots, 10 notes covering every style and alignment).
- **SC-403**: A new note can be placed and typed into within 2 taps; a range can be made bold within 2 taps after
  selecting it.
- **SC-404**: While typing, the box with its caret stays fully visible above the keyboard in 100 % of 20 placements across
  the page (top, middle, bottom).
- **SC-005**: 100 % of notes made on the phone are present, in the same place and with the same styling, after reopening
  the book.

## Assumptions

- The trial result (passed / fallback used / moved to a later spec) is recorded with the feature (parent SC-011).
- The computer's Typewriter fonts can be shown on the phone; which files the phone carries is a planning decision.
- Notes are stored as the computer's rows; the phone has no file sync, so a note never reaches the PDF from the phone.
- The "Aa" panel, the note's Properties and the tool's options show the same full set of controls (font family, size,
  colour with HEX, styles, alignment), each acting on its own target (the text being typed, the selected note, the
  defaults).
