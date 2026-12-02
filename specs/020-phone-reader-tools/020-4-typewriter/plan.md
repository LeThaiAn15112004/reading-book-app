# Implementation Plan: 020-4 — Typewriter note on a PDF page (as on the computer)

**Branch**: `020-4-typewriter` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-03 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md),
[020-3](../020-3-pdf-drawing/plan.md) | **Reference**: [005 Typewriter](../../005-typewriter-note/plan.md)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-4-typewriter/spec.md`

## Summary

The phone gets the computer's Typewriter on PDF: picked in the Tools panel's Draw group, a tap or a drag creates a box,
the reader types in place, formats per range from one row above the keyboard (B · I · U · S · colour · size · alignment ·
"Aa"), sets defaults in the tool's options and a note's own style in Properties, and selects / moves / resizes / edits /
deletes notes — with the computer's limits and its one PDF history. Nothing is written into the PDF.

Approach (research R1 – R9): reuse the computer's model, layout, renderer, editor store, prefs store and highlights-store
actions unchanged; add phone controls (format row, style controls in three sheets, a typewriter branch in the 020-3
selection panel), touch / keyboard glue (caret reveal above the keyboard, layer `typewriterEdit`, Undo / Redo routing),
two optional renderer props, and the Mobile store's typewriter rule. **The keyboard trial comes first** (parent FR-023):
in-place typing is kept only if Gboard and Samsung Keyboard give exact text; otherwise the IME-proof text-field fallback
ships, with the same per-range formatting.

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19 (shared UI)

**Primary Dependencies**: core `src/typewriter/*`; shared `PdfRenderer` + `PdfTypewriterLayer` / `Selection` / `Editor`;
the computer's stores `typewriterEditorStore`, `pdfTypewriterPrefsStore`, `pdfHighlightsStore`, `typewriterFormatValues`,
`pdfUndoRouter`; the 020-1 / 020-3 phone reader (chrome reducer, Tools catalogue, chip with Undo / Redo, two-finger
handler, edge band, selection guard, `MobileDrawingSelectionSheet`, `MobileHexColorPicker`)

**Storage**: unchanged schema — typewriter rows in `notes` (the computer's layout); the Mobile store gains Main's rule;
defaults in the WebView's `localStorage`

**Testing**: vitest (core `tests/app-models/*`, Mobile `platforms/native/tests/*`); typecheck / lint; the keyboard trial
and device pass of [quickstart.md](quickstart.md)

**Target Platform**: Mobile host (Android WebView). Desktop unchanged (parent FR-017)

**Project Type**: shared React UI + platform-agnostic core (single project, spec 009)

**Performance Goals**: a keystroke shows in the box within one frame; the box is revealed above the keyboard within
300 ms of the keyboard settling; fonts (~6.3 MB) load once per app run

**Constraints**: exact text under Android IMEs (SC-401); no writing into the PDF (FR-009a); ≥ 44 pt controls, named,
EN + VI; core pure (R1–R3); no `.native` / `.electron` imports outside `platforms/` (R12); `pdf-font-embed.ts` stays the
one R8 exception

**Scale/Scope**: 1 tool; 1 pure core module + flags; 2 optional renderer props; ~4 phone components; Mobile store rule

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template (no principles). The project rules of `CLAUDE.md` are the gate:

| Rule | Status |
|---|---|
| Core pure: caret reveal, text diff, align cycle in `app-models/typewriter-phone.ts` | ✅ |
| Desktop unchanged: `typewriterToolbar` / `coarseHandles` optional; `isSelectionAt` / `cancelGesture` phone-only api | ✅ |
| Same marks as the computer (FR-010): same rows, same layout, same validation | ✅ |
| Phone marks stay in the app (FR-012): no file sync on the phone | ✅ |
| Phone reader structure (019 / 020-1 / 020-3): one surface (format branch), one chrome store (+ one layer) | ✅ |
| i18n: new strings in `catalogue/{en,vi}/reader-phone.ts`; the computer's labels reused | ✅ |
| Boundaries: fonts through the existing `typewriterFonts.ts` + R8 exception; nothing new crosses | ✅ |

**Post-design re-check:** unchanged — no new store type, IPC channel, migration or package. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-4-typewriter/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/typewriter.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/app-models/
├── typewriter-phone.ts            # NEW: scrollToRevealCaret, diffTextEdit, nextTypewriterAlign
├── phone-reader-tools.ts          # typewriter shipped + options
└── phone-reader-chrome.ts         # + layer 'typewriterEdit'
source/core/src/i18n/catalogue/{en,vi}/reader-phone.ts   # + typewriter.*
source/core/tests/app-models/      # typewriter-phone / tools / chrome tests

source/app/components/reader/renderers/pdf/
├── PdfRenderer.tsx                # optional typewriterToolbar; coarseHandles → selection; isSelectionAt / cancelGesture cover notes
└── PdfTypewriterSelection.tsx     # optional toolbar + coarse handle targets

source/app/platforms/native/stores/overlay-store.ts   # typewriter kind with Main's rule (+ tests)

source/app/screens/Reader/phone/
├── MobileReaderScreen.tsx                      # layer typewriterEdit, caret reveal, Undo / Redo routing, format row
├── components/
│   ├── MobileTypewriterFormatRow.tsx           # NEW
│   ├── MobileTypewriterStyleControls.tsx       # NEW (Aa / Properties / options)
│   ├── MobileTypewriterTextField.tsx           # NEW (trial fallback)
│   ├── MobileDrawingSelectionSheet.tsx         # + typewriter branch
│   ├── toolOptions.tsx · MobileDrawOptions.tsx · MobileMarksSheet.tsx · MobileReaderIcons.tsx · phoneToolMeta.ts
└── logic/
    ├── readingSurface.ts                       # + SurfaceTypewriter, selection kind typewriter
    └── useReadingSurface.tsx                   # the computer's typewriter wiring (PDF branch)

source/app/screens/Reader/phone/debug/TypewriterTrialPage.tsx   # dev build only: the keyboard trial (R2)
docs/implementation_plan/phone_reader.md · CLAUDE.md
```

**Structure Decision**: single project (spec 009). Pure rules in core; storage rule in the Mobile host; phone UI next to
the 020 reader; the computer's renderer and stores reused, changed only by optional additions.

## Phases

- **Phase 0**: [research.md](research.md) — R1 – R9, nothing open (R2's outcome is decided by the device trial, with both
  paths designed).
- **Phase 1**: [data-model.md](data-model.md), [contracts/typewriter.md](contracts/typewriter.md),
  [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order: **keyboard trial page + fallback field (to run the trial)** → Mobile store rule (tests) → core rules
(tests) → renderer optional props → surface wiring (create / type / commit / persist) → caret reveal + layer → format row
→ style controls (Aa / Properties / options) → selection panel branch → Undo / Redo routing → Notes list → i18n / icons →
docs → device pass.

## Complexity Tracking

No violations.
