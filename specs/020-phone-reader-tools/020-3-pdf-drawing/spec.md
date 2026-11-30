# Feature Specification: 020-3 — Draw on a PDF page (Pen, Eraser, Shape)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-3)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012 (marks stay in the phone app), FR-014 –
FR-017 apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (the tools are picked from the Tools panel).

**Input**: split of 020, Story 3 (drawing part).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Draw and erase freehand (Priority: P1)

On a PDF, the reader draws freehand with a Pen and erases strokes with the Eraser. While a drawing tool is active, one
finger draws instead of turning or scrolling the page; two fingers still pan and zoom.

**Why this priority**: the core of drawing on a touch screen, and it sets the gesture rules every drawing tool uses.

**Independent Test**: on a PDF, draw two strokes, erase one, undo and redo once; close and reopen the book: the remaining
stroke is where it was; the PDF file itself is unchanged.

**Acceptance Scenarios**:

1. **Given** Pen is active, **When** the reader drags one finger on the page, **Then** a stroke follows the finger with no
   visible lag and the page does not turn or scroll.
2. **Given** Pen is active, **When** the reader uses two fingers, **Then** the page pans / zooms and no stroke is drawn.
3. **Given** the Eraser is active, **When** the reader taps or drags over a stroke, **Then** that stroke is removed and
   the removal can be undone.
4. **Given** pen options (colour, thickness), **When** the reader changes them, **Then** the next stroke uses them and they
   are remembered for the next time the Pen is used.

### User Story 2 - Add shapes (Priority: P2)

The reader adds a rectangle, ellipse, line or arrow on a PDF page and can move, resize, recolour or delete it.

**Why this priority**: the second drawing tool; reuses the gesture rules of Story 1.

**Independent Test**: on a PDF, add an arrow and a rectangle, resize the rectangle, undo once; reopen: both are where they
were.

**Acceptance Scenarios**:

1. **Given** Shape is active with "arrow" chosen, **When** the reader drags on the page, **Then** an arrow is drawn from
   the start to the end point.
2. **Given** a shape is selected, **When** the reader drags one of its handles, **Then** it is resized; every handle is
   reachable with a finger (at least 44 × 44 pt touch area).
3. **Given** a stroke or shape was made, **When** the reader opens the Notes list, **Then** it is listed with its page and a
   tap jumps to it.

### Edge Cases

- A drawing tool is active and the reader swipes near the screen edge: the system Back gesture still works; drawing never
  starts from the system gesture area.
- The reader rotates the phone while drawing: the drawing is kept in its place on the page.
- The book is in Scroll view while a drawing tool is active: one finger draws, two fingers scroll.
- Low memory phone: a drawing session on a large PDF must not make the app reload the book.
- A PDF already has drawings made by another app: they are shown as they are; this sub-feature does not change how they
  are handled.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-007**: On PDF, users MUST be able to draw with Pen, erase with Eraser and add Shapes (rectangle, ellipse, line,
  arrow), with colour / thickness / kind options remembered per tool.
- **FR-008**: While a drawing tool is active, one finger MUST draw and MUST NOT turn, swipe or scroll the page; two fingers
  MUST pan and zoom; the system Back gesture MUST keep working.
- **FR-009**: Every stroke and shape MUST be undoable and redoable in the session, listed in the Notes list, and kept with
  the book across closing and reopening.

### Key Entities

- **Tool options**: per-tool choices (colour, thickness, shape kind), remembered on the phone only.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-004**: While drawing with a finger, the stroke stays under the finger with no visible delay (it keeps up with a
  normal handwriting speed), and in 20 drawing attempts no page is turned or scrolled by mistake.
- **SC-005**: 100 % of strokes and shapes made on the phone are present, in the same place, after reopening the book.

## Assumptions

- Strokes and shapes are the computer's annotation kinds (FR-010) and stay in the phone app (FR-012).
