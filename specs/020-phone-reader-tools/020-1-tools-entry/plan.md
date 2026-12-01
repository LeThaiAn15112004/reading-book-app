# Implementation Plan: 020-1 — Tools entry on the phone reader

**Branch**: `020-1-tools-entry` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-01 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-1-tools-entry/spec.md`

## Summary

Give the phone reader one "Tools" button in its bottom bar that opens a bottom sheet listing the tools the open book's
format supports AND the phone has shipped, grouped like the computer's toolbar (Navigate · Mark text · Draw · Tools).
Picking a tool closes the sheet and makes it the **active tool**, shown in a chip at the top centre (icon · name · ✕) that
stays visible when the bars hide. ✕ goes back to normal reading; a long-press on the tool (its row or the chip), or a tap on
the chip's name, opens its options sheet — for the Mark text tools, their colour (the selection bar's hex picker, one
shared colour per format).

The rules live in core as pure, unit-tested modules:

- `app-models/phone-reader-tools.ts` (new) — the phone tool catalogue (id, group, formats, shipped?), "which tools for
  this format", availability (ready / unavailable with a reason and an optional fix).
- `app-models/phone-reader-chrome.ts` (extended) — `activeTool` in the chrome state, the new layers `tools`,
  `toolOptions`, `toolFix`, reset on `open-book`, and whether one-finger page turns are allowed.
- `app-models/reader-gesture.ts` (extended) — a two-finger swipe recogniser (page turn while a Draw tool is active;
  pinch stays zoom).

The phone UI composes them: `MobileToolsSheet`, `MobileActiveToolChip`, `MobileToolFixDialog`, a Tools button in
`MobileReaderBottomBar`, and in `useReadingSurface` a finished selection is marked at once while a Mark text tool is
active (FR-003a) instead of showing the selection bar.

**What 020-1 ships with in practice:** of the inventory's "020" column, only Highlight / Underline / Strikethrough are on
the phone today, so the panel first shows one group (Mark text) in every format. Every other tool appears by flipping
its `shipped` flag in the catalogue when its sub-feature (020-2 … 020-9) lands — no change to the panel itself.
The two-finger page turn (FR-003b) and "Fix it" (FR-002) are built and unit-tested here, and first exercised on a device
by 020-3 (Draw) and 020-6 / 020-7 (voices / models).

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19 in the shared UI

**Primary Dependencies**: zustand (chrome store), the existing phone reader of spec 019 (`screens/Reader/phone/**`),
`@core` app-models; no new package

**Storage**: none — the active tool is session-only (FR-005); no SQLite, no localStorage, no IPC, no migration

**Testing**: vitest in `source/core/tests/app-models/*` (pure rules); `npm run mobile:typecheck:web`, `npm run lint`,
`npm run sdk:test`; manual device pass from [quickstart.md](quickstart.md)

**Target Platform**: Mobile host (Android WebView now, iOS later). Desktop unchanged (parent FR-017)

**Project Type**: shared React UI + platform-agnostic core (single project, spec 009)

**Performance Goals**: the Tools sheet opens in one frame after the tap (no data loading — the catalogue is static);
gesture recognition stays in the existing pointer/touch handlers (no extra listeners per frame)

**Constraints**: every control ≥ 44 × 44 pt with an accessible name and active state (parent FR-016); EN + VI text
(parent FR-015, `readmate/no-ui-literals`); Back closes the innermost layer first (`useBackClose`, FR-004); no
`.native` / `.electron` import outside `platforms/` (R12); core stays free of DOM / React (R1–R3)

**Scale/Scope**: 4 formats, ≤ 20 catalogue entries, 5 new UI files (Tools sheet, chip, fix dialog, hex picker, tool
options), 3 core modules touched

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template — it states no principles, so there is no formal gate.
The project's working rules from `CLAUDE.md` are used as the gate instead:

| Rule | Status |
|---|---|
| Core is pure (R1–R3): new rules in `source/core/src/app-models`, no DOM / React / Node | ✅ pass |
| Platform adapters (R7, R9, R12): phone UI uses `isMobileHost()` / existing adapters only, no new `window.api` use | ✅ pass |
| Desktop unchanged (parent FR-017): `toolRegistry.ts`, `capabilities.ts`, desktop toolbar untouched | ✅ pass |
| Phone reader structure (spec 019): ONE reading surface, ONE chrome store — the active tool goes into the existing chrome reducer, no new store | ✅ pass |
| i18n (spec 012): every new string in `catalogue/{en,vi}/reader-phone.ts`; tool names reuse `reader.chrome.tools.*` | ✅ pass |
| Prefer zustand for state hooks (user memory) | ✅ pass (chrome store extended) |
| Unit tests live in `source/core/tests` | ✅ pass |

**Post-design re-check (after Phase 1):** unchanged — the design adds no store, no IPC channel, no migration and no
dependency. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-1-tools-entry/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── phone-tools.md   # the core catalogue / availability / chrome contract
│   └── tools-ui.md      # sheet, chip, fix dialog, bottom bar, gestures
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks (not created here)
```

### Source Code (repository root)

```text
source/core/src/app-models/
├── phone-reader-tools.ts        # NEW: catalogue, toolsForFormat, availability, isDrawTool / isMarkTool
├── phone-reader-chrome.ts       # + activeTool, layers 'tools' | 'toolOptions' | 'toolFix', tool events, oneFingerTurnsAllowed
└── reader-gesture.ts            # + recognizeTwoFingerSwipe (swipe vs pinch)
source/core/src/i18n/catalogue/{en,vi}/reader-phone.ts   # + tools.* strings
source/core/tests/app-models/
├── phone-reader-tools.test.ts   # NEW
├── phone-reader-chrome.test.ts  # + active tool cases
└── reader-gesture.test.ts       # + two-finger cases

source/app/screens/Reader/phone/
├── MobileReaderScreen.tsx       # mounts sheet / chip / fix dialog / options slot
├── components/
│   ├── MobileReaderBars.tsx     # + Tools button (4th icon)
│   ├── MobileToolsSheet.tsx     # NEW
│   ├── MobileActiveToolChip.tsx # NEW
│   ├── MobileToolFixDialog.tsx  # NEW
│   ├── MobileHexColorPicker.tsx # NEW (moved out of MobileSelectionBar, shared with the tool options)
│   ├── toolOptions.tsx          # NEW: renderToolOptions (Mark text → colour)
│   ├── MobileSelectionBar.tsx   # uses the shared picker and surface.setMarkColor
│   └── MobileReaderIcons.tsx    # + 'tools' and per-tool icons
└── logic/
    ├── phoneReaderChromeStore.ts  # + selectors useActiveTool, pickTool, clearTool
    ├── usePhonePageGestures.ts    # + two-finger path, one-finger turns off while drawing
    ├── readingSurface.ts          # + SurfaceTools (availability per tool, options?)
    └── useReadingSurface.tsx      # + markup tool active → mark at once (FR-003a)

docs/implementation_plan/phone_reader.md   # + "Tools entry (020-1)" section
```

**Structure Decision**: single project (spec 009). Pure rules in `source/core/src/app-models`, phone UI in
`source/app/screens/Reader/phone/**` next to the spec 019 reader it extends. Nothing under `platforms/` changes.

## Phases

- **Phase 0 — research**: [research.md](research.md) (R1 – R9, no open question left).
- **Phase 1 — design**: [data-model.md](data-model.md), [contracts/phone-tools.md](contracts/phone-tools.md),
  [contracts/tools-ui.md](contracts/tools-ui.md), [quickstart.md](quickstart.md).
- **Phase 2 — tasks**: `/speckit-tasks`.

Suggested build order (for tasks): core catalogue + tests → chrome reducer + tests → gesture rule + tests → i18n →
Tools button + sheet → chip → FR-003a auto-mark → fix dialog → gestures wiring → docs → device pass.

## Complexity Tracking

No violations — nothing to justify.
