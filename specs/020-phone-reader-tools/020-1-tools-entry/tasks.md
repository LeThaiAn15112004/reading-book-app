---

description: "Task list for 020-1 — Tools entry on the phone reader"
---

# Tasks: 020-1 — Tools entry on the phone reader

**Input**: Design documents from `specs/020-phone-reader-tools/020-1-tools-entry/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/phone-tools.md](contracts/phone-tools.md), [contracts/tools-ui.md](contracts/tools-ui.md),
[quickstart.md](quickstart.md)

**Tests**: the plan puts the rules in core and lists their vitest files, so core tests are included (written before the
code they cover). The phone UI has no test runner; it is checked by typecheck / lint and the device pass of quickstart.md.

**Organization**: the spec has one user story (US1 — open the tools from the reader). Its pure rules are the
foundational phase; the story phase is split into increments that each run on a device.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1

## Path conventions

- Core: `source/core/src/…`, tests `source/core/tests/…` (import from `../../src/...`)
- Phone reader: `source/app/screens/Reader/phone/…`
- Every command runs from the repository root.

---

## Phase 1: Setup

**Purpose**: confirm the starting point is green so every later failure belongs to this work.

- [ ] T001 Run `npm run sdk:test`, `npm run mobile:typecheck:web` and `npm run lint` from the repository root and note any failure that already exists before the change (do not fix unrelated ones; record them in the PR description).

---

## Phase 2: Foundational (core rules — block every UI task)

**Purpose**: the pure catalogue, chrome and gesture rules of [contracts/phone-tools.md](contracts/phone-tools.md).

**⚠️ CRITICAL**: no phone UI task starts before T002–T011 pass.

### Tests first (must fail before T005 / T007 / T009)

- [ ] T002 [P] Write `source/core/tests/app-models/phone-reader-tools.test.ts` covering every guarantee of contracts/phone-tools.md "Guarantees" 1–6: no entry for `hand`, `fileAttachment`, `select`, `settings`; EPUB / TXT / MD never list `pen`, `shape`, `eraser`, `typewriter`; a tool is listed only when `shippedOnPhone && formats.includes(format)`; an empty group is absent; with today's flags each of `epub`, `pdf`, `txt`, `md` returns exactly `[{ group: 'mark', tools: [highlight, underline, strikethrough] }]`; an `unavailable` availability keeps the tool listed with that availability; order = catalogue order; `isMarkTool('highlight') === true`, `isDrawTool('pen') === true`, both `false` for `null`. Use a helper that flips `shippedOnPhone` on a copy of the catalogue (export the pure core of the function as `toolsForFormatIn(catalogue, format, availability)`) so draw / navigate cases are testable before those tools ship.
- [ ] T003 [P] Extend `source/core/tests/app-models/phone-reader-chrome.test.ts` with: `initialChromeState().activeTool === null`; `tool-pick` sets `activeTool` and removes the `tools` layer and everything above it; `tool-clear` sets `null` and removes `toolOptions`; `open-book` resets `activeTool` to `null` (FR-005); `tap-middle` with `['tools']` open closes it and keeps `activeTool`; `idle-elapsed` hides bars while a tool is active and keeps `activeTool`; `oneFingerTurnsAllowed` is `false` with `activeTool: 'pen'` and `true` with `'highlight'` or `null` (no layers); `twoFingerTurnsAllowed` is `true` only for a draw tool with no layer open.
- [ ] T004 [P] Extend `source/core/tests/app-models/reader-gesture.test.ts` with `recognizeTwoFingerSwipe` cases: both fingers move left by ≥ `SWIPE_MIN_PX` with spread change < `PINCH_MAX_SPREAD_PX` → `'swipe-next'`; both move right → `'swipe-prev'`; fingers move apart (spread change ≥ `PINCH_MAX_SPREAD_PX`) → `null`; movement < `SWIPE_MIN_PX` → `null`; mostly vertical movement (fails `SWIPE_RATIO`) → `null`; `view: 'scroll'` → `null`.

### Implementation

- [ ] T005 Create `source/core/src/app-models/phone-reader-tools.ts` per data-model.md: types `PhoneToolId` (`search` · `speech` · `translate` · `edit` · `highlight` · `underline` · `squiggly` · `strikethrough` · `replace` · `insert` · `pen` · `shape` · `eraser` · `typewriter` · `snapshot` · `wordCount`), `PhoneToolGroup` (`navigate` · `mark` · `draw` · `tools`), `PhoneToolKind` (`'mark' | 'draw' | 'action'`), `PhoneToolDef { id, group, formats, shippedOnPhone, kind, hasOptions }`, `ToolAvailability` (`{ status: 'ready' } | { status: 'unavailable'; reasonKey: MessageKey; reasonParams?; fix?: { labelKey: MessageKey; run: () => Promise<boolean> } }`), `ToolListingGroup`; constants `PHONE_TOOL_GROUPS`, `PHONE_TOOLS` (formats from the parent spec's inventory table; `shippedOnPhone: true` ONLY for `highlight`, `underline`, `strikethrough`; `hasOptions: false` for all; `kind: 'mark'` for the six Mark text tools, `'draw'` for `pen` / `shape` / `eraser` / `typewriter`, `'action'` for the rest); functions `toolsForFormatIn`, `toolsForFormat`, `phoneTool`, `isMarkTool`, `isDrawTool`. Define `SurfaceFormat` locally as `'epub' | 'pdf' | 'txt' | 'md'` (no app import, R3). No DOM / React.
- [ ] T006 Export the module from the core barrel (`source/core/src/app-models/index.ts` or `source/core/src/index.ts`, wherever `phone-reader-chrome` is exported) so `@core` exposes it.
- [ ] T007 Extend `source/core/src/app-models/phone-reader-chrome.ts`: add `'tools' | 'toolOptions' | 'toolFix'` to `ChromeLayer`; `activeTool: PhoneToolId | null` to `ChromeState` (`null` in `initialChromeState`, reset by `open-book`); events `{ type: 'tool-pick'; tool: PhoneToolId }` (set tool, drop the `tools` layer and above) and `{ type: 'tool-clear' }` (set `null`, drop `toolOptions` and above); exported predicates `oneFingerTurnsAllowed(state)` = `swipesAllowed(state) && !isDrawTool(state.activeTool)` and `twoFingerTurnsAllowed(state)` = `swipesAllowed(state) && isDrawTool(state.activeTool)`. Leave every existing rule unchanged.
- [ ] T008 Add the missing `ChromeEvent` cases to any exhaustive `switch` over `ChromeEvent` / `ChromeLayer` in the app (search `source/app` for `ChromeLayer` and `reduceChrome`) so `npm run mobile:typecheck:web` stays green.
- [ ] T009 Add to `source/core/src/app-models/reader-gesture.ts`: `export const PINCH_MAX_SPREAD_PX = 40` and `recognizeTwoFingerSwipe({ start: [GesturePoint, GesturePoint], end: [GesturePoint, GesturePoint], width: number, view: GestureView }): SwipeKind | null` — Page view only; mean horizontal move ≥ `SWIPE_MIN_PX`, both fingers' `dx` the same sign, `|dx| ≥ SWIPE_RATIO × |dy|`, `|endSpread − startSpread| < PINCH_MAX_SPREAD_PX`; left = `'swipe-next'`, right = `'swipe-prev'`.
- [ ] T010 [P] Add the strings of contracts/tools-ui.md "New strings" under `tools: { open, title, on, off, options, fixFailed, cancel }` in `source/core/src/i18n/catalogue/en/reader-phone.ts` and the same keys with the Vietnamese texts in `source/core/src/i18n/catalogue/vi/reader-phone.ts` (wording per `specs/012-app-ui-i18n/contracts/glossary.md`, no "bạn").
- [ ] T011 Run `npm run sdk:test` (T002–T004 now pass, i18n completeness and glossary tests pass) and `npm run check:boundaries`.

**Checkpoint**: the rules are done and tested; the UI can be built on them.

---

## Phase 3: User Story 1 — Open the tools from the reader (Priority: P1) 🎯 MVP

**Goal**: a "Tools" button in the phone reader's bottom bar opens a sheet of the tools for the book's format; picking one
closes the sheet and shows a top-centre chip; a Mark text tool marks each finished selection at once; ✕ returns to
normal reading; Back closes the innermost layer; reopening the book starts in normal reading.

**Independent Test**: [quickstart.md](quickstart.md) device steps 1–10 on an EPUB, a PDF, a TXT and a Markdown book.

### Increment A — store, icons, Tools button and sheet

- [ ] T012 [US1] In `source/app/screens/Reader/phone/logic/phoneReaderChromeStore.ts` add actions `pickTool(tool: PhoneToolId)` (dispatch `tool-pick`) and `clearTool()` (dispatch `tool-clear`), selectors `useActiveTool = () => usePhoneReaderChromeStore((s) => s.activeTool)`, and `oneFingerTurnsAllowed` / `twoFingerTurnsAllowed` on the exported `phoneChrome` helper next to `swipesAllowed`.
- [ ] T013 [P] [US1] In `source/app/screens/Reader/phone/components/MobileReaderIcons.tsx` add icon names `tools` (wrench or toolbox), `highlight` (marker), and placeholders for later tools only if needed by the sheet (`underline`, `strike` already exist — map `strikethrough` → `strike`); same 24 × 24, stroke 1.8, round caps style as the file's other icons.
- [ ] T014 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts` add `export interface SurfaceTools { availability: Partial<Record<PhoneToolId, ToolAvailability>> }` and a field `tools: SurfaceTools` on `ReadingSurface`; in `source/app/screens/Reader/phone/logic/useReadingSurface.tsx` return `tools: { availability: {} }` (every shipped tool is `ready` in 020-1).
- [ ] T015 [US1] Create `source/app/screens/Reader/phone/components/MobileToolsSheet.tsx` per contracts/tools-ui.md: built on `MobileSheet` (title `reader.phone.tools.title`), one section per `toolsForFormat(surface.format, surface.tools.availability)` group with heading `reader.chrome.groups.{navigate|annotation|freehand|tools}` (map `mark` → `annotation`, `draw` → `freehand`), rows inside `role="radiogroup"` as `role="radio"` buttons ≥ 44 × 44 pt with icon + `reader.chrome.tools.<id>` + reason line (`t(reasonKey, reasonParams)`) when unavailable, `aria-checked` = `activeTool === id`; ready → `pickTool(id)`; unavailable with `fix` → open the `toolFix` layer for that tool (keep the tool id in component state passed up via `onFix(id)`); unavailable without `fix` → `aria-disabled="true"`, click ignored. No literal UI text (`readmate/no-ui-literals`).
- [ ] T016 [US1] In `source/app/screens/Reader/phone/components/MobileReaderBars.tsx` add a 4th icon button to `MobileReaderBottomBar` after Appearance: icon `tools`, `aria-label={t('reader.phone.tools.open')}`, `aria-haspopup="dialog"`, `aria-expanded` = the `tools` layer is open; widen the `onOpen` prop type to include `'tools'`.
- [ ] T017 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: the Tools button handler calls `surface.clearSelection()` then `openLayer('tools')` (edge case: selection dropped first); render `{has('tools') ? <MobileToolsSheet … onClose={() => closeLayer('tools')} /> : null}` next to the other sheets.

