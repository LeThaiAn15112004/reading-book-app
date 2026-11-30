# Feature Specification: Phone reader tools — the computer's reading tools on the phone

**Feature Branch**: `020-phone-reader-tools`

**Created**: 2026-11-30

**Status**: Draft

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
| 5 | | Read Aloud | Speak the book, the spoken text is marked | ✓ | | | | — | ✓ (Story 5) |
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
| 18 | Tools | Snapshot | Picture of a page region | ✓ | ✓ | ✓ | ✓ | — | ✓ (Story 5) |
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
  Typewriter), Squiggly / Replace / Insert, Read Aloud, Translate, Word count, Snapshot and TXT Edit. Stories keep their
  priorities as the build order, not as a scope cut.
- Q2: Do marks made on the phone reach the PDF file? → A: no; they stay in the phone app only, like every phone mark
  today. No "export PDF with marks" on the phone in this feature.
- Q: Does the phone Typewriter note need the computer's per-word text styling? → A: B — one style for the whole box
  (font, size, colour, bold / italic, alignment); a note styled per word on the computer is shown as it is and keeps
  that styling when its text is edited on the phone.
- Q: Which translation language pairs does the phone offer? → A: A — the computer's list; each pair's model is
  downloaded on first use after the reader agrees; English ↔ Vietnamese is the reference pair for SC-009.
- Q: Which book formats offer Read Aloud on the phone? → A: A — EPUB only, as on the computer.
- Q: Where does a Snapshot picture go? → A: C — a small sheet with Save to Photos, Share and Copy.
- Q: Do Search and Word count use a text index made ahead, or read the book each time? → A: B — the phone builds each
  book's text index in the background after import (as the computer does), used by both; books imported earlier are
  indexed the first time they are opened; until a book's index is ready, Search reads the book directly.

### Session 2026-12-01

- Q: Which computer tools are definitely left out on the phone? → A: File Attachment, Hand, Export PDF with
  annotations and Relink — final, not deferred: File Attachment and Export write into a PDF (ruled out by Q2), Hand is
  covered by one-finger panning, and Relink has no meaning for the phone's app-owned book copies.
- Q: What happens when a device trial shows a risky tool cannot meet this spec? → A: B — that tool ships with its
  agreed fallback (FR-023); only if the fallback also fails is the tool moved to a later spec.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open the tools from the reader (Priority: P1)

A reader on the phone wants a tool the computer has. In the reader's bottom bar there is one "Tools" control. It opens a
panel listing the tools available for this book's format, grouped like the computer's toolbar (Navigate, Mark text, Draw,
Tools), each with an icon and a name. Picking a tool makes it the active tool; the bottom bar shows which tool is active
and a one-tap way back to normal reading.

**Why this priority**: every other story is reached through this entry point; without it no tool can be used.

**Independent Test**: open an EPUB, a PDF, a TXT and a Markdown book; open Tools in each; the list shows exactly the tools
that format offers on the computer and that this feature brings to the phone; picking one shows it as active; "Done"
returns to normal reading.

**Acceptance Scenarios**:

1. **Given** a PDF is open, **When** the reader opens Tools, **Then** the panel lists the Navigate, Mark text and Draw
   tools available for PDF, grouped and labelled, each at least 44 × 44 pt.
2. **Given** an EPUB is open, **When** the reader opens Tools, **Then** no PDF-only tool (Pen, Shape, Eraser, Typewriter)
   is shown.
3. **Given** a tool is active, **When** the reader taps the active-tool chip or "Done", **Then** the reader is back in
   normal reading (select mode) and page turning by swipe / edge tap works again.
4. **Given** the Tools panel is open, **When** the reader presses Android Back, **Then** the panel closes and the book
   stays open.
5. **Given** a tool is active, **When** the reader leaves the book and opens it again, **Then** the reader is in normal
   reading (the active tool is not remembered across openings).
6. **Given** any book is open, **Then** the Tools panel never lists Hand, File Attachment, Export PDF with annotations
   or Relink.

---

### User Story 2 - Search in the book (Priority: P1)

The reader looks for a word or phrase in the open book, sees the matches with a bit of surrounding text and their
chapter / page, and jumps to one; the match is shown highlighted on the page, and next / previous moves through the
matches.

