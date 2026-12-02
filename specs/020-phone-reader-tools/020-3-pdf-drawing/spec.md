# Feature Specification: 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-3)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-010, FR-012 (marks stay in the phone app), FR-014 –
FR-017 apply.

**Created**: 2026-12-01

**Status**: Implemented (2026-12-02) — `npm run check` green; device pass (quickstart.md rows 1 – 15) still open

**Depends on**: 020-1 (the tools are picked from the Tools panel).

**Input**: split of 020, Story 3 (drawing part).

## Clarifications

### Session 2026-12-02

- Q: What may the phone draw in 020-3? → A: Exactly what the computer offers for PDF drawing, with the same options: Freehand in four styles (Pen, Pencil, Marker, Brush; colour, thickness, opacity per style — Pen always opaque), the Eraser as Stroke Eraser or Partial Eraser (freehand strokes only), Shape (rectangle, ellipse, line, arrow; colour, thickness, opacity), and afterwards selecting a stroke or a shape to move, resize, restyle / recolour or delete it.
- Q: Can drawings that another app (Foxit, Acrobat…) put inside the PDF be edited on the phone, as the computer edits them by writing into the file? → A: No — shown only, never edited on the phone (parent FR-012: the phone never writes into the PDF).
- Q: Where are Undo / Redo for drawing on the phone? → A: Two buttons (Undo, Redo) next to the active-tool chip at the top centre, shown while a Draw tool is active.
- Q: How does the reader select an existing stroke or shape on the phone? → A: In normal reading, a tap on it selects it: handles appear (drag the body to move, a handle to resize) with a small panel of what the computer lets you change on it (a stroke: style, colour, thickness, opacity, Delete; a shape: colour, Delete); a tap on blank page or Back deselects.
- Q: In Page view with a Draw tool active, does a two-finger drag turn the page or pan a zoomed page? → A: A pinch zooms; a two-finger swipe turns the page when the page fits the screen; on a zoomed page a two-finger drag pans it and turns only at the page edge; in Scroll view a two-finger drag scrolls (020-1 FR-003b kept).
- Correction while planning (checked against the computer's code): the computer's Eraser has no size setting (one fixed size) and its mode is chosen per reading session; freehand strokes are not listed in the Notes list (shapes are); a selected shape offers colour and Delete (besides move / resize); Undo / Redo is the computer's ONE PDF history, so it also steps through text marks made in between. The phone follows the computer on all four points.
- Correction after the review of 2026-12-03 (checked against the computer's code): a SHAPE cannot be moved by dragging its body on the computer — it is changed by its handles (box corners / sides, a line's or arrow's two ends); a stroke is moved by its body (the computer's Hand mode, the phone's normal reading). The phone follows the computer: strokes move by body drag and resize by handles, shapes resize / reshape by handles only.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Draw and erase freehand (Priority: P1)

On a PDF, the reader draws freehand (Pen, Pencil, Marker or Brush, as on the computer) and erases strokes with the
Eraser (whole strokes, or only the part it passes over). While a drawing tool is active, one finger draws instead of
turning or scrolling the page; two fingers zoom, pan a zoomed page, scroll, or turn the page (FR-008).

**Why this priority**: the core of drawing on a touch screen, and it sets the gesture rules every drawing tool uses.

**Independent Test**: on a PDF, draw two strokes, erase one, undo and redo once; close and reopen the book: the remaining
stroke is where it was; the PDF file itself is unchanged.

**Acceptance Scenarios**:

1. **Given** Freehand (the computer's name for the drawing tool, formerly referred to here as "Pen") is active, **When**
   the reader drags one finger on the page, **Then** a stroke follows the finger with no visible lag and the page does not
   turn or scroll.
2. **Given** Freehand is active, **When** the reader uses two fingers, **Then** no stroke is drawn and: a pinch zooms; in Page
   view a two-finger swipe turns the page when the page fits the screen, while on a zoomed page a two-finger drag pans it
   and turns the page only once the page edge is reached; in Scroll view a two-finger drag scrolls.
3. **Given** the Eraser is active, **When** the reader taps or drags over a stroke, **Then** that stroke is removed and
   the removal can be undone.
4. **Given** a Draw tool is active, **When** the reader looks at the top centre, **Then** Undo and Redo buttons sit next to
   the active-tool chip (each disabled when there is nothing to undo / redo); a tap undoes / redoes the last change, as
   the computer's PDF Undo does (a stroke, an erase, a shape, a move / resize / restyle / delete — and a text mark made in
   between, since both share one history).
5. **Given** the Freehand options (style, and per style colour, thickness, opacity), **When** the reader changes them,
   **Then** the next stroke uses them and they are remembered for the next time that style is used.
6. **Given** the Eraser options, **When** the reader picks Stroke Eraser, **Then** a stroke it touches is removed whole;
   **When** the reader picks Partial Eraser, **Then** only the part it passes over is removed and the rest of the stroke
   stays (the eraser has one fixed size, as on the computer). Shapes are never erased by the Eraser.
7. **Given** a drawn stroke and normal reading (no tool active), **When** the reader taps it, **Then** it is selected:
   handles appear and a small panel offers style, colour, thickness, opacity and Delete; dragging its body moves it,
   dragging a handle resizes it, as on the computer. A tap on blank page or Back deselects it (no page turn on that tap).

### User Story 2 - Add shapes (Priority: P2)

The reader adds a rectangle, ellipse, line or arrow on a PDF page and can move, resize, recolour or delete it.

**Why this priority**: the second drawing tool; reuses the gesture rules of Story 1.

**Independent Test**: on a PDF, add an arrow and a rectangle, resize the rectangle, undo once; reopen: both are where they
were.

**Acceptance Scenarios**:

1. **Given** Shape is active with "arrow" chosen, **When** the reader drags on the page, **Then** an arrow is drawn from
   the start to the end point.
2. **Given** normal reading (no tool active), **When** the reader taps a shape, **Then** it is selected with its handles
   and a small panel (colour, Delete — as on the computer); **When** the reader drags one of its handles, **Then** it is
   resized (a line / arrow: that end moves); every handle is reachable with a finger (at least 44 × 44 pt touch area). As
   on the computer, a shape is not moved by dragging its body. A tap on blank page or Back deselects it.
3. **Given** a shape was made, **When** the reader opens the Notes list, **Then** it is listed with its page and a tap
   jumps to it and selects it. Freehand strokes are not listed (as on the computer).

### Edge Cases

- A drawing tool is active and the reader swipes near the screen edge: the system Back gesture still works; drawing never
  starts from the system gesture area.
- The reader rotates the phone while drawing: the drawing is kept in its place on the page.
- The book is in Scroll view while a drawing tool is active: one finger draws, two fingers scroll (a pinch zooms).
- Low memory phone: a drawing session on a large PDF must not make the app reload the book.
- A PDF already has drawings made by another app: they are shown as they are and cannot be selected, moved, resized,
  recoloured or deleted on the phone (the computer edits them by writing into the file; the phone never writes into the
  PDF, parent FR-012). The Eraser does not touch them.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-007**: On PDF, the phone MUST offer exactly the computer's drawing tools with the same options: Freehand in four
  styles (Pen, Pencil, Marker, Brush; colour, thickness and opacity remembered per style, Pen always opaque); the Eraser
  as Stroke Eraser (removes the whole stroke it touches) or Partial Eraser (removes only the part it passes over), one
  fixed size, acting on freehand strokes only; Shape (rectangle, ellipse, line, arrow; colour, thickness, opacity
  remembered). A drawn stroke or shape MUST be selectable afterwards to move, resize, restyle / recolour or delete it:
  in normal reading a tap on it selects it (handles + a small panel: a stroke's style, colour, thickness, opacity and
  Delete; a shape's colour and Delete — what the computer offers); while it is selected a one-finger drag on a handle
  resizes it and, for a stroke, a drag on its body moves it (a shape has no body move, as on the computer) — never a page
  turn or a scroll; a tap on blank page or Back deselects it. Nothing the computer does not offer for drawing is added on the phone. The one exception is drawings made
  by another app inside the PDF: the phone shows them but never edits them (parent FR-012).
- **FR-008**: While a drawing tool is active, one finger MUST draw and MUST NOT turn, swipe or scroll the page. Two
  fingers never draw: a pinch MUST zoom (never a turn); in Page view a two-finger swipe MUST turn the page when the page
  fits the screen, and on a zoomed page a two-finger drag MUST pan it, turning the page only at the page edge; in Scroll
  view a two-finger drag MUST scroll (020-1 FR-003b). The system Back gesture MUST keep working.
- **FR-009**: Every stroke and shape MUST be undoable and redoable in the session (the computer's one PDF history) and
  kept with the book across closing and reopening; shapes MUST be listed in the Notes list, freehand strokes are not (as
  on the computer). Undo and Redo MUST be two buttons next to the active-tool chip, shown while a
  Draw tool is active (each ≥ 44 × 44 pt, named, disabled when there is nothing to undo / redo).

### Key Entities

- **Tool options**: the computer's drawing choices — Freehand style and, per style, colour / thickness / opacity; Eraser
  mode (stroke / partial, for the reading session); shape kind, colour, thickness, opacity — remembered on the phone
  only.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-004**: While drawing with a finger, the stroke stays under the finger with no visible delay (it keeps up with a
  normal handwriting speed), and in 20 drawing attempts no page is turned or scrolled by mistake.
- **SC-005**: 100 % of strokes and shapes made on the phone are present, in the same place, after reopening the book.

## Assumptions

- Strokes and shapes are the computer's annotation kinds (FR-010) and stay in the phone app (FR-012).