### Increment B — active-tool chip

- [ ] T018 [US1] Create `source/app/screens/Reader/phone/components/MobileActiveToolChip.tsx` per contracts/tools-ui.md: rendered only while `activeTool !== null` and no layer is open (hidden while any of `tools`, `toolOptions`, `toolFix`, `toc`, `marks`, `appearance`, `mark`, `confirm` is open); `position: fixed`, horizontally centred, `top` = `calc(var(--phone-reader-top-inset) + 8px)` when the bars show else `calc(var(--app-safe-top, env(safe-area-inset-top)) + 8px)`; z-index above the page and the bars, below sheets; content = tool icon + `reader.chrome.tools.<id>` (a button opening `toolOptions` only when `phoneTool(id).hasOptions`, otherwise plain text) + ✕ button (`aria-label={t('reader.phone.tools.off', { tool })}`, ≥ 44 × 44 pt) calling `clearTool()`; a polite `role="status"` region announcing `reader.phone.tools.on` when the tool changes (no focus move). Tokens only (`bg-lib-surface-strong`, `border-lib-border`, `text-lib-text-strong`), no raw hex.
- [ ] T019 [US1] Mount `<MobileActiveToolChip />` in `source/app/screens/Reader/phone/MobileReaderScreen.tsx` after the bars, passing `barsVisible`.

