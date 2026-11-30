# Feature Specification: 020-2 — More ways to mark text (Squiggly, Replace, Insert)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-2)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012, FR-014 – FR-017 apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: nothing (works from the existing selection bar; does not need 020-1).

**Input**: split of 020, Story 4.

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
2. **Given** text is selected, **When** the reader picks Replace and types the replacement, **Then** the text is struck
   through and the replacement is kept as its note.
3. **Given** text is selected, **When** the reader picks Insert and types the text to insert, **Then** a caret mark is
   shown at the end of the selection and the text is kept as its note.
4. **Given** the selection bar is wider than the screen, **Then** the extra actions are reachable (scroll or "more")
   without hiding Copy.
5. **Given** a Squiggly / Replace / Insert mark, **When** the reader taps it, **Then** the existing mark panel opens and
   its kind, colour and note can be changed or the mark deleted.

### Edge Cases

- Replace or Insert is cancelled before any text is typed: no mark is created.
- The same text already has another mark: the new mark is added like on the computer (marks can overlap).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-011**: The selection bar MUST offer Squiggly, Replace and Insert in every format where the computer offers them,
  without hiding Copy or the existing actions.
- **FR-011a**: The mark panel MUST allow switching a mark between all six text mark kinds (Highlight, Underline,
  Squiggly, Strikethrough, Replace, Insert).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-201**: Each of the three new mark kinds can be made in at most 3 taps after the selection.
- **SC-005**: 100 % of marks made on the phone are present, in the same place, after closing and reopening the book.

## Assumptions

- The marks are the computer's mark kinds (same look, same Notes list entry, FR-010).
