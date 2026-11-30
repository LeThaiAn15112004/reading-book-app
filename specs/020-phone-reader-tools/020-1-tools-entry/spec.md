# Feature Specification: 020-1 — Tools entry on the phone reader

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-1)

**Parent**: [020 Phone reader tools](../spec.md) — the tool inventory, clarifications and shared rules (FR-010, FR-012,
FR-014 – FR-017, FR-022, FR-023) live there and apply here.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: nothing (first sub-feature; every tool of 020-3 … 020-9 is opened from here).

**Input**: User description: "tách 020 này thành các nhánh khác nhau … 020-1 020-2" — split of 020, Story 1.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open the tools from the reader (Priority: P1)

A reader on the phone wants a tool the computer has. In the reader's bottom bar there is one "Tools" control. It opens a
panel listing the tools available for this book's format, grouped like the computer's toolbar (Navigate, Mark text, Draw,
Tools), each with an icon and a name. Picking a tool makes it the active tool; the bottom bar shows which tool is active
and a one-tap way back to normal reading.

**Why this priority**: every tool sub-feature is reached through this entry point.

**Independent Test**: open an EPUB, a PDF, a TXT and a Markdown book; open Tools in each; the list shows exactly the tools
of the parent inventory's "020" column that this format supports and that have shipped; picking one shows it as active;
"Done" returns to normal reading. Until other sub-features ship, the panel can be tested with the tools already shipped
(an empty group is not shown).

**Acceptance Scenarios**:

1. **Given** a PDF is open, **When** the reader opens Tools, **Then** the panel lists the shipped Navigate, Mark text and
   Draw tools available for PDF, grouped and labelled, each at least 44 × 44 pt.
2. **Given** an EPUB is open, **When** the reader opens Tools, **Then** no PDF-only tool (Pen, Shape, Eraser, Typewriter)
   is shown.
3. **Given** a tool is active, **When** the reader taps the active-tool chip or "Done", **Then** the reader is back in
   normal reading (select mode) and page turning by swipe / edge tap works again.
4. **Given** the Tools panel is open, **When** the reader presses Android Back, **Then** the panel closes and the book
   stays open.
5. **Given** a tool is active, **When** the reader leaves the book and opens it again, **Then** the reader is in normal
   reading (the active tool is not remembered across openings).
6. **Given** any book is open, **Then** the Tools panel never lists Hand, File Attachment, Export PDF with annotations
   or Relink.

### Edge Cases

- A tool needs something the phone does not offer right now (no voice for the book's language, translation model not
  downloaded and the reader declined): the tool is listed but disabled with the reason, never silently missing.
- The reader opens Tools while text is selected: the selection is dropped first (one layer at a time, Back closes the
  innermost).
- A tool is active and the bars auto-hide: the active-tool chip stays visible so the reader knows what a touch does.
- No tool of a group applies to the format: the group is not shown.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The phone reader MUST offer one "Tools" entry in its bottom bar that opens a panel of the tools available for
  the open book's format, grouped and named like the computer's toolbar groups.
- **FR-002**: The panel MUST list only tools that both the format supports and the phone provides; a tool that the phone
  provides but cannot run right now MUST be shown disabled with a short reason.
- **FR-003**: Picking a tool MUST make it the active tool, show it in an always-visible chip while active (also when the
  bars hide), and offer a one-tap return to normal reading.
- **FR-004**: Every tool panel and option sheet MUST close on Android Back before the book does, innermost layer first.
- **FR-005**: The active tool MUST reset to normal reading when the book is closed or another book is opened.
- **FR-013**: Every phone tool MUST be adapted to touch: its controls live in the bottom bar or a sheet, never in keyboard
  shortcuts; results are the same as on the computer.

### Key Entities

- **Tool**: a reading action the reader can make active (name, group, icon, formats it applies to, whether the phone
  provides it, why it is disabled when it is).
- **Active tool state**: which tool is active in the open book (one at a time, resets when the book closes).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A reader reaches any shipped tool from the open book in at most 2 taps.
- **SC-002**: For each format, the Tools panel lists every shipped tool the computer offers for that format; zero tools
  are shown for a format that does not support them.
- **SC-006**: Android Back closes the innermost open tool layer first in 100 % of tested layers (Tools panel, tool options,
  and each tool's own panels).

## Assumptions

- The entry point is one "Tools" control in the bottom bar opening a bottom sheet, not a copy of the computer's toolbar;
  the frequent text marks stay in the selection bar (020-2).
- "Select" is the normal reading mode and is not listed; Reading settings stay in the Appearance sheet ("Aa").
- Follows spec 019's phone reader structure (one reading surface, one chrome store, Back per layer).