### Increment C — Mark text tool marks at once (FR-003a)

- [ ] T020 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx`: read `activeTool` from the chrome store; when `isMarkTool(activeTool)` and `pendingText` becomes non-empty, call `markPending(activeTool as MarkKind, lastColorHex)` ONCE per pending selection (guard with a ref keyed on the pending text + format so a re-render does not mark twice) and return `selection: null` while a mark tool is active, so `MobileSelectionBar` and the `selection` layer never appear. Only `highlight` / `underline` / `strikethrough` are `MarkKind` today; leave `squiggly` / `replace` / `insert` to 020-2 (they are not shipped). Works for all four formats through the existing `markPending` branches (EPUB, PDF, MD, TXT).

### Increment D — "Fix it" dialog and options slot

- [ ] T021 [US1] Create `source/app/screens/Reader/phone/components/MobileToolFixDialog.tsx` per contracts/tools-ui.md: centred dialog (`role="alertdialog"`, `aria-modal`) like `ConfirmDelete` in `MobileMarkSheet.tsx`; shows `t(reasonKey, reasonParams)`, a "Fix it" button labelled `t(fix.labelKey)` with a busy state while `fix.run()` is pending, and Cancel (`reader.phone.tools.cancel`); `run()` → `true` closes the dialog; `false` shows `reader.phone.tools.fixFailed` and stays open; `useBackClose(true, onCancel)`; buttons ≥ 48 px high.
- [ ] T022 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: keep the tool id being fixed in local state; `onFix(id)` from the sheet sets it and `openLayer('toolFix')`; render `MobileToolFixDialog` while `has('toolFix')`; on close `closeLayer('toolFix')` (the Tools sheet below stays open and re-reads availability). Add an options slot: while `has('toolOptions')` render `MobileSheet` titled `t('reader.phone.tools.options', { tool })` whose body is `renderToolOptions(activeTool)` — a function in `source/app/screens/Reader/phone/components/toolOptions.tsx` that returns `null` for every tool in 020-1 (later sub-features add cases); `useBackClose` closes it and keeps the tool active.

### Increment E — gestures while a Draw tool is active (FR-003b)

- [ ] T023 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx` change the gestures' `allowed` option from `phoneChrome.swipesAllowed()` to `phoneChrome.oneFingerTurnsAllowed()` (still `&& !opening.visible`), and pass a new option `twoFingerAllowed: () => phoneChrome.twoFingerTurnsAllowed() && !opening.visible`.
- [ ] T024 [US1] In `source/app/screens/Reader/phone/logic/usePhonePageGestures.ts`: add `twoFingerAllowed?: () => boolean` to `PhonePageGesturesOptions`; in `bindRoot`'s `touchstart`, when `event.touches.length === 2` and `twoFingerAllowed?.()` and the view is `page`, record both start points (instead of only dropping tracking); on `touchend` with both fingers tracked, call `recognizeTwoFingerSwipe` and, on a result, run the same page-turn path a one-finger swipe uses (`onTurn` / slide animation); otherwise keep today's behaviour (pinch = browser zoom, untouched). One-finger handling is unchanged apart from `allowed()` now being false while a Draw tool is active.

