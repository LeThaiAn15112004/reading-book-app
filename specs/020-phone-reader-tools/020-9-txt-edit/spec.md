# Feature Specification: 020-9 — Edit a TXT book on the phone

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-9)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 (TXT edits are the app's own copy), FR-015 –
FR-017 apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel). If 020-5 has shipped, an edit also rebuilds the book's text index (FR-006b).

**Input**: split of 020, Story 6.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Edit the text (Priority: P1)

The reader picks Edit on a TXT book and edits its text like on the computer: changes are saved as the app's own copy (the
original file is never written), undo / redo work, and marks follow the edited text.

**Why this priority**: the only story of this sub-feature.

**Independent Test**: open a TXT, switch to Edit, change a line, leave and reopen: the change is there; the original file
is byte-identical.

**Acceptance Scenarios**:

1. **Given** Edit is active on a TXT, **When** the reader types, **Then** the text changes and is saved without a separate
   save step.
2. **Given** a mark covers words that are edited, **Then** the mark follows the computer's rule (an edit inside a mark
   removes it, one entirely before it moves it, one entirely after it leaves it).
3. **Given** edits were made, **When** the reader uses undo / redo, **Then** the text and marks go back / forward together.
4. **Given** Edit is active, **When** the reader returns to normal reading, **Then** the text is read-only again and page
   gestures work.

### Edge Cases

- A TXT above the computer's editable size limit: Edit is disabled with the reason (opens read-only).
- The app is closed right after typing: the last typed text is saved.
- A save fails (no storage): the reader is told, the text is kept on screen, and saving is retried.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-021**: TXT Edit MUST save edits as the app's own copy with the same rules as the computer (marks follow or are
  removed by the edit, undo / redo), and MUST NOT write the original file.
- **FR-021a**: A text revision and the marks it changes MUST be saved together: never one without the other.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-010**: After editing a TXT book on the phone, the original file is byte-identical and 100 % of edits are present
  after reopening the book.

## Assumptions

- The editable size limit is the computer's.
