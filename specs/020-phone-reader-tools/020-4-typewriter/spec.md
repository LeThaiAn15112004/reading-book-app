# Feature Specification: 020-4 — Typewriter note on a PDF page

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-4)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012, FR-014 – FR-017 and the FR-023 trial
apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel), 020-3 (drawing-tool gesture rules, FR-008).

**Device trial first (FR-023)**: typing, deleting and Vietnamese diacritics with Gboard and Samsung Keyboard must give
exactly the typed text. If not: the note's text is typed in a plain text field instead of in place on the page (the box
style of FR-007a still applies).

**Input**: split of 020, Story 3 (Typewriter part); clarification 2026-11-30 (whole-box style).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Type a note on the page (Priority: P1)

On a PDF, the reader taps the page with Typewriter and types a note in a text box at that place. The box can be moved,
resized and styled as a whole.

**Why this priority**: the only tool of this sub-feature.

**Independent Test**: on a PDF, place a note, type a Vietnamese sentence with diacritics, close the box, reopen the book:
the text is exactly what was typed, at the same place.

**Acceptance Scenarios**:

1. **Given** Typewriter is active, **When** the reader taps the page, **Then** a text box opens there with the on-screen
   keyboard, the box stays visible above the keyboard, and the typed text is kept when the box is closed.
2. **Given** a Typewriter note is selected, **When** the reader changes its font, size, colour, bold / italic or
   alignment, **Then** the whole box takes the new style.
3. **Given** a note made on the computer with per-word styling, **When** the reader edits its text on the phone, **Then**
   it looks the same as before and keeps that styling; the phone offers no per-word styling.
4. **Given** a note was made, **When** the reader opens the Notes list, **Then** it is listed with its page and text, and
   a tap jumps to it; undo / redo work on it.

### Edge Cases

- The reader rotates the phone with a box open: the box stays at its place on the page and keeps the typed text.
- The text does not fit the box: the box grows like on the computer.
- The keyboard covers the place tapped: the page moves so the box stays visible.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-007 (Typewriter part)**: On PDF, users MUST be able to place, move, resize and delete Typewriter notes.
- **FR-007a**: The phone Typewriter MUST style a note as a whole box (font, size, colour, bold / italic, alignment), not
  per word or per paragraph. A note that already has per-word or per-paragraph styling (made on the computer) MUST look
  the same on the phone, and editing its text on the phone MUST keep that styling; the phone MUST NOT offer to restyle
  part of it.
- **FR-009 (Typewriter part)**: Every Typewriter note MUST be undoable and redoable, listed in the Notes list, and kept
  with the book.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-401**: In 20 typed notes mixing Vietnamese diacritics, deletions and corrections on Gboard and Samsung Keyboard,
  100 % of saved texts equal the typed text.
- **SC-005**: 100 % of notes made on the phone are present, in the same place, after reopening the book.

## Assumptions

- The trial result (passed / fallback used / moved to a later spec) is recorded with the feature (parent SC-011).