**Why this priority**: the most-used reading aid that the phone lacks; it does not change the book or any mark.

**Independent Test**: in an EPUB, a PDF, a TXT and a Markdown book, search a word known to appear several times; every
match is listed; tapping one opens its page with the match visible; next / previous go through all of them.

**Acceptance Scenarios**:

1. **Given** a book is open, **When** the reader searches a word that appears 12 times, **Then** 12 results are listed,
   each with surrounding text and its chapter or page.
2. **Given** results are listed, **When** the reader taps one, **Then** the reader shows that place with the match
   visibly marked, and the search can be reopened with the same results.
3. **Given** a search with no match, **Then** the panel says so and keeps the query for editing.
4. **Given** the keyboard is open for the query, **Then** the query field and the first results stay visible above it.

---

### User Story 3 - Draw and annotate on a PDF page (Priority: P2)

On a PDF, the reader draws freehand with a Pen, erases strokes with the Eraser, adds a rectangle / ellipse / line / arrow
with Shape, and places a Typewriter note (a text box on the page). While a drawing tool is active, a finger draws on the
page instead of turning or scrolling it; two fingers still pan and zoom. Each drawing can be undone / redone, appears in
the Notes list, and is kept with the book like every other mark.

**Why this priority**: the largest group of computer tools missing on the phone, and the one people expect from a PDF app
on a touch screen; it comes after Search because it needs the gesture rules to change while a tool is active.

**Independent Test**: on a PDF, draw two strokes, erase one, add an arrow and a typewriter note, undo and redo once; close
and reopen the book: the remaining marks are where they were; the PDF file itself is unchanged (Clarification
Q2 = A: marks made on the phone stay in the phone app).

**Acceptance Scenarios**:

1. **Given** Pen is active, **When** the reader drags one finger on the page, **Then** a stroke follows the finger with no
   visible lag and the page does not turn or scroll.
2. **Given** Pen is active, **When** the reader uses two fingers, **Then** the page pans / zooms and no stroke is drawn.
3. **Given** the Eraser is active, **When** the reader taps or drags over a stroke, **Then** that stroke is removed and
   the removal can be undone.
4. **Given** Shape is active with "arrow" chosen, **When** the reader drags on the page, **Then** an arrow is drawn from
   the start to the end point.
5. **Given** Typewriter is active, **When** the reader taps the page, **Then** a text box opens there with the on-screen
   keyboard, the box stays visible above the keyboard, and the typed text is kept when the box is closed.
6. **Given** a stroke, shape or note was made, **When** the reader opens the Notes list, **Then** it is listed with its
   page and a tap jumps to it.
7. **Given** tool options (colour, thickness, shape kind), **When** the reader changes them, **Then** the next drawing uses
   them and they are remembered for the next time the tool is used.
8. **Given** a Typewriter note is selected, **When** the reader changes its font, size, colour, bold / italic or
   alignment, **Then** the whole box takes the new style.

---

### User Story 4 - More ways to mark text (Priority: P2)

Besides Highlight / Underline / Strikethrough, the reader can mark selected text with Squiggly, Replace (strike + note of
the replacement) and Insert (a caret + note of the inserted text), from the same selection bar, on every format where the
computer offers them.

**Why this priority**: small step that completes the "Mark text" group with the selection flow the phone already has.

**Independent Test**: select a sentence in an EPUB and a PDF; apply Squiggly, Replace and Insert; each appears on the page
and in the Notes list like on the computer.

**Acceptance Scenarios**:

1. **Given** text is selected, **When** the reader picks Squiggly, **Then** a wavy underline appears under the selection.
2. **Given** text is selected, **When** the reader picks Replace and types the replacement, **Then** the text is struck
   through and the replacement is kept as its note.
3. **Given** the selection bar is wider than the screen, **Then** the extra actions are reachable (scroll or "more")
   without hiding Copy.

---

### User Story 5 - Read Aloud, Translate, Word count, Snapshot (Priority: P3)

The reader listens to the book read aloud from the current place (play / pause / speed, follows the text), translates a
selected passage, sees the word count of the book or chapter, and saves a picture of a page region.

