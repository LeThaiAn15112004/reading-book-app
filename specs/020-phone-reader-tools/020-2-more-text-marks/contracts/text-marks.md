# Contract: more text marks on the phone (020-2)

## Core — `source/core/src/app-models/phone-text-marks.ts` (exported from `@core`)

```ts
export const LINE_MARK_KINDS: readonly ['highlight', 'underline', 'squiggly', 'strikethrough']
export const TEXT_MARK_KINDS: readonly ['replace', 'insert']
export type LineMarkKind = (typeof LINE_MARK_KINDS)[number]
export type TextMarkKind = (typeof TEXT_MARK_KINDS)[number]
export function isLineMarkKind(kind: string): kind is LineMarkKind
export function isTextMarkKind(kind: string): kind is TextMarkKind
export function normalizeMarkText(text: string): string | null       // trim ends; '' → null
export function insertShapeFor(format: PhoneSurfaceFormat): 'caret' | 'range'   // pdf, md → caret
export const INSERT_MARK_COLOR = '#ec407a'
```

Tested: kinds lists and guards; `normalizeMarkText('  a b  ') === 'a b'`, `('   ') === null`, `('\n') === null`;
`insertShapeFor` per format; `INSERT_MARK_COLOR` equals the app's `INSERT_CARET_COLOR` / `MD_INSERT_CARET_COLOR`
(asserted by value).

Also: `PHONE_TOOLS` ships `squiggly`, `replace`, `insert`; `ChromeLayer` gains `'markText'` (Back / tap-middle close it;
`tool-pick` / `tool-clear` leave it alone).

## Shared stores — optional `note` on create (computer unchanged)

| Store | Signature | With `note` |
|---|---|---|
| `highlightsStore` (EPUB) | `createHighlight(colorHex, styleKind, note?)` | row saved with `note`; no `activeHighlight` (no popup) |
| `pdfHighlightsStore` | `createFromSelection(selection, styleKind, anchor?, note?)` | same |
| `mdHighlightsStore` | `createFromSelection(selection, styleKind, anchor?, note?)` | same |
| `txtDocumentStore` | `createFromSelection(selection, styleKind, anchor?, note?)` | same (still one `txt.commit`) |

PDF / Markdown carets use the existing `beginInsert(point)` + `commitInsert(text)`; the phone builds the point from the
selection's end (PDF: last rect's right edge, its bottom and height, the page box aspect; Markdown: `selection.end`
with `before` / `after`).

## Reading surface (`screens/Reader/phone/logic/readingSurface.ts`)

```ts
type MarkKind = LineMarkKind                      // 'highlight' | 'underline' | 'squiggly' | 'strikethrough'
interface SurfaceSelection {
  …                                               // unchanged: text, mark(kind, colorHex), note(colorHex), close()
  /** Snapshot the selection for Replace / Insert; null when it cannot be marked. */
  beginText: (kind: TextMarkKind) => PendingTextMark | null
}
interface PendingTextMark {
  kind: TextMarkKind
  /** Make the mark with its text (already normalized); resolves false when the store refused it. */
  commit: (text: string) => boolean
  /** Put the snapshot back as the pending selection (Cancel from the selection bar: the bar comes back). */
  restore: () => void
}
```

Tool flow (FR-011c): while Replace / Insert is the active tool, each new finished selection is passed to the screen
through `SurfacePageEvents.onTextMarkRequest(pending)` (the 020-1 once-per-selection guard decides when); the screen
opens the same input bar. The surface itself keeps no React state for it.

## UI

### `MobileSelectionBar` (column, top to bottom)

colour · highlight · **line style** · **replace** · **insert** · note · copy · close (8 buttons, each ≥ 44 × 44 pt).

- line style: `aria-haspopup="menu"`, `aria-expanded`; opens a popover beside the column with Underline, Squiggly,
  Strikethrough (`role="menu"` / `menuitem`); a pick marks with the current colour and closes; only one popover (colour or
  line style) open at a time; `useBackClose` closes it first.
- replace / insert: `surface.selection.beginText(kind)` → open layer `markText` with the pending mark.

### `MobileMarkTextBar` (layer `markText`)

- Fixed at the bottom, kept above the keyboard (`visualViewport`, research R5); z above the selection bar.
- Label `reader.annotations.edit.replaceWith` / `reader.annotations.edit.textToInsert`; input 16 px, auto-focus,
  `enterKeyHint="done"`; Done (`reader.phone.markText.done`, disabled while `normalizeMarkText(value) === null`) and Cancel
  (`reader.phone.markText.cancel`); Enter = Done; `useBackClose` = Cancel.
- Done: `pending.commit(normalized)`; then close the layer and clear the selection.

### `MobileMarkSheet`

- Style radio group: the four line kinds (only when the mark is a line kind).
- Replace / Insert: no style group; note textarea labelled with the computer's placeholder; an emptied field is not
  saved (the previous text stays).

## New strings (`reader.phone.*`, EN / VI)

| Key | EN | VI |
|---|---|---|
| `selection.lineStyle` | Line style | Kiểu gạch |
| `selection.squiggly` | Squiggly underline | Gạch lượn sóng |
| `selection.replace` | Replace text | Thay chữ |
| `selection.insert` | Insert text | Chèn chữ |
| `markText.done` | Done | Xong |
| `markText.cancel` | Cancel | Hủy |

The mark panel labels Squiggly with the existing `reader.sidebar.notes.types.squiggly` (no `mark.squiggly`).
