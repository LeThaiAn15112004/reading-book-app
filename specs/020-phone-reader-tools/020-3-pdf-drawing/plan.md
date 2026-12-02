# Implementation Plan: 020-3 — Draw on a PDF page (Freehand, Eraser, Shapes)

**Branch**: `020-3-pdf-drawing` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-02 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md),
[020-2](../020-2-more-text-marks/plan.md)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-3-pdf-drawing/spec.md`

## Summary

The phone draws on a PDF exactly what the computer draws (clarification 1): Freehand in four styles, the Stroke /
Partial Eraser, four Shapes, and selecting a stroke or shape afterwards to move, resize, restyle / recolour or delete it.
Drawings made by other apps are shown only (FR-012). Undo / Redo sit by the active-tool chip; a tap selects; two fingers
zoom, pan, scroll or turn.

Approach (research R1 – R10): the shared `PdfRenderer` already draws, erases, selects, moves and resizes from props;
the phone passes the computer's props and stores (`pdfInkStore`, `pdfInkPrefsStore`, `pdfShapePrefsStore`,
`pdfHighlightsStore`, `pdfUndoRouter`) from its one reading surface. What is new is touch-only: a two-finger handler
(pinch → app zoom, pan / scroll, the 020-1 swipe) that cancels the one-finger draft, an edge band for the system Back
gesture, a touch guard and finger-sized handles for moving a selection, a selection panel and tool options sized for
fingers, and the Mobile host's Ink storage (the same `notes` rows and validation as Desktop; no migration).

While checking the computer's code, four lines of the spec were corrected to match it (eraser has no size; strokes are not
in the Notes list; a saved shape offers colour + Delete; Undo is the one PDF history) — recorded in spec Clarifications.

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19 (shared UI)

**Primary Dependencies**: shared `PdfRenderer` (`components/reader/renderers/pdf/`), Desktop's PDF drawing stores
(`screens/Reader/logic/pdfInk/*`, `pdfShapes/pdfShapePrefsStore.ts`, `pdfHighlights/pdfHighlightsStore.ts`), the 020-1
phone reader (chrome reducer, Tools catalogue, chip, `ToolOptions`, `usePhonePageGestures`), `@core` ink / shape / gesture
models

**Storage**: unchanged schema — Ink strokes and shapes are `notes` rows (Desktop's layout, core `db/overlay`
statements + codec); the Mobile store gains the Ink methods; preferences in the WebView's `localStorage`

**Testing**: vitest — core `tests/app-models/*` (gesture, tools, chrome), Mobile `platforms/native/tests/*` (Ink store,
shape saves, contract fixtures); `typecheck`, `lint`; device pass in [quickstart.md](quickstart.md)

**Target Platform**: Mobile host (Android WebView). Desktop behaviour unchanged (parent FR-017)

**Project Type**: shared React UI + platform-agnostic core (single project, spec 009)

**Performance Goals**: the stroke stays under the finger at handwriting speed (the renderer's coalesced sampling + one
paint per frame); a second finger cancels a draft within the same event; 20 drawing attempts without a mistaken turn
(SC-004)

**Constraints**: never write into the PDF (FR-012); ≥ 44 × 44 pt controls and handle hit areas, accessible names
(FR-016); EN + VI (FR-015); Back closes the innermost layer; core pure (R1–R3); no `.native` / `.electron` import outside
`platforms/` (R12); renderer additions optional and unused on Desktop

**Scale/Scope**: 3 tools (Freehand · Eraser · Shapes) on PDF; 1 core gesture rule + chrome / tools flags; 2 optional
renderer additions; Mobile Ink store + shape kinds; ~3 new phone components

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template (no principles). The project rules of `CLAUDE.md` are the gate:

| Rule | Status |
|---|---|
| Core pure (R1–R3): gesture / edge / chrome rules in core, no DOM | ✅ |
| Desktop unchanged (FR-017): renderer gets optional api methods + one optional prop; router gets two read-only exports | ✅ |
| Same marks as the computer (FR-010): same stores, rows, validation; contract fixtures | ✅ |
| Phone marks stay in the app (FR-012): Mobile has no file sync; graphic objects of other apps are not editable | ✅ |
| Phone reader structure (019 / 020-1): one reading surface (format branch), one chrome store (+ `eraserMode`, layer) | ✅ |
| Mobile storage through the bridge + shared `db` statements; no migration | ✅ |
| i18n (spec 012): new strings in `catalogue/{en,vi}/reader-phone.ts`, computer's keys reused for tool / style names | ✅ |
| Dependency rules R7 / R8 / R11 / R12: no Desktop host code in Mobile; Desktop stores used from the shared UI only | ✅ |

**Post-design re-check:** unchanged — no new store type, IPC channel, migration or package. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-3-pdf-drawing/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/drawing.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/app-models/
├── reader-gesture.ts            # + classifyTwoFingerMove, SYSTEM_EDGE_PX, startsInSystemEdge
├── phone-reader-tools.ts        # pen / eraser / shape shipped, hasOptions
└── phone-reader-chrome.ts       # + eraserMode, 'eraser-mode' event, layer 'drawingSelection'
source/core/src/i18n/catalogue/{en,vi}/reader-phone.ts   # + drawing.*
source/core/tests/app-models/   # reader-gesture / phone-reader-tools / phone-reader-chrome tests

source/app/components/reader/renderers/pdf/PdfRenderer.tsx   # optional: api.cancelGesture, api.isSelectionAt, prop coarseHandles
source/app/screens/Reader/logic/pdfInk/pdfUndoRouter.ts       # + pdfCanUndo / pdfCanRedo (read-only)

source/app/platforms/native/
├── stores/overlay-store.ts      # + listInk / saveInk / deleteInk; MOBILE_WRITABLE_STYLE_KINDS + shape kinds (Main's checks)
├── bridge/overlay.ts            # listInk / saveInk / deleteInk wired (Main's validation)
└── tests/                       # Ink + shapes against the contract fixtures

source/app/screens/Reader/phone/
├── MobileReaderScreen.tsx       # selection panel layer, two-finger / edge / selection guards wired to the gestures
├── components/
│   ├── MobileActiveToolChip.tsx         # + Undo / Redo while a Draw tool is active
│   ├── MobileDrawingSelectionSheet.tsx  # NEW: selected stroke / shape panel
│   ├── MobileDrawOptions.tsx            # NEW: Freehand / Shapes / Eraser options (used by toolOptions.tsx)
│   ├── toolOptions.tsx · phoneToolMeta.ts · MobileReaderIcons.tsx   # options routing, icons (pen, eraser, shape, undo, redo)
└── logic/
    ├── readingSurface.ts        # + SurfaceDrawing
    ├── useReadingSurface.tsx    # PDF: drawing props, shapes painted, marks = text + shapes, interactionTool
    └── usePhonePageGestures.ts  # two-finger classify (pinch / pan / swipe) + cancel draft; edge band; selection press

docs/implementation_plan/phone_reader.md · CLAUDE.md   # "Drawing (020-3)"; Mobile ink no longer "not available"
```

**Structure Decision**: single project (spec 009). Pure rules in core; storage in the Mobile host; the phone UI next to the
020-1 / 020-2 reader; the computer's renderer and stores reused, changed only by optional additions.

## Phases

- **Phase 0**: [research.md](research.md) — R1 – R10, nothing open.
- **Phase 1**: [data-model.md](data-model.md), [contracts/drawing.md](contracts/drawing.md), [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order: Mobile Ink storage + shape kinds (tests) → core rules (gesture, tools, chrome; tests) → renderer optional
additions + router exports → surface wiring (Freehand first: draw, persist, reopen) → two-finger / edge handling →
Eraser → Shapes → selection (guard, handles, panel) → Undo / Redo by the chip → tool options → i18n / icons → docs →
device pass.

## Complexity Tracking

No violations.