**Why this priority**: useful but each depends on what the phone itself offers (voices, translation, image saving); they
can follow once Stories 1–4 are in.

**Independent Test**: each tool can be checked alone on one book of a format that supports it.

**Acceptance Scenarios**:

1. **Given** an EPUB is open, **When** the reader starts Read Aloud, **Then** reading starts at the current place, the
   spoken sentence is marked (not under the FR-023 fallback), the page follows, and pause / resume / speed work from the bottom bar.
2. **Given** text is selected, **When** the reader picks Translate, **Then** a panel shows the translation with source and
   target languages, without leaving the page.
3. **Given** Snapshot is active, **When** the reader drags a region on a page, **Then** a small sheet offers Save to
   Photos, Share and Copy; Save to Photos asks for the phone's photo permission only at that moment, and a refusal keeps
   Share and Copy working.
4. **Given** Word count is picked, **Then** the book's and the current chapter's counts are shown.

Scope of this story (Clarification Q1 = C): all four tools ship in this feature, together with Search (Story 2) and TXT
Edit (Story 6). Translation runs on the phone itself, with the language model downloaded only after the reader asks
for it (see FR-018); Read Aloud uses the voices the phone provides.

5. **Given** Translate has never been used on this phone, **When** the reader picks it, **Then** the app says how large
   the download is and asks before downloading; declining leaves the tool disabled with the reason, and nothing is sent
   anywhere.
6. **Given** the phone has no voice for the book's language, **When** the reader opens Read Aloud, **Then** the tool says
   so and offers the phone's voice settings instead of failing silently.

---

### User Story 6 - Edit a TXT book (Priority: P3)

The reader edits the text of a TXT book on the phone, like the computer's Edit tool: changes are saved as the app's own
copy (the original file is never written), undo / redo work, and marks follow the edited text.

**Why this priority**: the computer's TXT editing is rarely needed on a small screen; it comes last.

**Independent Test**: open a TXT, switch to Edit, change a line, leave and reopen: the change is there; the original file
is unchanged.

**Acceptance Scenarios**:

1. **Given** Edit is active on a TXT, **When** the reader types, **Then** the text changes and is saved without a separate
   save step.
2. **Given** a mark covers words that are edited, **Then** the mark follows the computer's rule (an edit inside a mark
   removes it, one before it moves it).

---

### Edge Cases

- A tool needs something the phone does not offer (no system voice for the book's language, no translation available
  offline): the tool is listed but disabled with the reason, never silently missing or failing.
- A drawing tool is active and the reader swipes near the screen edge: the system Back gesture still works; drawing never
  starts from the system gesture area.
- The reader rotates the phone while drawing or with a Typewriter box open: the drawing is kept and the box stays at its
  place on the page.
- A book is in Scroll view while a drawing tool is active: one finger draws, two fingers scroll.
- Search in a very large book (1 000+ pages): results appear progressively, the panel stays usable, and the search can
  be stopped.
- The reader searches a book whose index is still being built: results come from reading the book directly (slower,
  progressive) and the panel does not wait for the index.
- The app is closed while a book is being indexed: indexing resumes later; a half-built index is never used.
- The reader opens Tools while text is selected: the selection is dropped first (one layer at a time, Back closes the
  innermost).
- A tool is active and the bars auto-hide: the active-tool chip stays visible so the reader knows touches draw.
- Low memory phone: a drawing session on a large PDF must not make the app reload the book.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The phone reader MUST offer one "Tools" entry in its bottom bar that opens a panel of the tools available for
  the open book's format, grouped and named like the computer's toolbar groups.
- **FR-002**: The panel MUST list only tools that both the format supports and the phone provides; a tool that the phone
  provides but cannot run right now MUST be shown disabled with a short reason.
- **FR-003**: Picking a tool MUST make it the active tool, show it in an always-visible chip while active (also when the
  bars hide), and offer a one-tap return to normal reading.
- **FR-004**: Every tool panel and option sheet MUST close on Android Back before the book does, innermost layer first.
- **FR-005**: The active tool MUST reset to normal reading when the book is closed or another book is opened.
- **FR-006**: Users MUST be able to search the open book (EPUB, PDF, TXT, Markdown), see each match with surrounding text
  and its chapter or page, jump to a match with it visibly marked, and move to the next / previous match.
