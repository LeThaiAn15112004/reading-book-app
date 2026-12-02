# Data model: 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes)

No new stored data and no migration. The phone writes the computer's existing rows into its own `notes` table (same
`note_json` layout, shared statements / codec in `source/core/src/db/overlay/`). Everything else is a preference the
computer already has, or session-only chrome state.

## Stored rows (unchanged schema — `notes` + `note_json`)

| Mark | `note_json.type` | Payload | Written by | Listed in Notes |
|---|---|---|---|---|
| Freehand stroke | `ink` | `pdfInk`: one stroke — page index, normalized centre-line `paths`, `width` (fraction of page width), `penStyle` (`pen` / `pencil` / `marker` / `brush`); `colorHex` `#RRGGBB`; `opacity` 0–1 (Pen = 1) | `overlay.saveInk` / `deleteInk` (NEW on Mobile) | no (as on the computer) |
| Shape | annotation, style kind `rectangle` / `ellipse` / `line` / `arrow` | `pdfAnnotation.rects[0]` (box) + `pdfAnnotation.shape` (pen width; `line` = endpoints for line / arrow); `colorHex` `#RRGGBBAA` (opacity in the alpha) | `overlay.saveHighlight` / `deleteHighlight` (shape kinds NEW on Mobile) | yes |

Validation (identical to Main): a stroke's locator is a `page-rect` on its page and agrees with the stroke
(`isConsistentPdfInk`), colour is a hex colour, `0 < opacity ≤ 1`; a shape kind must carry `pdfAnnotation.shape`,
`line` / `arrow` must carry endpoints, no other kind may carry a shape. Neither is ever written into the PDF file
(parent FR-012).

Partial erase: a touched stroke becomes its remaining pieces (`applyPartialErase`): the original row is updated with the
first piece and new rows are added for the others, or deleted when nothing is left — the computer's behaviour, one undo
step for the gesture.

## Preferences (renderer `localStorage`, the computer's stores — the phone WebView keeps its own copy)

| Preference | Store / key | Fields |
|---|---|---|
| Freehand | `pdfInkPrefsStore` / `readmate.pdfInkPrefs.v1` | `tool` (the style), `styles[style] = { colorHex, width, opacity }` |
| Shapes | `pdfShapePrefsStore` / `readmate.pdfShapePrefs.v1` | `kind`, `colorHex`, `width`, `opacity` |

Both are already reset by Settings → Reset App Settings (`APP_SETTINGS_RESETTERS`).

## Chrome state additions (core `phone-reader-chrome.ts`, session-only)

| Addition | Rule |
|---|---|
| `eraserMode: 'stroke' \| 'partial'` | default `stroke`; changed in the Eraser's options; reset by `open-book` (the computer keeps it per reading session) |
| layer `drawingSelection` | the selected stroke / shape panel; opened when something is selected, closed (and the selection cleared) by Back; a tap on blank page deselects |

## Selection (session-only, the computer's stores)

`pdfInkStore.selectedId` (a stroke) or `pdfHighlightsStore.focusedHighlightId` when it is a shape row — at most one of the
two at a time (selecting one clears the other, as on the computer).

## State transitions (one finger = F1, two fingers = F2)

```text
normal reading ──tap stroke / shape──▶ selected [drawingSelection]
selected stroke ──F1 drag on body──▶ moved (1 undo step)   selected ──F1 drag on handle──▶ resized (1 undo step)
(a shape has no body move, as on the computer: its handles resize it, a line's / arrow's ends move)
selected ──tap blank / Back──▶ normal reading
Draw tool active ──F1 drag──▶ stroke / shape / erase (1 undo step)
Draw tool active ──F1 down, then F2 down──▶ draft cancelled (nothing saved) → pinch / pan / swipe (R3)
Draw tool active ──F1 down in the 24 px edge band──▶ ignored (system Back gesture)
```
