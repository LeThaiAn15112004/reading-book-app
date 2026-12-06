# Feature Specification: Phone reader tools — the computer's reading tools on the phone

**Feature Branch**: `020-phone-reader-tools`

**Created**: 2026-11-30

**Status**: Draft — umbrella spec, split into 020-1 … 020-9 (2026-12-01)

**Input**: User description: "cho phone có công cụ như desktop" (give the phone the same tools as the desktop).

## Context (current behaviour)

### Tool inventory (computer reader, 2026-11-30)

The computer reader's toolbar has 20 tools in 5 groups. A tool is shown only for the formats that support it (it is
hidden, never disabled, elsewhere). "Phone today" is the phone reader after spec 019; "020" is what this feature brings.

| # | Group | Tool | What it does | EPUB | PDF | TXT | MD | Phone today | 020 |
|---|---|---|---|:-:|:-:|:-:|:-:|---|---|
| 1 | Navigate | Hand | Drag the page to move / turn it | ✓ | ✓ | | | Not needed: one finger already moves the page | **Left out (final)** |
| 2 | | Edit | Edit the text of a TXT book | | | ✓ | | — | ✓ (Story 6) |
| 3 | | Select | Select text | ✓ | ✓ | | ✓ | ✓ (the phone's normal reading mode) | Not listed (normal mode) |
| 4 | | Search | Find in the book, jump to a match | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 2) |
| 5 | | Read Aloud | Speak the book, the spoken text is marked | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 5; PDF / TXT / MD on both hosts since 2026-12-06) |
| 6 | | Translate | Translate the selected text | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 5) |
| 7 | Mark text | Highlight | Colour the selected text | ✓ | ✓ | ✓ | ✓ | ✓ (all four formats; TXT marks since spec 019) | Unchanged |
| 8 | | Underline | Underline | ✓ | ✓ | ✓ | ✓ | ✓ | Unchanged |
| 9 | | Squiggly | Wavy underline | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 4) |
| 10 | | Strikethrough | Strike through | ✓ | ✓ | ✓ | ✓ | ✓ | Unchanged |
| 11 | | Replace | Strike through + note of the replacement | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 4) |
| 12 | | Insert | Caret + note of the inserted text | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 4) |
| 13 | Draw | Pen | Freehand drawing | | ✓ | | | — | ✓ (Story 3) |
| 14 | | Shape | Rectangle / ellipse / line / arrow | | ✓ | | | — | ✓ (Story 3) |
| 15 | | Eraser | Remove drawn strokes | | ✓ | | | — | ✓ (Story 3) |
| 16 | | Typewriter | A text box typed on the page | | ✓ | | | — | ✓ (Story 3) |
| 17 | | File Attachment | Put a file on a PDF page (inside the file) | | ✓ | | | — | **Left out (final)** |
| 18 | Tools | Snapshot | Picture of a page region | ✓ | ✓ | ✓ | ✓ | — | **Left out (final)**: the phone's own screenshot does it (2026-12-03) |
| 19 | | Word Count | Word statistics of the book | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 5) |
| 20 | Settings | Reading settings (Aa) | Font, size, margins… | ✓ | | ✓ | ✓ | ✓ (Appearance sheet) | Unchanged |

Also on the computer, outside the toolbar:

| Where | Feature | Phone today | 020 |
|---|---|---|---|
| Sidebar | Contents | ✓ (Contents sheet) | Unchanged |
| Sidebar | Page layout (page cards; PDF and other non-reflow formats) | — | Out of scope |
| Sidebar | Notes / Bookmarks | ✓ (Notes sheet, bookmark button) | New mark kinds appear there |
| Sidebar | Attachments (files embedded in a PDF) | — | Out of scope |
| More menu | Export PDF with annotations | — | **Left out (final)**: writes a PDF (Q2) |
| More menu | Export / import annotations file | — | Out of scope |
| More menu | Relink a moved book file | — (phone books are app copies) | **Left out (final)**: not applicable |

On the phone (spec 019) there is no toolbar. The reader is always in "select" mode: selecting text shows a bar with
Highlight (colours), Underline, Strikethrough, Note and Copy; the bars give Back, Bookmark, Contents, Notes list,
Appearance and the progress slider. Every other tool above is switched off on the phone (first-release scope of spec
008). The reading surface, the marks and the Notes list are the same as on the computer.

## Clarifications

### Session 2026-11-30

- Q1: Which tools ship in this feature? → C: all of them — Tools entry, Search, PDF drawing (Pen / Eraser / Shape /
  Typewriter), Squiggly / Replace / Insert, Read Aloud, Translate, Word count, Snapshot (dropped on 2026-12-03, see
  below) and TXT Edit. Stories keep their
  priorities as the build order, not as a scope cut.
- Q2: Do marks made on the phone reach the PDF file? → A: no; they stay in the phone app only, like every phone mark
  today. No "export PDF with marks" on the phone in this feature.
