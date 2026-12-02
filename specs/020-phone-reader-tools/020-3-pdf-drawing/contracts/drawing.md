# Contract: drawing on a PDF page on the phone (020-3)

Everything the computer does is reused as is; this contract lists only what is ADDED. Additions to shared code are
optional and never used by the computer (parent FR-017).

## Core

### `app-models/phone-reader-tools.ts`

- `pen`, `eraser`, `shape`: `shippedOnPhone: true` (PDF only, kind `draw`), `hasOptions: true`. `typewriter` unchanged
  (020-4).

### `app-models/phone-reader-chrome.ts`

```ts
type ChromeLayer = … | 'drawingSelection'          // the selected stroke / shape panel
interface ChromeState { …; eraserMode: 'stroke' | 'partial' }   // default 'stroke', reset by open-book
type ChromeEvent = … | { type: 'eraser-mode'; mode: 'stroke' | 'partial' }
```

`tool-pick` / `tool-clear` leave `drawingSelection` alone; `swipesAllowed` is false while it is open (a layer).

### `app-models/reader-gesture.ts`

```ts
/** The 020-1 swipe rule extended with pinch and pan, for two fingers while a Draw tool has the one-finger touch. */
export function classifyTwoFingerMove(
  start: readonly [GesturePoint, GesturePoint],
  now: readonly [GesturePoint, GesturePoint],
  context: { view: 'page' | 'scroll'; zoomEdge: ZoomEdge | null },
): 'pinch' | 'pan' | 'swipe-next' | 'swipe-prev' | null
/** A press this close to the screen's left / right edge belongs to the system Back gesture. */
export const SYSTEM_EDGE_PX = 24
export function startsInSystemEdge(x: number, screenWidth: number): boolean
```

Rules (tested): spread change ≥ `PINCH_MAX_SPREAD_PX` → `pinch` (never a turn); Scroll view → `pan`; Page view with
`zoomEdge === null` (fitted) → the 020-1 swipe (`recognizeTwoFingerSwipe`), else `pan` until the edge in the move's
direction is reached, then the swipe; too small a move → `null`.

## Shared renderer — `components/reader/renderers/pdf/PdfRenderer.tsx` (optional, phone only)

```ts
interface PdfRendererApi {
  …
  /** Drop the press in progress (ink / shape / eraser draft, selection drag) without saving it. */
  cancelGesture: () => void
  /** The selected stroke / shape, or one of its handles, is under client (x, y). */
  isSelectionAt: (x: number, y: number) => boolean
}
/** Touch: handle hit areas of at least 44 × 44 pt. */
coarseHandles?: boolean
```

## Undo router — `screens/Reader/logic/pdfInk/pdfUndoRouter.ts`

```ts
export function pdfCanUndo(): boolean   // read-only: whether pdfUndo() would do something
export function pdfCanRedo(): boolean
```

## Mobile bridge / store (`platforms/native/`)

| Call | Today | After |
|---|---|---|
| `overlay.listInk(bookId)` | `[]` | the book's `type: 'ink'` rows → `InkDto[]` (Desktop's DTO) |
| `overlay.saveInk(input)` | `NOT_AVAILABLE_ON_PLATFORM` | Main's validation; insert or update (never converts another kind); `InkDto \| null` |
| `overlay.deleteInk({ bookId, id })` | `NOT_AVAILABLE_ON_PLATFORM` | `{ ok }` |
| `overlay.saveHighlight` shape kinds | refused | accepted with Main's shape checks |

Tested against Desktop's contract fixtures (`source/core/tests/contracts/`) and in `platforms/native/tests/`.

## Phone UI (`screens/Reader/phone/`)

| Piece | Behaviour |
|---|---|
| `useReadingSurface` (PDF branch) | passes the computer's drawing props to `PdfRenderer`; `interactionTool` from the active tool; `coarseHandles`; shapes painted via `shapes`; `surface.marks` = text marks + shapes (no Ink); `surface.drawing` = `{ selected, undo, redo, canUndo, canRedo }` |
| two-finger handler | while a Draw tool is active: F2 down → `cancelGesture()`; then `classifyTwoFingerMove` → app zoom (`applyFocalZoom`), `scrollBy`, or the page turn |
| edge guard | capture `pointerdown` on the surface: `startsInSystemEdge` → not passed to the renderer |
| selection guard | while something is selected: non-passive `touchstart` → `preventDefault()` where `isSelectionAt`; no page gesture from such a press |
| `MobileActiveToolChip` | + Undo / Redo buttons while a Draw tool is active (named, ≥ 44 × 44 pt, disabled from `pdfCanUndo` / `pdfCanRedo`) |
| `MobileDrawingSelectionSheet` (layer `drawingSelection`, not dimmed) | stroke: style · colour · thickness · opacity · Delete; shape: colour (opacity kept) · Delete; Back = deselect |
| `ToolOptions` | Freehand: style + its colour / thickness / opacity; Shapes: kind + colour / thickness / opacity; Eraser: Stroke / Partial |

## New strings (`reader.phone.*`, EN / VI)

| Key | EN | VI |
|---|---|---|
| `drawing.undo` | Undo | Hoàn tác |
| `drawing.redo` | Redo | Làm lại |
| `drawing.selectedStroke` | Selected stroke | Nét đã chọn |
| `drawing.selectedShape` | Selected shape | Hình đã chọn |
| `drawing.delete` | Delete | Xoá |
| `drawing.thickness` | Thickness | Độ dày |
| `drawing.opacity` | Opacity | Độ mờ |
| `drawing.style` | Style | Kiểu |
| `drawing.shapeKind` | Shape | Hình |
| `drawing.eraserMode` | Eraser | Tẩy |

Style, shape-kind and eraser-mode names reuse the computer's keys (`reader.chrome.ink.*`, `reader.chrome.shape.*`,
`reader.chrome.strip.strokeEraser` / `partialEraser`); the plan's tasks confirm each key exists before adding a new one.
