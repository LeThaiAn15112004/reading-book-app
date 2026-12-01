---

description: "Task list for 020-2 — Squiggly, Replace, Insert on the phone"
---

# Tasks: 020-2 — Squiggly, Replace, Insert on the phone

**Input**: Design documents from `specs/020-phone-reader-tools/020-2-more-text-marks/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/text-marks.md](contracts/text-marks.md), [quickstart.md](quickstart.md); 020-1 shipped
(`specs/020-phone-reader-tools/020-1-tools-entry/`).

**Tests**: the plan puts the pure rules in core with vitest files, so core tests are included and written first. The
phone UI has no test runner: typecheck / lint + the device pass of quickstart.md.

**Organization**: one user story (US1 — Squiggly, Replace and Insert from the selection bar and the Tools panel). Core
rules are foundational; the story is split into increments that each leave the app working.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task) · **[Story]**: US1
- Paths from the repository root. Phone reader = `source/app/screens/Reader/phone/`; shared stores =
  `source/app/screens/Reader/logic/`.

---

## Phase 1: Setup

- [ ] T001 Run `npm run sdk:test`, `npm run mobile:typecheck:web` and `npm run lint` from the repository root and record any failure that exists before the change (do not fix unrelated ones).

---

## Phase 2: Foundational (core rules — block every UI task)

### Tests first (must fail before T005 – T007)

- [ ] T002 [P] Create `source/core/tests/app-models/phone-text-marks.test.ts` covering contracts/text-marks.md "Core": `LINE_MARK_KINDS` = `['highlight', 'underline', 'squiggly', 'strikethrough']`, `TEXT_MARK_KINDS` = `['replace', 'insert']`; `isLineMarkKind` / `isTextMarkKind` true / false for each kind and for `'textbox'`; `normalizeMarkText('  a b  ') === 'a b'`, `normalizeMarkText('a\n b') === 'a\n b'`, `normalizeMarkText('   ') === null`, `normalizeMarkText('\n\t') === null`, `normalizeMarkText('') === null`; `insertShapeFor('pdf') === 'caret'`, `('md') === 'caret'`, `('epub') === 'range'`, `('txt') === 'range'`; `INSERT_MARK_COLOR === '#ec407a'`; `pdfInsertPointAtSelectionEnd` (T005) on one rect `{ page: 3, x: 0.1, y: 0.2, width: 0.3, height: 0.02 }` with aspect 0.7 → `{ page: 3, x: 0.4, lineBottom: 0.22, lineHeight: 0.02, aspect: 0.7 }`, picks the LAST rect of the LAST page for a multi-rect selection, and `null` for no rects / aspect ≤ 0; `mdInsertContextAtEnd({ before: 'x'.repeat(40), text: 'abc', after: 'y'.repeat(40) })` → `{ before: ('x'.repeat(40) + 'abc').slice(-32), after: 'y'.repeat(32) }`.
- [ ] T003 [P] Update `source/core/tests/app-models/phone-reader-tools.test.ts`: "ships only Highlight, Underline and Strikethrough today" becomes "ships the six Mark text tools" (`['highlight', 'underline', 'squiggly', 'strikethrough', 'replace', 'insert']`); "lists exactly the Mark text group" now expects all six in that order for every format (each `hasOptions: true`).
- [ ] T004 [P] Extend `source/core/tests/app-models/phone-reader-chrome.test.ts`: `layer-open 'markText'` then `tap-middle` closes it; `tool-pick` and `tool-clear` leave an open `markText` layer as it is (they only touch `tools` / `toolOptions`); with `markText` open `swipesAllowed` / `oneFingerTurnsAllowed` are false.

### Implementation

- [ ] T005 Create `source/core/src/app-models/phone-text-marks.ts` per contracts/text-marks.md: `LINE_MARK_KINDS`, `TEXT_MARK_KINDS`, types `LineMarkKind` / `TextMarkKind`, `isLineMarkKind`, `isTextMarkKind`, `normalizeMarkText(text: string): string | null` ("leading / trailing whitespace removed, inner text untouched; `null` when nothing is left"), `insertShapeFor(format: PhoneSurfaceFormat): 'caret' | 'range'` (pdf, md → caret), `INSERT_MARK_COLOR = '#ec407a'`, and two point helpers: `pdfInsertPointAtSelectionEnd(rects: readonly { page: number; x: number; y: number; width: number; height: number }[], aspect: number): { page; x; lineBottom; lineHeight; aspect } | null` (last rect of the highest page: `x + width`, `y + height`, `height`) and `mdInsertContextAtEnd({ before, text, after }): { before: string; after: string }` (32 characters each side, like `insertionPointAt` in `components/reader/renderers/md/mdAnnotations.ts`). Import `PhoneSurfaceFormat` from `./phone-reader-tools.js`. Pure: no DOM.
- [ ] T006 Export the new module from `source/core/src/app-models/index.ts` (next to `./phone-reader-tools.js`, `.js` suffix).
- [ ] T007 In `source/core/src/app-models/phone-reader-tools.ts` set `shippedOnPhone: true` for `squiggly`, `replace`, `insert` (pass `true` as the 5th argument of `tool(...)`); in `source/core/src/app-models/phone-reader-chrome.ts` add `'markText'` to `ChromeLayer` with a one-line comment (spec 020-2: the Replace / Insert input bar). No reducer change is needed (generic layer handling).
- [ ] T008 [P] Add the strings of contracts/text-marks.md "New strings" to `source/core/src/i18n/catalogue/en/reader-phone.ts` and `source/core/src/i18n/catalogue/vi/reader-phone.ts`: `selection.lineStyle`, `selection.squiggly`, `selection.replace`, `selection.insert`, and a new block `markText: { done, cancel }`. Do NOT add `mark.squiggly`: the mark sheet reuses `reader.sidebar.notes.types.squiggly` (already in both catalogues). VI wording per `specs/012-app-ui-i18n/contracts/glossary.md` (no "bạn").
- [ ] T009 Run `npm run sdk:test` and `npm run sdk:typecheck:tests`: T002 – T004 pass; fix `phone-reader-tools.test.ts` expectations that still assume three shipped tools.

**Checkpoint**: rules done; the Tools panel already lists six Mark text tools (Squiggly / Replace / Insert are not wired yet — the next phase wires them before anything ships).

---

## Phase 3: User Story 1 — Squiggly, Replace and Insert (Priority: P1) 🎯 MVP

**Goal**: from the selection bar (line-style popover, Replace, Insert) and the Tools panel, in EPUB, PDF, TXT and
Markdown, make the computer's Squiggly / Replace / Insert marks; Replace / Insert ask for their text first; the mark
panel switches among the four line kinds.

**Independent Test**: [quickstart.md](quickstart.md) device steps 1 – 11 in each format.

### Increment A — shared stores take the mark's text at creation (computer unchanged)

- [ ] T010 [P] [US1] In `source/app/screens/Reader/logic/highlights/highlightsStore.ts` widen `createHighlight: (colorHex, styleKind, note?: string) => void` (type at the interface line ~149 and the implementation ~305): when `note` is given, put `note` on the new `ReaderHighlight` and do NOT set `activeHighlight` (skip the `opensNotePopup` branch); otherwise exactly today's behaviour. Every existing call site stays as it is.
- [ ] T011 [P] [US1] In `source/app/screens/Reader/logic/pdfHighlights/pdfHighlightsStore.ts` widen `createFromSelection(selection, styleKind, anchor?, note?: string)` the same way (row gets `note`; `activeHighlight: null` when `note` is given).
- [ ] T012 [P] [US1] In `source/app/screens/Reader/logic/mdHighlights/mdHighlightsStore.ts` widen `createFromSelection(selection, styleKind, anchor?, note?: string)` the same way.
- [ ] T013 [P] [US1] In `source/app/screens/Reader/logic/txtDocument/txtDocumentStore.ts` widen `createFromSelection(selection, styleKind, anchor?, note?: string)` the same way (still one `scheduleSave`, so TXT keeps one `txt.commit`).
- [ ] T014 [US1] Run `npm run typecheck` and `npm run mobile:typecheck:web`: the computer's call sites compile unchanged.

### Increment B — the reading surface: line kinds, snapshot + commit with text

- [ ] T015 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts`: `MarkKind` becomes `LineMarkKind` from `@core` (`'highlight' | 'underline' | 'squiggly' | 'strikethrough'`), `MARK_STYLES` = `LINE_MARK_KINDS`; add `PendingTextMark { kind: TextMarkKind; commit: (text: string) => boolean }` and `beginText: (kind: TextMarkKind) => PendingTextMark | null` to `SurfaceSelection` (contracts/text-marks.md "Reading surface").
- [ ] T016 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx` add `beginTextMark(kind)`: take a SNAPSHOT now of what `markPending` reads (EPUB: nothing extra — `highlights.pendingSelection` stays until a create / clear; PDF: `pdfSelectionMenu.menu.selection`; Markdown: `live.mdSelection.selection`; TXT: `live.txtSelection`), return `null` when there is none, else a `PendingTextMark` whose `commit(text)` (text already normalized by the caller) makes ONE mark from the snapshot:
  - `replace`, every format: current colour; EPUB `highlights.createHighlight(markStore.lastColorHex, 'replace', text)`, PDF / MD / TXT `…createFromSelection(snapshot, 'replace', undefined, text)` after setting the store's `lastUsedColorHex` to the current colour (as `markPending` does);
  - `insert`, `insertShapeFor(format) === 'caret'`: PDF → `pdfInsertPointAtSelectionEnd(snapshot.rects, aspect)` (aspect = width / height of `document.querySelector('[data-page-number="<page>"]')`'s rect; `client: { x: 0, bottom: 0 }`), then `pdfHighlights.beginInsert(point)` + `commitInsert(text)`; Markdown → `mdHighlights.beginInsert({ point: snapshot.end, ...mdInsertContextAtEnd(snapshot), client: { x: 0, top: 0, bottom: 0 } })` + `commitInsert(text)`;
  - `insert`, `'range'` (EPUB / TXT): create with `INSERT_MARK_COLOR` and `text`, then put the current colour back (`markStore.setLastColor(previous)`), so "making an Insert mark does not change the current colour" (FR-011d);
  - after a successful commit `clearSelection()`; return `false` (and change nothing) when the store refused (no new row in `markStore.snapshot()`).
  Expose it as `selection.beginText`. `markPending` keeps handling the four line kinds (`squiggly` now included).
- [ ] T017 [US1] Run `npm run mobile:typecheck:web`.

### Increment C — selection bar: line-style popover, Replace, Insert

- [ ] T018 [P] [US1] In `source/app/screens/Reader/phone/components/MobileReaderIcons.tsx` add `squiggly` (wavy line under a baseline), `replace` (struck "A" with a small arrow) and `insert` (caret ‸ over a line) in the file's style (24 × 24, stroke 1.8, round caps); in `components/phoneToolMeta.ts` map `squiggly` / `replace` / `insert` to them in `toolIcon`.
- [ ] T019 [US1] In `source/app/screens/Reader/phone/components/MobileSelectionBar.tsx` per contracts/text-marks.md: replace the Underline and Strike buttons with ONE line-style button (icon `underline`, `aria-haspopup="menu"`, `aria-expanded`, label `reader.phone.selection.lineStyle`) that opens a popover beside the column (same placement as the colour popover) with three `role="menuitem"` buttons — Underline, Squiggly (`reader.phone.selection.squiggly`), Strikethrough — each `onPointerDown={keepSelection}`, a tap = `selection.mark(kind, color)`; only one popover open at a time (opening one closes the other); `useBackClose(lineOpen, …)` closes it first. Add Replace and Insert buttons (`reader.phone.selection.replace` / `.insert`) after the line-style button; they call a new prop `onTextMark(kind)`. Column order: colour · highlight · line style · replace · insert · note · copy · close (8 buttons, each ≥ 44 × 44 pt).

### Increment D — the input bar (layer `markText`)

- [ ] T020 [US1] Create `source/app/screens/Reader/phone/components/MobileMarkTextBar.tsx` per contracts/text-marks.md: fixed at the bottom; bottom offset `max(safe-area bottom, innerHeight − (visualViewport.height + visualViewport.offsetTop))`, re-read on `visualViewport` `resize` / `scroll` (fallback: safe-area only when `visualViewport` is missing); label `reader.annotations.edit.replaceWith` (replace) / `reader.annotations.edit.textToInsert` (insert); one `<input>` 16 px, `autoFocus`, `enterKeyHint="done"`, min-h 44 px; Done (`reader.phone.markText.done`, `disabled` while `normalizeMarkText(value) === null`) and Cancel (`reader.phone.markText.cancel`); Enter = Done; `useBackClose(true, onCancel)`. Props: `kind`, `onDone(text)` (receives the normalized text), `onCancel`. Tokens only, no raw hex; z-index above the selection bar (≥ 360).
- [ ] T021 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: keep `pendingText: PendingTextMark | null` in component state; `onTextMark(kind)` from the selection bar = `surface.selection?.beginText(kind)` → when non-null store it and `openLayer('markText')`; render `MobileMarkTextBar` while `has('markText') && pendingText`; Done → `pendingText.commit(text)` then `closeLayer('markText')` and clear the state (show the existing save-failed toast path if commit returned false — nothing new); Cancel / Back → `closeLayer('markText')`, clear the state. While `markText` is open do not render `MobileSelectionBar` (the selection is kept by the snapshot). Close the layer and drop the pending mark when the book changes (`reader.bookId` effect).

### Increment E — Tools panel: the three tools as active tools (FR-011c)

- [ ] T022 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx` active-tool branch: `markTool` now also covers `squiggly` (it is a `LineMarkKind`, so the existing `autoMarkStep` path marks it at once). For `activeTool === 'replace' | 'insert'`: on each NEW pending selection (same `autoMarkStep` guard) do not mark; instead report it upward — add `pendingToolText: PendingTextMark | null` to `ReadingSurface`, set from `beginTextMark(activeTool)`; `selection` stays `null` while a Mark text tool is active.
- [ ] T023 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`: when `surface.pendingToolText` becomes non-null and no `markText` layer is open, take it as `pendingText` and open `markText` (same bar as T021). Cancel clears the selection and keeps the tool active (`activeTool` untouched); Done commits and the reader can select the next passage (scenario 7).

### Increment F — mark panel (FR-011a)

- [ ] T024 [US1] In `source/app/screens/Reader/phone/components/MobileMarkSheet.tsx`: `STYLE_CHOICES` gets `squiggly: { label: 'reader.sidebar.notes.types.squiggly', icon: 'squiggly' }` and the radio group lists the four line kinds (`LINE_MARK_KINDS` order) — shown only when `isLineMarkKind(highlight.styleKind)`; for `replace` / `insert` the group is not rendered, the sheet title / note label use `reader.annotations.edit.replaceWith` / `reader.annotations.edit.textToInsert`, and saving an emptied text is skipped (`normalizeMarkText(note) === null` → keep the previous text, both on "Save note" and on close).
- [ ] T025 [US1] In `source/app/screens/Reader/phone/logic/readingSurface.ts` / `useReadingSurface.tsx`: `ActiveMark.setStyle` accepts only `LineMarkKind` (already the type after T015); confirm `isMarkKind` call sites now mean "line kind" (rename to `isLineMarkKind` from `@core`, delete the local helper).

### Story checks

- [ ] T026 [US1] Run `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint`, `npm run sdk:test`; fix every error in the touched files.
- [ ] T027 [US1] Device pass: `npm run android`, quickstart.md steps 1 – 11 in an EPUB, a PDF, a TXT and a Markdown book; note each result in the commit message.

**Checkpoint**: US1 complete.

---

## Phase 4: Polish & cross-cutting

- [ ] T028 [P] Add a section "More text marks (020-2)" to `docs/implementation_plan/phone_reader.md`: line-style popover, Replace / Insert text-first (snapshot + optional `note` on the four stores), Insert per format (`insertShapeFor`, caret helpers), `markText` layer + `MobileMarkTextBar`, the three tools shipped.
- [ ] T029 [P] Extend the "Tools entry (spec 020-1 …)" lines in `CLAUDE.md` with one sentence on 020-2 (six Mark text tools; Replace / Insert ask for text first; Insert = the computer's row per format).
- [ ] T030 Run `npm run check`; confirm `git diff --stat` shows no change of behaviour on the computer: the four stores only gained an optional trailing argument, nothing under `source/app/screens/Reader/components/` changed.
- [ ] T031 Set **Status** in `specs/020-phone-reader-tools/020-2-more-text-marks/spec.md` to "Implemented" (noting the device pass if it is still open) and commit + push to the working branch.

---

## Dependencies & execution order

- Phase 1 → Phase 2 → Phase 3 → Phase 4.
- Phase 2: T002 – T004 (parallel) → T005 → T006 → T007; T008 independent; T009 last.
- Phase 3: A (T010 – T013 parallel, then T014) → B (T015 → T016 → T017) → C (T018 ∥, T019) → D (T020 → T021) →
  E (T022 → T023) → F (T024 → T025) → T026 → T027. C and D both touch the selection flow: do them in order. F only
  depends on T015.
- Phase 4: T028 ∥ T029 → T030 → T031.

## Parallel examples

```text
# Phase 2 tests
T002 phone-text-marks.test.ts · T003 phone-reader-tools.test.ts · T004 phone-reader-chrome.test.ts
# Increment A — one store each
T010 highlightsStore.ts · T011 pdfHighlightsStore.ts · T012 mdHighlightsStore.ts · T013 txtDocumentStore.ts
# Docs
T028 phone_reader.md · T029 CLAUDE.md
```

## Implementation strategy

1. **MVP** = Phase 2 + the whole of Phase 3 (T001 – T027). Phase 2 already lists Squiggly / Replace / Insert in the
   Tools panel (T007), so Increment E must land with the rest: shipping A – D without E would show Replace / Insert in
   the panel without them doing anything. Work increment by increment, but commit / release Phase 3 as one.
2. Device-check with quickstart.md before Polish.
3. **Polish** T028 – T031.