- Q: Does the phone Typewriter note need the computer's per-word text styling? → A: B — one style for the whole box
  (font, size, colour, bold / italic, alignment); a note styled per word on the computer is shown as it is and keeps
  that styling when its text is edited on the phone.
  (Superseded on 2026-12-03: the phone's Typewriter works as the computer's, per-range formatting included — see
  020-4.)
- Q: Which translation language pairs does the phone offer? → A: A — the computer's list; each pair's model is
  downloaded on first use after the reader agrees; English ↔ Vietnamese is the reference pair for SC-009.
- Q: Which book formats offer Read Aloud on the phone? → A: A — EPUB only, as on the computer. **Superseded on
  2026-12-06** (020-6 clarification): every text format — EPUB, PDF, TXT, Markdown — on the phone and on the computer.
- Q: Where does a Snapshot picture go? → A: C — a small sheet with Save to Photos, Share and Copy. (Superseded on
  2026-12-03: Snapshot is left out on the phone.)
- Q: Do Search and Word count use a text index made ahead, or read the book each time? → A: B — the phone builds each
  book's text index in the background after import (as the computer does), used by both; books imported earlier are
  indexed the first time they are opened; until a book's index is ready, Search reads the book directly.

### Session 2026-12-01

- Q: Which computer tools are definitely left out on the phone? → A: File Attachment, Hand, Export PDF with
  annotations and Relink — final, not deferred: File Attachment and Export write into a PDF (ruled out by Q2), Hand is
  covered by one-finger panning, and Relink has no meaning for the phone's app-owned book copies.
- Q: What happens when a device trial shows a risky tool cannot meet this spec? → A: B — that tool ships with its
  agreed fallback (FR-023); only if the fallback also fails is the tool moved to a later spec.

### Session 2026-12-03

- Q: Is Snapshot kept on the phone? → A: No — left out for good. The phone's own screenshot already gives a picture of
  the page, and the phone has no copy-the-picture flow like the computer's; keeping the reader lean wins. Sub-feature
  020-8 is withdrawn and `snapshot` is removed from the phone's tool catalogue.

## Sub-features

020 is split into eight sub-features (020-8 Snapshot was withdrawn on 2026-12-03), each with its own spec (and later its own plan and tasks) in a folder of this one.
Each can be planned, built and released on its own, in the order below; the rules of this parent spec apply to all of
them. Requirement and success-criterion ids are kept from the original 020 so earlier references stay valid.

| Id | Folder | Tools | From 020 | Depends on | Device trial (FR-023) |
|---|---|---|---|---|---|
| 020-1 | [020-1-tools-entry](020-1-tools-entry/spec.md) | Tools panel, active-tool chip, Back per layer | Story 1, FR-001 – FR-005, FR-013 | — | — |
| 020-2 | [020-2-more-text-marks](020-2-more-text-marks/spec.md) | Squiggly, Replace, Insert | Story 4, FR-011 | — (selection bar) | — |
| 020-3 | [020-3-pdf-drawing](020-3-pdf-drawing/spec.md) | Freehand, Eraser, Shapes | Story 3 (drawing), FR-007 – FR-009 | 020-1 | — |
| 020-4 | [020-4-typewriter](020-4-typewriter/spec.md) | Typewriter | Story 3 (Typewriter), FR-007a | 020-1, 020-3 | Typing with phone keyboards |
| 020-5 | [020-5-search-word-count](020-5-search-word-count/spec.md) | Search, Word count | Story 2, FR-006 – FR-006b | 020-1 | Full-text index on the phone |
| 020-6 | [020-6-read-aloud](020-6-read-aloud/spec.md) | Read Aloud (every text format) | Story 5, FR-019, FR-019a | 020-1 | Marking the spoken sentence |
| 020-7 | [020-7-translate](020-7-translate/spec.md) | Translate | Story 5, FR-018, FR-018a | 020-1 | Computer's model on the phone |
| 020-9 | [020-9-txt-edit](020-9-txt-edit/spec.md) | Edit (TXT) | Story 6, FR-021 | 020-1 (020-5 for the index rebuild) | — |

Suggested order: 020-1 → 020-2 → 020-3 → 020-5 → 020-9, with the trials of 020-4, 020-6 and 020-7 run early so
their results are known before they are built.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The computer's reading tools on the phone (Priority: P1)

A reader who uses the computer app finds the same reading tools in the phone reader — except the five left out for good —
reached from one Tools panel, working with touch, and producing the same marks and results as the computer.

**Why this priority**: the goal of 020; each sub-feature delivers a part of it on its own.

**Independent Test**: for each row of the tool inventory with a ✓ in the "020" column, the tool is available on the
phone for the formats the computer offers it in, once its sub-feature has shipped.

**Acceptance Scenarios**:

1. **Given** all sub-features have shipped, **When** the reader opens any book, **Then** the Tools panel offers every tool
   of the inventory's "020" column that applies to the format, and nothing marked "Left out (final)".
