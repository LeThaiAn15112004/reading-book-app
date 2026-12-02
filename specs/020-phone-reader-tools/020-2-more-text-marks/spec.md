# Feature Specification: 020-2 — More ways to mark text (Squiggly, Replace, Insert)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-2)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012, FR-014 – FR-017 apply.

**Created**: 2026-12-01

**Status**: Implemented (2026-12-02) — automated checks green; device pass (quickstart.md steps 1 – 11) still open

**Depends on**: 020-1 (shipped): the three tools are already in the phone tool catalogue (`shippedOnPhone: false`);
020-2 ships them in the selection bar AND the Tools panel.

**Input**: split of 020, Story 4.

## Clarifications

### Session 2026-12-02

- Q: Where do Squiggly / Replace / Insert go in the selection bar (now a vertical column on the left edge)? → A: Underline, Squiggly and Strikethrough are grouped behind ONE "line style" button that opens the three choices beside the column; Replace and Insert are two buttons of their own (the column has 8 buttons: colour, highlight, line style, replace, insert, note, copy, close).
- Q: Where does the reader type the replacement / inserted text, and when is the mark made? → A: A small input bar at the bottom of the screen, above the keyboard, with Done and Cancel; the mark is made only on Done with non-empty text; Cancel, Back or empty text make nothing.
- Q: What does a finished selection do while Replace or Insert is the active tool (Tools panel, 020-1 FR-003a)? → A: The input bar opens at once; Done makes the mark and the reader can select the next passage; Cancel makes nothing and the tool stays active.
- Q: Can the mark panel switch a mark to or from Replace / Insert? → A: No. The panel switches freely among the four line kinds (Highlight, Underline, Squiggly, Strikethrough); a Replace or Insert mark keeps its kind — its text and colour can be edited, or it can be deleted.
- Q: Which colour do new Insert and Replace marks get? → A: Insert is always made in the computer's fixed caret pink (`#ec407a`); Replace uses the current mark colour (like Strikethrough); both can be recoloured afterwards in the mark panel.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Squiggly, Replace and Insert from the selection bar (Priority: P1)

Besides Highlight / Underline / Strikethrough, the reader can mark selected text with Squiggly, Replace (strike + note of
the replacement) and Insert (a caret + note of the inserted text), from the same selection bar, in EPUB, PDF, TXT and
Markdown.

**Why this priority**: completes the computer's "Mark text" group with the flow the phone already has; small and safe.

**Independent Test**: select a sentence in an EPUB, a PDF, a TXT and a Markdown book; apply Squiggly, Replace and Insert;
each appears on the page and in the Notes list like on the computer; close and reopen: they are still there.

**Acceptance Scenarios**:

1. **Given** text is selected, **When** the reader picks Squiggly, **Then** a wavy underline appears under the selection.
2. **Given** text is selected, **When** the reader picks Replace, **Then** an input bar opens at the bottom of the screen,
   above the keyboard, and the selection stays; **When** the reader types the replacement and taps Done, **Then** the
   text is struck through and the replacement is kept as its note.
3. **Given** text is selected, **When** the reader picks Insert, types the text to insert in the input bar and taps
   Done, **Then** the computer's Insert mark for that format is made, in the computer's caret pink, with the text as its
   note: in PDF and Markdown a caret at the end of the selection; in EPUB and TXT (which have no caret on the computer)
   the selection with a dashed underline.
4. **Given** text is selected, **When** the reader taps the line-style button, **Then** Underline, Squiggly and
   Strikethrough open beside the column; **When** the reader picks one, **Then** the selection is marked in that style
   and the choices close. The column shows 8 buttons (colour, highlight, line style, replace, insert, note, copy, close)
   and Copy is never hidden; on a screen too short for the column it scrolls.
5. **Given** a Squiggly mark, **When** the reader taps it, **Then** the existing mark panel opens and its kind can be
   switched among Highlight, Underline, Squiggly and Strikethrough, its colour and note changed, or the mark deleted.
   **Given** a Replace or Insert mark, **When** the reader taps it, **Then** the panel opens with its text (the
   replacement / inserted text) and colour editable and Delete; it offers no kind switch.
6. **Given** the Replace / Insert input bar is open, **When** the reader taps Cancel, presses Back or taps Done with only
   spaces, **Then** no mark is made and the selection bar is back.
7. **Given** Replace is the active tool (picked in the Tools panel), **When** the reader finishes selecting text,
   **Then** the input bar opens at once (no selection bar); Done makes the mark, Cancel makes nothing, and Replace stays
   active for the next selection. The same for Insert; Squiggly marks at once like Highlight.

### Edge Cases

- Replace or Insert is cancelled (Cancel, Back) or confirmed with empty / spaces-only text: no mark is created; the text
  is kept as typed (untrimmed inside, leading / trailing spaces removed) when it is confirmed.
- The keyboard opens over the bottom of the screen: the input bar stays visible just above it, never under it.
- The same text already has another mark: the new mark is added like on the computer (marks can overlap).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-011**: The selection bar MUST offer Squiggly, Replace and Insert in every format where the computer offers them,
  without hiding Copy or the existing actions. Underline, Squiggly and Strikethrough MUST be grouped behind one
  "line style" button that opens the three choices beside the column (one tap picks and marks, the choices then close;
  Back closes them first); Replace and Insert MUST each be a button of the column.
- **FR-011a**: The mark panel MUST allow switching a mark among the four line kinds (Highlight, Underline, Squiggly,
  Strikethrough). A Replace or Insert mark MUST keep its kind: the panel shows its text (editable; emptying it and
  closing keeps the previous text) and colour, and Delete — never a kind switch, so no Replace / Insert mark exists
  without its text and no caret has to be recomputed.
- **FR-011b**: Replace and Insert MUST ask for their text first, in an input bar at the bottom of the screen kept above
  the keyboard (Done, Cancel; Back = Cancel), and make the mark only when Done is tapped with non-empty text — the same
  order as the computer. While the input bar is open the selection is kept.
- **FR-011c**: Squiggly, Replace and Insert MUST be shipped in the Tools panel (020-1) as Mark text tools: Squiggly marks
  each finished selection at once; Replace / Insert open the input bar at once for each finished selection (Done = mark,
  Cancel = nothing, the tool stays active in both cases).
- **FR-011d**: A new Insert mark MUST be made in the computer's fixed caret colour (`#ec407a`), whatever the current mark
  colour; a new Replace mark (like every other line kind) MUST use the current mark colour (020-1 FR-003d). Making an
  Insert mark does not change the current colour. Both can be recoloured afterwards in the mark panel.
- **FR-011e**: An Insert mark MUST be the computer's Insert row for the book's format (parent FR-010): a caret at the
  end of the selection in PDF and Markdown, the selected range (dashed underline) in EPUB and TXT.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-201**: Each of the three new mark kinds can be made in at most 3 taps after the selection.
- **SC-005**: 100 % of marks made on the phone are present, in the same place, after closing and reopening the book.

## Assumptions

- The marks are the computer's mark kinds (same look, same Notes list entry, FR-010).
