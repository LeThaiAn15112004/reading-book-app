# Research: 020-1 — Tools entry on the phone reader

No `NEEDS CLARIFICATION` was left in the Technical Context; the decisions below settle how the clarified spec is built.

## R1 — Where the phone's tool list comes from

- **Decision**: a phone catalogue in core, `app-models/phone-reader-tools.ts`, one entry per inventory row of the parent
  spec with a ✓ in the "020" column: `id`, `group`, `formats`, `shippedOnPhone`. Ids are the computer's `ToolId`
  spelling (`highlight`, `pen`, `wordCount`, …) so labels reuse `reader.chrome.tools.<id>` and icons can match.
- **Rationale**: the computer's `toolRegistry.ts` + `capabilities.ts` live in the app and remove most tools on the Mobile
  host (`MOBILE_EXCLUDED`); they also remove TXT markup on Mobile, which the phone reader of spec 019 does support. The
  phone needs its own "provides" list, and pure logic must be in core to be unit-tested. Keeping the computer's files
  untouched satisfies FR-017.
- **Alternatives**: reuse `toolsForGroup(getReaderCapabilities())` — rejected (wrong for TXT on the phone, couples the
  phone release of each tool to the computer's capability set, and the left-out tools would need special-casing);
  per-format `if`s in the sheet — rejected (spec 019 allows format branching only in `useReadingSurface`).

## R2 — "Shipped" vs "available right now"

- **Decision**: two separate questions. `shippedOnPhone` (static, in the catalogue) decides whether a tool is listed at
  all. `ToolAvailability` (runtime, given by the reading surface) is `ready` or `unavailable { reason, fix? }`; an
  unavailable tool is listed disabled with its reason (FR-002). Left-out tools (Hand, File Attachment, Export PDF,
  Relink) are not in the catalogue, so they can never be listed (FR-022, scenario 6).
- **Rationale**: the spec separates "phone does not provide it" (hidden) from "provides but cannot run now" (disabled
  + reason). A tool with no availability reported is `ready`.
- **Alternatives**: one tri-state flag in the catalogue — rejected, availability depends on the book (language → voice)
  and on downloads.

## R3 — Where the active tool lives

- **Decision**: in the existing chrome reducer (`phone-reader-chrome.ts`): `activeTool: PhoneToolId | null`, events
  `tool-pick`, `tool-clear`; `open-book` resets it (FR-005). New layers `tools`, `toolOptions`, `toolFix` reuse the
  ordered layer stack, so Back / tap-middle close the innermost (FR-004, SC-006).
- **Rationale**: spec 019 mandates ONE chrome store; Back, auto-hide and swipes already read it. A tool is not a layer:
  it stays active with every layer closed and with the bars hidden.
- **Alternatives**: a separate `phoneToolStore` — rejected (a second source for "what a touch does", and
  `contracts/phone-ui.md` asks for a written reason for every Mobile-only store).

## R4 — Mark text tool active (FR-003a)

- **Decision**: in `useReadingSurface`, when the active tool is a Mark text tool and a selection becomes pending, call
  the same `markPending(kind, lastColorHex)` the selection bar uses, and expose `selection = null` so the bar does not
  mount. The mark kind is the tool id (`highlight` / `underline` / `strikethrough`; `squiggly` / `replace` / `insert`
  when 020-2 ships).
- **Rationale**: same path and same result as the bar (parent FR-010); the selection is cleared by `markPending`, so the
  next selection is marked too, until ✕. Matches the computer's "armed markup tool".
- **Alternatives**: arming the renderers' own tool (`InteractionTool`) — rejected, the phone renderers always run in
  `select` (spec 019) and the pending-selection path already works for all four formats.

## R5 — Page turns while a Draw tool is active (FR-003b)

- **Decision**: `oneFingerTurnsAllowed(state)` = `swipesAllowed(state) && !isDrawTool(activeTool)`; the phone gesture
  hook skips one-finger swipe / edge tap when it is false. New pure rule `recognizeTwoFingerSwipe(start, end)`: both
  touches move the same way along the turn axis by ≥ `SWIPE_MIN_PX`, and the distance between the fingers changes by
  less than `PINCH_MAX_SPREAD_PX` (else it is a pinch → zoom, untouched). The hook reads `touches.length === 2`, which
  today it ignores.
- **Rationale**: one finger always draws (no accidental turn); pinch-zoom keeps working (edge case in the spec).
- **Alternatives**: a long-press to turn — rejected in clarification (option A chosen).

## R6 — Chip position (FR-003)

- **Decision**: `position: fixed`, centred; `top` = `--phone-reader-top-inset` + 8 px when the bars show, else the
  safe-area top + 8 px. Two hit targets: the name (opens options when the tool has some, else inert) and ✕, each
  ≥ 44 × 44. z-index above the page and the bars, below sheets (sheets are layers; the chip hides while a sheet is open
  so it never sits over one).
- **Rationale**: top centre is free when bars hide and far from the selection column on the left edge and the gesture
  bar at the bottom.

## R7 — "Fix it" (FR-002)

- **Decision**: `unavailable.fix = { labelKey, run(): Promise<boolean> }`. A tap on such a tool opens the `toolFix` layer
  (`MobileToolFixDialog`: reason + "Fix it" + Cancel). `run()` resolving `true` closes the dialog and the tool becomes
  `ready` (the surface re-reports availability; no reopening of the book). Without `fix`, the row is `aria-disabled`
  and a tap does nothing.
- **Rationale**: the fixes themselves (model download, voice install) belong to 020-6 / 020-7; 020-1 only provides the
  slot so those sub-features plug in.

## R9 — Editing a tool's settings: long-press (FR-003c, FR-003d)

- **Decision**: a long-press (the existing `withLongPress` adapter, 500 ms, < 10 px) on a tool's row in the Tools panel
  or on the active-tool chip opens its options sheet; a tap on the chip's name does the same. Mark text tools get one
  option, the colour, through the hex picker extracted from `MobileSelectionBar`; the colour is the format store's
  `lastUsedColorHex`, written through a new `surface.setMarkColor`.
- **Rationale**: long-press is the phone's equivalent of the computer's right-click on a tool (which opens that tool's
  defaults). The tap on the chip's name keeps the options reachable without a long-press (screen readers, motor
  impairments — WCAG 2.5.1 pointer gestures). One colour shared by the bar and the tool means no second "current colour".
- **Alternatives**: tap-only on the chip's name — rejected (long-press asked for); a colour row inside the chip —
  rejected, the chip must stay small at the top centre.

## R8 — Opening Tools while text is selected; options sheet

- **Decision**: the Tools button calls `clearSelection()` before `layer-open: tools` (edge case: one layer at a time).
  Options: a tool may declare `hasOptions`; a long-press on its row or the chip, or a tap on the chip's name, opens the
  `toolOptions` layer, whose content comes from a `renderToolOptions(toolId, surface)` slot (R9). In 020-1 only the Mark
  text tools have options (their colour); later sub-features add their own cases.
- **Rationale**: keeps 020-1 small but final — later sub-features add content, not structure.