2. **Given** a mark is made on the phone, **When** it is shown in the phone's Notes list, **Then** it looks and is listed
   like the same kind of mark on the computer.

### Edge Cases

- A sub-feature whose device trial and fallback both fail is moved to a later spec; its tool is not listed and the other
  sub-features are not held back.

## Requirements *(mandatory)*

### Functional Requirements (shared by every sub-feature)

- **FR-010**: Marks made on the phone MUST be the same kind of marks as on the computer (same look, same Notes list entry),
  so that the two apps show the same thing for the same data.
- **FR-012**: Marks made with phone tools MUST be kept in the phone app only: they MUST NOT be written into the PDF (or any
  book) file, and the phone offers no export of a PDF with marks (Clarification Q2 = A).
- **FR-014**: No tool may change the user's book file; TXT edits are kept as the app's own copy (020-9).
- **FR-015**: All tool names, reasons and messages MUST be available in English and Vietnamese like the rest of the app.
- **FR-016**: Every tool control MUST be at least 44 × 44 pt, have an accessible name, and announce its active state.
- **FR-017**: The computer app's tools and behaviour MUST stay unchanged by every sub-feature. One exception, decided on
  2026-12-06: 020-6 also brings the computer's Read Aloud to PDF, TXT and Markdown (020-6 FR-019g); its EPUB behaviour
  is unchanged.
  A second exception, decided on 2026-12-06: 020-7 FR-018h fixes the computer's Translate if a running translation
  holds the reader up there (SC-009b), and lets a model download there go on when the panel is closed, with a
  "model ready" message (020-7 FR-018i); what Translate does and shows otherwise stays the same.
- **FR-022**: The phone MUST NOT offer Hand, File Attachment, Snapshot, Export PDF with annotations or Relink, in the
  Tools panel or anywhere else in the phone reader. This is a final decision for the phone, not a later phase (Snapshot:
  the phone's screenshot covers it; its FR-020 is withdrawn).
- **FR-023**: Four tools MUST be proven on a real mid-range Android phone before their full version is committed to. If a
  trial fails, the tool MUST ship with its fallback below; only if the fallback also fails is the tool moved to a later
  spec (and removed from the Tools panel), without holding back the other tools:

  | Tool (sub-feature) | Trial passes when | Fallback |
  |---|---|---|
  | Translate (020-7) | the computer's model runs on the phone and meets SC-009 without the app being closed for lack of memory | an on-device translation engine of the phone; still nothing leaves the phone; its own language list |
  | Typewriter (020-4) | typing, deleting and Vietnamese diacritics with the phone's common keyboards (Gboard, Samsung Keyboard) give exactly the typed text | a plain text field for the note's text (no in-place editing on the page); the box style of FR-007a still applies |
  | Read Aloud (020-6) | the spoken sentence can be marked on the page as it is read | reading aloud without marking the sentence; the page still follows the reading |
  | Search / Word count (020-5) | the phone's database can hold a full-text index | none: the full-text index (FTS5) is REQUIRED and part of the phone build (decision 2026-12-04); a failed trial is a build defect to fix, not a reason to ship without it |

The other requirements live in the sub-feature that owns them (see the table above).

### Key Entities

- **Mark**: an existing highlight / underline / drawing / shape / typewriter note / bookmark of a book, shared with the
  computer's Notes list model.
- **Sub-feature trial result**: for 020-4 … 020-7, passed / fallback used / moved to a later spec, with its date.

## Success Criteria *(mandatory)*

### Measurable Outcomes (shared)

- **SC-005**: 100 % of marks made on the phone are present, in the same place, after closing and reopening the book.
- **SC-007**: No change in the computer app: its tool checks pass unchanged after each sub-feature.
- **SC-011**: Each of the four FR-023 trials has a recorded result (passed, fallback used, or moved to a later spec)
  before its tool is released.

The per-tool criteria (SC-001 – SC-004, SC-006, SC-008 – SC-010 and the new SC-2xx … SC-8xx) live in the sub-features.

## Assumptions

- The entry point is one "Tools" control in the phone reader's bottom bar opening a bottom sheet (020-1); frequent text
  marks stay in the selection bar.
- "Select" is the phone's normal reading mode; Reading settings stay in the Appearance sheet ("Aa").
- File Attachment is left out for good (FR-022). Opening the files already embedded in a PDF (the computer's Attachments
  sidebar) is out of scope for 020.
- Phone books are app-owned copies (spec 008); the user's original file is never written by the phone.
- The phone reuses the computer's mark kinds, so the Notes list, history (undo / redo) and look are shared.
- Tool options are kept on the phone only; they are not synchronised with the computer.
- Work follows the existing phone reader structure of spec 019 (one reading surface, one chrome store, Back per layer).
- The trials of FR-023 come first in their sub-feature's plan; results are recorded in that sub-feature.
- All sub-features stay on the `020-phone-reader-tools` work; a sub-feature may get its own git branch when it is built.