- **FR-006a**: The phone MUST build a text index of each book in the background after it is imported, and for a book
  imported before this feature the first time it is opened; Search and Word count MUST use it. The indexing MUST wait
  while a book is opening (like the other background work) and MUST NOT block reading. Until a book's index is ready,
  Search MUST read the book directly and show results as they are found; Word count MUST say it is still counting.
- **FR-006b**: A book's index MUST be removed with the book, and MUST be rebuilt when a TXT book's text is edited.
- **FR-007**: On PDF, users MUST be able to draw with Pen, erase with Eraser, add Shapes (rectangle, ellipse, line, arrow)
  and place Typewriter notes, with colour / thickness / kind options remembered per tool.
- **FR-007a**: The phone Typewriter MUST style a note as a whole box (font, size, colour, bold / italic, alignment), not
  per word or per paragraph. A note that already has per-word or per-paragraph styling (made on the computer) MUST look
  the same on the phone, and editing its text on the phone MUST keep that styling; the phone MUST NOT offer to restyle
  part of it.
- **FR-008**: While a drawing tool is active, one finger MUST draw and MUST NOT turn, swipe or scroll the page; two fingers
  MUST pan and zoom; the system Back gesture MUST keep working.
- **FR-009**: Every drawing, shape and note MUST be undoable and redoable in the session, listed in the Notes list, and kept
  with the book across closing and reopening.
- **FR-010**: Marks made on the phone MUST be the same kind of marks as on the computer (same look, same Notes list entry),
  so that the two apps show the same thing for the same data.
- **FR-011**: The selection bar MUST offer Squiggly, Replace and Insert where the computer offers them, without hiding
  Copy or the existing actions.
- **FR-012**: Marks made with phone tools MUST be kept in the phone app only: they MUST NOT be written into the PDF (or any
  book) file, and the phone offers no export of a PDF with marks in this feature (Clarification Q2 = A).
- **FR-013**: Read Aloud, Translate, Word count, Snapshot and TXT Edit MUST ship in this feature (Clarification Q1 = C)
  and MUST behave as on the computer for the reader (same results), adapted to touch: controls in the bottom bar or a
  sheet, no keyboard shortcuts.
- **FR-018**: Translation MUST run on the phone itself: no book text is sent off the phone; a language model is
  downloaded only after the reader confirms a prompt that states its size, and can be removed again.
- **FR-018a**: The phone MUST offer the same translation language pairs as the computer; each pair's model is
  downloaded the first time that pair is used (after the FR-018 prompt), never ahead of time. Under the FR-023
  Translate fallback, the pairs are those the fallback engine offers on the phone, and the computer's list is no longer
  required.
- **FR-019**: Read Aloud MUST use the voices the phone provides; with no voice for the book's language the tool MUST say
  so and point to the phone's voice settings.
- **FR-019a**: Read Aloud MUST be offered for EPUB books only, as on the computer; it MUST NOT appear in the Tools panel
  of a PDF, TXT or Markdown book.
- **FR-020**: After a Snapshot, the phone MUST offer one sheet with Save to Photos (the phone's photo library), Share
  (the system share sheet) and Copy (the clipboard). The photo permission MUST be asked only when Save to Photos is
  chosen; if it is refused, the sheet says so and Share / Copy still work.
- **FR-021**: TXT Edit MUST save edits as the app's own copy with the same rules as the computer (marks follow or are
  removed by the edit, undo / redo), and MUST NOT write the original file.
- **FR-014**: No tool may change the user's book file except as the computer already allows; TXT edits are kept as the
  app's own copy.
- **FR-015**: All tool names, reasons and messages MUST be available in English and Vietnamese like the rest of the app.
- **FR-016**: Every tool control MUST be at least 44 × 44 pt, have an accessible name, and announce its active state.
- **FR-017**: The computer app's tools and behaviour MUST stay unchanged by this feature.
- **FR-022**: The phone MUST NOT offer Hand, File Attachment, Export PDF with annotations or Relink, in the Tools panel
  or anywhere else in the phone reader. This is a final decision for the phone, not a later phase.
