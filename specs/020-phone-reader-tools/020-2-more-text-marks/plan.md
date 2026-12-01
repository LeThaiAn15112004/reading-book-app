# Implementation Plan: 020-2 — Squiggly, Replace, Insert on the phone

**Branch**: `020-2-more-text-marks` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-02 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-2-more-text-marks/spec.md`

## Summary

Complete the phone's "Mark text" group with the computer's three remaining kinds, from the selection bar AND the Tools
panel, in EPUB, PDF, TXT and Markdown:

- **Squiggly**: in a new line-style popover (Underline · Squiggly · Strikethrough) behind ONE column button; one tap
  marks. Also a Tools-panel tool that marks each selection at once.
- **Replace / Insert**: two column buttons. Each opens an input bar above the keyboard; Done with non-empty text makes
  the mark WITH its text in one save, Cancel / Back / empty makes nothing. As Tools-panel tools they open the bar for each
  finished selection.
- **Insert = the computer's Insert for that format** (research R1): a caret at the end of the selection in PDF and
  Markdown, the dashed-underline range in EPUB and TXT; always in the caret pink `#ec407a`, without changing the current
  colour.
- **Mark panel**: switches among the four line kinds; Replace / Insert keep their kind (text, colour, delete).

No migration, no IPC, no new store, no new package. The computer's stores get one optional `note` argument (absent =
unchanged behaviour).

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19 (shared UI)

**Primary Dependencies**: the 020-1 phone reader (`screens/Reader/phone/**`: chrome store + core reducer, Tools catalogue,
`MobileSelectionBar`, `MobileMarkSheet`), the shared mark stores (`highlightsStore`, `pdfHighlightsStore`,
`mdHighlightsStore`, `txtDocumentStore`), `@core` app-models

**Storage**: unchanged — marks are the existing `notes` rows (`styleKind` `squiggly` / `replace` / `insert`, text in
`note`), written through the existing store paths (Desktop SQLite / phone bridge)

**Testing**: vitest in `source/core/tests/app-models/*` (pure rules); `mobile:typecheck:web`, `typecheck`, `lint`,
`sdk:test`; device pass in [quickstart.md](quickstart.md)

**Target Platform**: Mobile host (Android WebView). Desktop behaviour unchanged (parent FR-017)

**Project Type**: shared React UI + platform-agnostic core (single project, spec 009)

**Performance Goals**: a mark appears in the same frame as today's marks; the input bar follows the keyboard without
layout jumps (transform / bottom offset only)

**Constraints**: ≥ 44 × 44 pt controls, accessible names (parent FR-016); EN + VI (FR-015); Back closes the innermost
layer; core pure (R1–R3); no `.native` / `.electron` imports outside `platforms/` (R12)

**Scale/Scope**: 3 mark kinds × 4 formats; 1 new core module, 2 new phone components, 4 store signatures widened

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template (no principles). The project rules of `CLAUDE.md` are the gate:

| Rule | Status |
|---|---|
| Core pure (R1–R3): rules in `source/core/src/app-models/phone-text-marks.ts` | ✅ |
| Desktop unchanged (FR-017): stores get an OPTIONAL `note` argument; every computer call site is untouched | ✅ |
| Same marks as the computer (FR-010): Insert per format as the computer makes it (R1) | ✅ |
| Phone reader structure (spec 019 / 020-1): one reading surface, one chrome store — the input bar is a chrome layer | ✅ |
| i18n (spec 012): new strings in `catalogue/{en,vi}/reader-phone.ts`; field labels reuse the computer's keys | ✅ |
| Unit tests in `source/core/tests` | ✅ |

**Post-design re-check:** unchanged — no store, IPC, migration or dependency added. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-2-more-text-marks/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/text-marks.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/app-models/
├── phone-text-marks.ts          # NEW: line / text kinds, normalizeMarkText, insertShapeFor, INSERT_MARK_COLOR
├── phone-reader-tools.ts        # shippedOnPhone: true for squiggly, replace, insert
└── phone-reader-chrome.ts       # + layer 'markText'
source/core/src/i18n/catalogue/{en,vi}/reader-phone.ts   # + selection.lineStyle / replace / insert, markText.*
source/core/tests/app-models/
├── phone-text-marks.test.ts     # NEW
└── phone-reader-tools.test.ts / phone-reader-chrome.test.ts   # updated for the shipped tools / new layer

source/app/screens/Reader/logic/                      # shared stores: optional `note` on create (computer unchanged)
├── highlights/highlightsStore.ts        createHighlight(colorHex, styleKind, note?)
├── pdfHighlights/pdfHighlightsStore.ts  createFromSelection(selection, styleKind, anchor?, note?)
├── mdHighlights/mdHighlightsStore.ts    createFromSelection(selection, styleKind, anchor?, note?)
└── txtDocument/txtDocumentStore.ts      createFromSelection(selection, styleKind, anchor?, note?)

source/app/screens/Reader/phone/
├── MobileReaderScreen.tsx               # mounts MobileMarkTextBar (layer markText)
├── components/
│   ├── MobileSelectionBar.tsx           # line-style button + popover, Replace, Insert buttons
│   ├── MobileMarkTextBar.tsx            # NEW: input bar above the keyboard
│   ├── MobileMarkSheet.tsx              # four line kinds; Replace / Insert: no kind switch, text kept if emptied
│   ├── MobileReaderIcons.tsx            # + squiggly, replace, insert icons
│   └── phoneToolMeta.ts                 # icons for the three tools
└── logic/
    ├── readingSurface.ts                # MarkKind → line kinds; SurfaceSelection.beginText(kind)
    └── useReadingSurface.tsx            # snapshot + commit with note; Insert caret (PDF / MD) vs range (EPUB / TXT)

docs/implementation_plan/phone_reader.md   # + "More text marks (020-2)"
```

**Structure Decision**: single project (spec 009). Pure rules in core, phone UI next to the 020-1 reader; the shared
stores change only by an optional trailing argument.

## Phases

- **Phase 0**: [research.md](research.md) — R1 – R9, nothing open.
- **Phase 1**: [data-model.md](data-model.md), [contracts/text-marks.md](contracts/text-marks.md), [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order: core rules + tests → store `note` arguments → surface snapshot / commit → selection bar (line style,
Replace, Insert) → input bar + chrome layer → Tools panel flags + active-tool branch → mark sheet → i18n / icons → docs →
device pass.

## Complexity Tracking

No violations.
