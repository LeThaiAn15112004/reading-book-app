# Feature Specification: 020-8 — Snapshot of a page region

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-8)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel).

**Input**: split of 020, Story 5 (Snapshot); clarification 2026-11-30 (Save to Photos / Share / Copy sheet).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Save or share a picture of part of a page (Priority: P1)

The reader picks Snapshot, drags a region on the page, and chooses what to do with the picture: save it to the phone's
photos, share it, or copy it.

**Why this priority**: the only story of this sub-feature.

**Independent Test**: in an EPUB and a PDF, snapshot a region with a picture and text; save it to Photos, share it to a
messaging app, copy and paste it; each result shows exactly the chosen region.

**Acceptance Scenarios**:

1. **Given** Snapshot is active, **When** the reader drags a region on a page, **Then** a small sheet offers Save to
   Photos, Share and Copy.
2. **Given** Save to Photos is chosen for the first time, **Then** the phone's photo permission is asked at that moment;
   if refused, the sheet says so and Share / Copy still work.
3. **Given** the region was dragged too small (under 24 × 24 pt), **Then** nothing is captured and the tool stays active.
4. **Given** the reader cancels the sheet, **Then** nothing is saved and the tool stays active for another region.

### Edge Cases

- The region includes the bars or the active-tool chip: they are not in the picture.
- A zoomed PDF page: the picture is at the displayed sharpness.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-020**: After a Snapshot, the phone MUST offer one sheet with Save to Photos (the phone's photo library), Share
  (the system share sheet) and Copy (the clipboard). The photo permission MUST be asked only when Save to Photos is
  chosen; if it is refused, the sheet says so and Share / Copy still work.
- **FR-020a**: The picture MUST contain only the book content of the chosen region, never the reader's bars or chips.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-801**: From releasing the drag to the sheet appearing takes under 1 second.
- **SC-802**: In 10 snapshots across EPUB, PDF, TXT and Markdown, 100 % of pictures show exactly the chosen region.

## Assumptions

- Snapshot is offered for all four formats, as on the computer.
