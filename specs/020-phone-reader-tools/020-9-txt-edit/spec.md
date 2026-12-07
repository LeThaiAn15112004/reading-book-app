# Feature Specification: 020-9 — Edit a TXT book on the phone

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-9)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 (TXT edits are the app's own copy), FR-015 –
FR-017 apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel). If 020-5 has shipped, an edit also rebuilds the book's text index (FR-006b).

**Input**: split of 020, Story 6.

## Clarifications

### Session 2026-12-07

- Q: Up to how many characters may a TXT book be edited on the phone? → A: A phone limit of its own, set by a device
  trial on the trial phone (each keystroke ≤ 100 ms at the limit length); 100 000 characters until the trial is recorded.
- Q: How does the reader undo / redo while editing a TXT on the phone? → A: Undo and Redo buttons next to the "Edit"
  active-tool chip at the top, as for PDF drawing (020-3).
- Q: While Edit is active, what does a text selection show — the system's editing menu or the app's mark bar? → A: Only
  the system's editing menu (Cut / Copy / Paste / Select all); marking happens after leaving Edit.
- Q: Where and when does the phone show the save state while editing? → A: Always, as one small line under the "Edit"
  chip: Saved / Unsaved changes / Saving… / Couldn't save · Retry.
- Q: With the keyboard closed, what does Android Back do while editing? → A: It leaves Edit for normal reading and saves
  at once; a second Back leaves the book.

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
3. **Given** edits were made, **When** the reader taps Undo / Redo next to the "Edit" chip, **Then** the text and marks
   go back / forward together.
4. **Given** Edit is active, **When** the reader returns to normal reading (the chip's ✕, or Back with the keyboard
   closed), **Then** pending edits are saved at once, the text is read-only again and page gestures work; a second Back
   leaves the book.
5. **Given** Edit is active, **When** the reader selects text, **Then** only the system's editing menu shows (Cut / Copy /
   Paste / Select all) — no mark bar; **When** the reader leaves Edit and selects text, **Then** the mark bar shows as
   usual.

### Edge Cases

- A TXT above the phone's edit limit (FR-021b): Edit is disabled with the reason (opens read-only).
- The app is closed right after typing: the last typed text is saved (FR-021f — leaving Edit, leaving the book or the
  app going to the background saves at once, without the typing pause).
- A save fails (no storage): the line under the "Edit" chip shows "Couldn't save · Retry", the text is kept on screen,
  and saving is retried (FR-021e).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-021**: TXT Edit MUST save edits as the app's own copy with the same rules as the computer (marks follow or are
  removed by the edit, undo / redo), and MUST NOT write the original file.
- **FR-021a**: A text revision and the marks it changes MUST be saved together: never one without the other.
- **FR-021b**: The phone MUST use its own edit limit, set by a device trial on the parent's trial phone: the largest
  length at which each keystroke shows within 100 ms. Until the trial is recorded, the limit is 100 000 characters. A
  longer TXT opens read-only, with Edit disabled and the reason. The computer's limit (400 000) is unchanged.
- **FR-021c**: While Edit is active, Undo and Redo buttons MUST sit next to the "Edit" active-tool chip at the top (the
  020-3 drawing pattern), each disabled when there is nothing to undo / redo, and MUST NOT be covered by the keyboard.
- **FR-021d**: While Edit is active, a selection MUST show only the system's editing menu: the app's selection / mark bar
  and the Mark text tools are not offered until Edit is left.
- **FR-021e**: While Edit is active, one small line under the "Edit" chip MUST always show the save state with the
  computer's wording and rule: "Saved" only after a successful save with nothing left to save; otherwise "Unsaved
  changes", "Saving…" or "Couldn't save" with a Retry button. It is announced to screen readers when it changes to
  "Couldn't save".
- **FR-021f**: Edit is a layer for Back: with the keyboard closed, Back MUST leave Edit for normal reading (not leave
  the book), and leaving Edit, leaving the book or the app going to the background MUST save pending edits at once.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-010**: After editing a TXT book on the phone, the original file is byte-identical and 100 % of edits are present
  after reopening the book.
- **SC-010a**: On the trial phone, at the phone's edit limit, each keystroke shows on screen within 100 ms.

## Assumptions

- The phone's edit limit is measured on the parent's trial phone (FR-021b); the computer's limit stays 400 000.
