# Contract: Typewriter on the phone (020-4)

The computer's Typewriter (spec 005) is reused as is; this lists only what is ADDED. Shared-code additions are optional
and never used by the computer (parent FR-017).

## Core

- `app-models/phone-reader-tools.ts`: `typewriter` → `shippedOnPhone: true`, `hasOptions: true` (in `TOOLS_WITH_OPTIONS`).
- `app-models/phone-reader-chrome.ts`: `ChromeLayer` gains `'typewriterEdit'` (tap-middle closes it = commit; `tool-pick`
  / `tool-clear` leave it alone).
- `app-models/typewriter-phone.ts` (NEW, pure, tested):

```ts
/** Vertical scroll that brings the caret line above the keyboard + format row; 0 when it is already visible. */
export function scrollToRevealCaret(caret: { top: number; bottom: number }, visible: { top: number; bottom: number }, margin: number): number
/** The text-field fallback: one edit from the field's old and new value (common prefix / suffix). */
export function diffTextEdit(before: string, after: string): { start: number; end: number; insert: string } | null
/** The alignment button cycles left → center → right → justify → left. */
export function nextTypewriterAlign(align: TypewriterAlign): TypewriterAlign
```

## Shared renderer (optional, phone only)

- `PdfRenderer` prop `typewriterToolbar?: boolean` (default `true`): `false` hides `PdfTypewriterSelection`'s compact
  toolbar; `coarseHandles` (020-3) is passed to `PdfTypewriterSelection` (44 × 44 pt handle targets).
- `PdfRendererApi.isSelectionAt(x, y)` also true over `[data-tw-selected]` / `[data-tw-handle]`;
  `PdfRendererApi.cancelGesture()` also drops a typewriter creation drag.

## Mobile store / bridge (`platforms/native/`)

`MOBILE_WRITABLE_STYLE_KINDS` + `'typewriter'`; `validateHighlightInput` adds Main's rule (typewriter ⇔
`pdfAnnotation.typewriter`; `isValidTypewriterText(note)`, `isValidTypewriterBox(rects[0])`, `isTypewriterColor(colorHex)`).

## Phone UI (`screens/Reader/phone/`)

| Piece | Behaviour |
|---|---|
| `useReadingSurface` (PDF) | the computer's typewriter props / callbacks (as `ReaderScreen` ~L689 – 830 and ~L1812 – 1860) with `typewriterToolbar={false}`; `surface.typewriter = { session, commit, edit(id), formatSelected(id, change), defaults }`; `surface.drawing.selection` gains `{ kind: 'typewriter'; note }`; marks list + typewriter rows |
| `MobileTypewriterFormatRow` | fixed above the keyboard (`visualViewport`); B · I · U · S (`aria-pressed`) · Colour · Size · Align (cycles) · "Aa"; `onPointerDown` prevents focus loss |
| `MobileTypewriterStyleControls` | font family (the computer's list, styles a family lacks disabled with its reason) · size · colour + HEX · B / I / U / S · alignment; targets: session ("Aa"), a note (Properties), defaults (tool options) |
| `MobileTypewriterTextField` | the trial fallback (R2): textarea under the box, `diffTextEdit` → `editText`, its selection → session selection |
| `MobileDrawingSelectionSheet` | `typewriter` branch: Edit · Properties · Delete |
| `MobileReaderScreen` | layer `typewriterEdit` (Back = commit), caret reveal (`scrollToRevealCaret`), Undo / Redo → session history while editing, PDF history otherwise; the pair also shows while editing with no tool |

## Strings

Reused: `reader.chrome.tools.typewriter`, `reader.sidebar.notes.types.typewriter`, the computer's Typewriter control
labels (`reader.pdf.typewriter.*`, `reader.sidebar.typewriter.*` — confirmed per key in the tasks), `common.actions.*`.
New (`reader.phone.typewriter.*`, EN / VI): `edit` (Edit / Sửa), `properties` (Properties / Thuộc tính), `more`
("Aa" label: More formatting / Định dạng khác), `alignNext` (Alignment: {align} / Căn lề: {align}), `done` (Done / Xong),
`fieldLabel` (Note text / Chữ của ghi chú — fallback field).
