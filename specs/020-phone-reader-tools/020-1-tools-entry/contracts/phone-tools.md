# Contract: phone tools (core)

Module: `source/core/src/app-models/phone-reader-tools.ts`, exported from `@core`. Pure, no DOM / React. Types are in
[data-model.md](../data-model.md).

```ts
export const PHONE_TOOL_GROUPS: readonly PhoneToolGroup[]          // navigate, mark, draw, tools
export const PHONE_TOOLS: readonly PhoneToolDef[]                  // catalogue order
export function toolsForFormat(
  format: SurfaceFormat,
  availability?: Partial<Record<PhoneToolId, ToolAvailability>>,
): ToolListingGroup[]
export function phoneTool(id: PhoneToolId): PhoneToolDef
export function isMarkTool(id: PhoneToolId | null): boolean       // kind === 'mark'
export function isDrawTool(id: PhoneToolId | null): boolean       // kind === 'draw'
```

Guarantees (unit-tested in `source/core/tests/app-models/phone-reader-tools.test.ts`):

1. No entry for `hand`, `fileAttachment`, `select`, `settings` (FR-022).
2. EPUB / TXT / MD never list `pen`, `shape`, `eraser`, `typewriter` (scenario 2).
3. A tool is listed only when `shippedOnPhone` and its format matches; an empty group is absent (FR-002, edge case).
4. With today's flags every format lists exactly `mark: [highlight, underline, strikethrough]`, each with
   `hasOptions: true`.
5. An `unavailable` tool is listed with its availability, never dropped.
6. Order = catalogue order (= the computer's toolbar order).

Chrome additions in `phone-reader-chrome.ts` (tested in `phone-reader-chrome.test.ts`):

```ts
type ChromeLayer = … | 'tools' | 'toolOptions' | 'toolFix'
interface ChromeState { …; activeTool: PhoneToolId | null }
type ChromeEvent = … | { type: 'tool-pick'; tool: PhoneToolId; withOptions?: boolean } | { type: 'tool-clear' }
export function oneFingerTurnsAllowed(state: ChromeState): boolean
export function twoFingerTurnsAllowed(state: ChromeState): boolean
```

1. `tool-pick` sets the tool and removes the `tools` layer (and anything above it); with `withOptions: true` it also
   opens `toolOptions` (long-press on the row of a tool that has options).
2. `tool-clear` sets `null` and removes `toolOptions`.
3. `open-book` → `activeTool === null` (FR-005).
4. `tap-middle` / Back with layers open closes the top layer and keeps `activeTool` (SC-006).
5. `idle-elapsed` may hide the bars while a tool is active; `activeTool` is untouched (chip stays, FR-003).

Gesture addition in `reader-gesture.ts` (tested in `reader-gesture.test.ts`): `recognizeTwoFingerSwipe` — parallel move
≥ `SWIPE_MIN_PX` → turn; spread change ≥ `PINCH_MAX_SPREAD_PX` → `null` (pinch); Scroll view → `null`.