- **FR-023**: Four tools MUST be proven on a real mid-range Android phone before their full version is committed to. If a
  trial fails, the tool MUST ship with its fallback below; only if the fallback also fails is the tool moved to a later
  spec (and removed from the Tools panel), without holding back the other tools:

  | Tool | Trial passes when | Fallback |
  |---|---|---|
  | Translate | the computer's model runs on the phone and meets SC-009 without the app being closed for lack of memory | an on-device translation engine of the phone; still nothing leaves the phone; its own language list |
  | Typewriter | typing, deleting and Vietnamese diacritics with the phone's common keyboards (Gboard, Samsung Keyboard) give exactly the typed text | a plain text field for the note's text (no in-place editing on the page); the box style of FR-007a still applies |
  | Read Aloud | the spoken sentence can be marked on the page as it is read | reading aloud without marking the sentence; the page still follows the reading |
  | Search / Word count | the phone's database can hold a full-text index | searching the stored book text without a full-text index: slower, with visible progress; SC-003 is then measured on a 100-page book |

### Key Entities

- **Tool**: a reading action the reader can make active (name, group, icon, formats it applies to, whether the phone
  provides it, why it is disabled when it is).
- **Active tool state**: which tool is active in the open book (one at a time, resets when the book closes).
- **Tool options**: per-tool choices the reader sets (colour, thickness, shape kind, typewriter text style), remembered on
  the phone.
- **Mark**: an existing highlight / underline / drawing / shape / typewriter note / bookmark of a book, shared with the
  computer's Notes list model.
- **Search result**: a match in the book with its place, surrounding text and chapter / page.
- **Book text index**: the searchable text of one book on the phone (state: not built / building / ready), used by
  Search and Word count, removed with the book.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A reader reaches any included tool from the open book in at most 2 taps.
- **SC-002**: For each format, the phone's Tools panel lists every included tool the computer offers for that format;
  zero tools are shown for a format that does not support them.
- **SC-003**: A search for a word in a 300-page book lists its first results within 2 seconds, and jumping to a result shows
  the match within 1 second.
- **SC-004**: While drawing with a finger, the stroke stays under the finger with no visible delay (it keeps up with a
  normal handwriting speed), and in 20 drawing attempts no page is turned or scrolled by mistake.
- **SC-005**: 100 % of marks made on the phone are present, in the same place, after closing and reopening the book.
- **SC-006**: Android Back closes the innermost open tool layer first in 100 % of tested layers (Tools panel, tool options,
  typewriter box, search panel).
- **SC-007**: No change in the computer app: its tool checks pass unchanged.
- **SC-011**: Each of the four FR-023 trials has a recorded result (passed, fallback used, or moved to a later spec)
  before its tool is released.
- **SC-008**: Read Aloud starts speaking within 2 seconds of pressing play on a phone that has a voice for the book's
  language.
- **SC-009**: With the English ↔ Vietnamese model already on the phone, a selected passage of up to 500 characters is
  translated within 5 seconds, with the phone offline (reference pair; the other pairs are checked to work, not timed).
- **SC-010**: After editing a TXT book on the phone, the original file is byte-identical and 100 % of edits are present
  after reopening the book.

## Assumptions

- The entry point is one "Tools" control in the phone reader's bottom bar opening a bottom sheet (phone pattern), not a
  copy of the computer's horizontal toolbar; frequent text marks stay in the selection bar as today.
- "Select" is the phone's normal reading mode; "Hand" is not needed as a separate tool because one finger already pans in
  normal reading; both are not listed in the Tools panel.
- Reading settings stay in the existing Appearance sheet ("Aa"); they are not duplicated in Tools.
- File Attachment (create / move / delete files inside a PDF) is left out of the phone for good (FR-022). Opening the
  files already embedded in a PDF (the computer's Attachments sidebar) is out of scope for this feature.
- Phone books are app-owned copies (spec 008); the user's original file is never written by the phone.
- The phone reuses the computer's mark kinds, so the Notes list, history (undo / redo) and look are shared.
- Tool options are kept on the phone only; they are not synchronised with the computer.
- Work follows the existing phone reader structure of spec 019 (one reading surface, one chrome store, Back per layer).
- The trials of FR-023 come first in the plan, before the tools that depend on them are built; their results are
  recorded with the feature.
