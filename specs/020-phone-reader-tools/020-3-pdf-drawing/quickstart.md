# Quickstart: validating 020-3 — Draw on a PDF page

## Automated checks (repository root)

```bash
npm run sdk:test                 # incl. reader-gesture (classifyTwoFingerMove, startsInSystemEdge), phone-reader-tools, phone-reader-chrome
npm run mobile:test              # incl. the Mobile ink store + shape saves against the contract fixtures
npm run mobile:typecheck:web
npm run typecheck                # the computer still compiles: renderer additions are optional
npm run lint
npm run check:boundaries
```

## Device pass (Android, `npm run android`, one PDF)

| # | Steps | Expected | Spec |
|---|---|---|---|
| 1 | Tools → Freehand; draw two strokes with one finger | Each stroke follows the finger with no visible delay; the page never turns or scrolls (20 tries) | US1 sc. 1, SC-004 |
| 2 | Freehand options: Marker, change colour / thickness / opacity; draw; close and reopen the options | The stroke uses them; the choices are kept per style | US1 sc. 5 |
| 3 | With Freehand on: pinch; on a fitted page swipe two fingers; zoom in and drag two fingers | Pinch zooms, no stroke; fitted page turns; zoomed page pans and turns only at its edge | US1 sc. 2, FR-008 |
| 4 | Scroll view, Freehand on: two-finger drag | Scrolls; no stroke | Edge case |
| 5 | Start a stroke at the very left / right edge | No stroke; the system Back gesture works | Edge case |
| 6 | Eraser (Stroke) over one stroke; Eraser (Partial) across another | First removed whole; second cut where the eraser passed; shapes untouched | US1 sc. 3, 6 |
| 7 | Undo / Redo by the chip, several times | Steps back and forward through the drawing changes (and a highlight made in between) | US1 sc. 4 |
| 8 | Tools off; tap a stroke; change style / colour / thickness / opacity; drag it; drag a handle; Back | Selected with handles ≥ 44 pt; each change applies; moved / resized; Back deselects | US1 sc. 7 |
| 9 | Shapes: arrow, rectangle; tap the rectangle; resize it by a corner; tap the arrow, drag one end; recolour; Undo; drag a shape's body | Drawn start → end; resized / end moved / recoloured; Undo reverts the last change; dragging a shape's body does not move it (as on the computer) | US2 sc. 1, 2 |
| 10 | Notes list | The shapes are listed with their page, a tap jumps to and selects one; strokes are not listed | US2 sc. 3 |
| 11 | Rotate while drawing / with a selection | Everything stays in place on the page | Edge case |
| 12 | Close and reopen the book; compare the file's SHA-256 before / after | Every stroke and shape is back in place; the PDF file is unchanged | SC-005, FR-012 |
| 13 | A PDF with Foxit / Acrobat drawings | Shown; cannot be selected or erased | Edge case |
| 14 | Make the same strokes and shapes on the computer in the same PDF; compare screenshots | Same look per style / shape | FR-010 |
| 15 | Vietnamese UI; TalkBack on the chip buttons, the options and the selection panel | All texts in Vietnamese; every control named | FR-015, FR-016 |
