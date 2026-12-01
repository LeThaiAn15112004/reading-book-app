# Data model: 020-1 — Tools entry on the phone reader

Session-only, in memory. Nothing is stored (no SQLite, no localStorage, no IPC); every value below resets when a book is
opened (FR-005).

## PhoneToolId

The computer's tool id spelling, limited to the inventory rows with a ✓ in the parent spec's "020" column:

`search` · `speech` · `translate` · `edit` · `highlight` · `underline` · `squiggly` · `strikethrough` · `replace` ·
`insert` · `pen` · `shape` · `eraser` · `typewriter` · `snapshot` · `wordCount`

Never present: `hand`, `fileAttachment`, `select` (normal mode), `settings` (Appearance sheet) — FR-022, Assumptions.

## PhoneToolGroup

`navigate` · `mark` · `draw` · `tools` — in this order (the computer's Navigate, Annotation, Freehand, Tools).
Group labels reuse `reader.chrome.groups.{navigate,annotation,freehand,tools}`.

## PhoneToolDef (static catalogue)

| Field | Type | Rule |
|---|---|---|
| `id` | `PhoneToolId` | unique |
| `group` | `PhoneToolGroup` | as the computer's toolbar |
| `formats` | `readonly SurfaceFormat[]` (`epub` · `pdf` · `txt` · `md`) | from the inventory columns |
| `shippedOnPhone` | `boolean` | `true` today for `highlight`, `underline`, `strikethrough`; flipped by each sub-feature |
| `kind` | `'mark' \| 'draw' \| 'action'` | `mark`: selection is marked at once (FR-003a); `draw`: one finger draws, two-finger swipe turns (FR-003b); `action`: everything else |
| `hasOptions` | `boolean` | the chip's name opens an options sheet (FR-003c); `false` for every tool shipped in 020-1 |

Order inside a group = the computer's toolbar order.

## ToolAvailability (runtime, per tool, from the reading surface)

```text
ready
| unavailable { reasonKey: MessageKey, reasonParams?, fix?: { labelKey: MessageKey, run(): Promise<boolean> } }
```

Absent = `ready`. Only meaningful for a listed tool.

## ToolListing (derived — what the sheet shows)

`toolsForFormat(format, availability)` → `{ group, tools: { def, availability }[] }[]`

- a tool is listed ⇔ `shippedOnPhone && formats.includes(format)`;
- a group with no listed tool is left out;
- groups and tools keep catalogue order.

## Chrome state additions (`phone-reader-chrome.ts`)

| Field / event | Rule |
|---|---|
| `activeTool: PhoneToolId \| null` | `null` = normal reading; one at a time |
| layers `'tools' \| 'toolOptions' \| 'toolFix'` | join the existing ordered stack; Back / tap-middle close the top one |
| `tool-pick { tool }` | sets `activeTool`, closes the `tools` layer (FR-003c) |
| `tool-clear` | `activeTool = null`, closes `toolOptions` |
| `open-book` | resets `activeTool` to `null` (FR-005), as it already resets layers |

### State transitions

```text
normal ──Tools button──▶ [tools layer]
[tools layer] ──pick ready tool──▶ active(tool)            (layer closed)
[tools layer] ──tap unavailable+fix──▶ [toolFix layer] ──Fix it ok──▶ [tools layer] (tool now ready)
[tools layer] ──Back──▶ normal / previous active(tool)
active(tool) ──chip name (hasOptions)──▶ [toolOptions layer] ──Back──▶ active(tool)
active(tool) ──chip ✕──▶ normal
any ──open-book──▶ normal
```

### Derived predicates

- `swipesAllowed(state)` — unchanged: no layer open.
- `oneFingerTurnsAllowed(state)` — `swipesAllowed(state)` and the active tool is not of kind `draw`.
- `twoFingerTurnsAllowed(state)` — `swipesAllowed(state)` and the active tool is of kind `draw`.

## Gesture addition (`reader-gesture.ts`)

`recognizeTwoFingerSwipe({ start: [p1, p2], end: [p1, p2], width, view })` → `'swipe-next' | 'swipe-prev' | null`

- both fingers move the same way along the turn axis by ≥ `SWIPE_MIN_PX`, ratio as `SWIPE_RATIO`;
- the distance between the fingers changes by < `PINCH_MAX_SPREAD_PX` (else pinch → `null`);
- Page view only.