### Story checks

- [ ] T025 [US1] Run `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint` and `npm run sdk:test`; fix every error in the touched files.
- [ ] T026 [US1] Device pass: `npm run android`, then quickstart.md steps 1–10 on an EPUB, a PDF, a TXT and a Markdown book; note the result of each step in the PR / commit message.

**Checkpoint**: US1 complete — the Tools entry works with today's tools and is ready for 020-2 … 020-9 to add theirs.

---

## Phase 4: Polish & cross-cutting

- [ ] T027 [P] Add a section "Tools entry (020-1)" to `docs/implementation_plan/phone_reader.md`: catalogue in core `app-models/phone-reader-tools.ts` (how a sub-feature ships a tool = flip `shippedOnPhone`, report availability in `useReadingSurface`, add `renderToolOptions` case), active tool in the chrome reducer, chip, two-finger rule.
- [ ] T028 [P] Add one line to the "Phone reader (spec 019 …)" paragraph of `CLAUDE.md` pointing to the Tools entry (020-1) and `phone-reader-tools.ts`.
- [ ] T029 [P] In `specs/008-shared-core-architecture/contracts/phone-ui.md`, note that the active tool lives in the existing `phoneReaderChromeStore` (no new Mobile-only store).
- [ ] T030 Run `npm run check` (the full gate) and confirm Desktop is unchanged: `git diff --stat` shows no file under `source/app/screens/Reader/components/` or `source/app/components/reader/capabilities.ts` (parent FR-017).
- [ ] T031 Set **Status** in `specs/020-phone-reader-tools/020-1-tools-entry/spec.md` to "Implemented" and commit + push to the working branch.

---

## Dependencies & execution order

- **Phase 1 → Phase 2 → Phase 3 → Phase 4.**
- Phase 2: T002–T004 (tests, parallel) → T005 → T006 → T007 → T008; T009 after T004; T010 independent; T011 last.
- Phase 3: T012 → (T013, T014 in parallel) → T015 → T016 → T017 → Increment B (T018 → T019) → C (T020) →
  D (T021 → T022) → E (T023 → T024) → T025 → T026. Increments B–E each depend only on A, so after A they may be done in
  any order by one person; they touch `MobileReaderScreen.tsx`, so not in parallel.
- Phase 4: T027–T029 in parallel after T026; then T030 → T031.

## Parallel examples

```text
# Phase 2 tests together
T002 phone-reader-tools.test.ts · T003 phone-reader-chrome.test.ts · T004 reader-gesture.test.ts
# Phase 2 independent of the rules
T010 i18n en / vi
# Phase 3 after T012
T013 MobileReaderIcons.tsx · T014 readingSurface.ts + useReadingSurface.tsx
# Phase 4 docs
T027 phone_reader.md · T028 CLAUDE.md · T029 phone-ui.md
```

## Implementation strategy

1. **MVP** = Phase 2 + Increments A, B, C (T001–T020): Tools button, sheet with Highlight / Underline / Strikethrough,
   chip, auto-marking, Back. Ship / device-check this first.
2. **Then** Increments D and E (T021–T024): they have no visible effect until 020-3 (Draw) and 020-6 / 020-7 (fixes)
   ship tools that use them, but their rules are already unit-tested in Phase 2.
3. **Polish** (T027–T031) and the full `npm run check`.
