# Contract: Tools UI on the phone reader

All in `source/app/screens/Reader/phone/**`, Mobile host only (the phone reader is never mounted on Desktop).
Every control ≥ 44 × 44 pt, `focus-ring`, an accessible name; text from `useT()` (EN + VI).

## Bottom bar — Tools button

- 4th icon button of `MobileReaderBottomBar` (after Contents, Notes, Appearance), icon `tools`,
  label `reader.phone.tools.open`, `aria-haspopup="dialog"`, `aria-expanded` = tools layer open.
- Tap: `surface.clearSelection()` → `openLayer('tools')`.

## `MobileToolsSheet` (layer `tools`)

- Built on `MobileSheet` (title `reader.phone.tools.title`, Back / scrim close via `useBackClose`).
- One section per group from `toolsForFormat(surface.format, surface.tools.availability)`; heading = the computer's
  group label (`reader.chrome.groups.*`).
- Row = icon + name (`reader.chrome.tools.<id>`) + reason line when unavailable. `role="radio"` inside a
  `role="radiogroup"`, `aria-checked` = active tool.
  - ready → `dispatch({ type: 'tool-pick', tool })` (sheet closes at once, FR-003c).
  - long-press (`withLongPress` from `platforms/longPress`) on a ready row → `tool-pick` with
    `withOptions: hasOptions` (its options sheet opens over the page; without options it is a plain pick).
  - unavailable with fix → `openLayer('toolFix')` for that tool.
  - unavailable without fix → `aria-disabled="true"`, tap ignored.

## `MobileActiveToolChip`

- Rendered while `activeTool !== null` and no sheet / dialog layer is open.
- Fixed, top centre; `top` = `calc(var(--phone-reader-top-inset) + 8px)` when bars show, else
  `calc(var(--app-safe-top, env(safe-area-inset-top)) + 8px)`. Never over the left selection column or the bottom
  gesture area.
- Content: tool icon + name + ✕.
  - name: a button opening `toolOptions` only when `hasOptions`; else plain text.
  - long-press anywhere on the chip (`withLongPress`) → opens `toolOptions` when `hasOptions`; else nothing.
  - ✕: `reader.phone.tools.off` (`{tool}` param) → `dispatch({ type: 'tool-clear' })`.
- `role="status"` wrapper announces "{tool} on" when a tool is picked (polite, no focus move).

## `MobileToolFixDialog` (layer `toolFix`)

- Small centred dialog like the mark-delete confirmation: reason text, "Fix it" (the fix's label) and Cancel.
- "Fix it" shows a busy state while `run()` is pending; `true` → close, tool listed as ready; `false` → stay open with
  `reader.phone.tools.fixFailed`.
- Back = Cancel.

## Options slot (layer `toolOptions`)

- `MobileSheet` titled with the tool name, body = `renderToolOptions(toolId, surface)`. Back closes it; the tool stays
  active.
- Mark text tools (FR-003d): the body is `MobileHexColorPicker` (the picker + hex input now inside `MobileSelectionBar`,
  moved to its own component and used by both) bound to `surface.lastColorHex` / `surface.setMarkColor`. Other tools:
  `null` until their sub-feature adds a case.

## Reading surface behaviour

- Mark tool active (FR-003a): a finished selection is marked at once with `surface.lastColorHex` and the tool's style;
  `MobileSelectionBar` is not mounted.
- Draw tool active (FR-003b): `usePhonePageGestures` ignores one-finger swipe / edge tap; a two-finger parallel swipe
  turns the page (`recognizeTwoFingerSwipe`); pinch zooms as before.

## New strings (`reader.phone.tools.*`, EN / VI)

| Key | EN | VI |
|---|---|---|
| `open` | Tools | Công cụ |
| `title` | Tools | Công cụ |
| `on` | {tool} on | Đang dùng {tool} |
| `off` | Turn off {tool} | Tắt {tool} |
| `options` | {tool} options | Tùy chọn {tool} |
| `fixFailed` | Could not fix it. Try again. | Chưa khắc phục được. Hãy thử lại. |
| `cancel` | Cancel | Hủy |
| `colour` | Color | Màu |
