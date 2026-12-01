# Feature Specification: 020-1 — Tools entry on the phone reader

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-1)

**Parent**: [020 Phone reader tools](../spec.md) — the tool inventory, clarifications and shared rules (FR-010, FR-012,
FR-014 – FR-017, FR-022, FR-023) live there and apply here.

**Created**: 2026-12-01

**Status**: Implemented — device pass (quickstart.md steps 1–12, T029) not run yet

**Depends on**: nothing (first sub-feature; every tool of 020-3 … 020-9 is opened from here).

**Input**: User description: "tách 020 này thành các nhánh khác nhau … 020-1 020-2" — split of 020, Story 1.

## Clarifications

### Session 2026-12-01

- Q: When a Mark text tool (e.g. Highlight) is picked from the Tools panel, what does a finished text selection do? → A: It is marked at once with that tool's style and the current colour; the selection bar is not shown; the chip / "Done" turns the tool off.
- Q: While a Draw tool (Pen, Shape, Eraser) is active on a PDF, how does the reader turn the page? → A: One finger always draws; a two-finger swipe turns the page; the chip / "Done" turns the tool off and restores the normal one-finger swipe / edge tap.
- Q: Where does the active-tool chip sit? → A: Top centre — just under the top bar while the bars show, at the top of the screen (below the status bar) when they hide; it shows the tool's icon, its name and ✕.
- Q: What does a tap on a disabled tool in the Tools panel do? → A: The reason is always shown under the tool's name; when the phone can fix it (download a model, install a voice) the tap opens a short dialog with the reason and a "Fix it" action; when nothing can fix it the tap does nothing.
- Q: Does the Tools panel close once a tool is picked? → A: Yes, at once; tapping the tool's name on the chip opens that tool's options sheet (when it has options), the chip's ✕ turns the tool off. (In the answers above, "Done" means the chip's ✕.)
- Q: How is "at most 2 taps" counted, given the bars open hidden (spec 019)? → A: 2 taps while the bars show (Tools → tool); 3 when they are hidden (one tap shows them); scrolling the Tools panel to reach a tool is not a tap.
- Q: Where may a tool's controls be? → A: On the reader's bars, the active-tool chip or a sheet — anywhere touch reaches; never only through keyboard shortcuts.
- Q: How does the reader change a tool's settings (e.g. Highlight's colour) while using it? → A: Long-press the tool — its row in the Tools panel or the active-tool chip — to open its options sheet; Mark text tools have options (the colour, with the same hex picker as the selection bar), so the colour can be changed while the tool is active.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open the tools from the reader (Priority: P1)

A reader on the phone wants a tool the computer has. In the reader's bottom bar there is one "Tools" control. It opens a
panel listing the tools available for this book's format, grouped like the computer's toolbar (Navigate, Mark text, Draw,
Tools), each with an icon and a name. Picking a tool makes it the active tool; a small chip at the top centre of the screen shows which
tool is active and its ✕ is a one-tap way back to normal reading.

**Why this priority**: every tool sub-feature is reached through this entry point.

**Independent Test**: open an EPUB, a PDF, a TXT and a Markdown book; open Tools in each; the list shows exactly the tools
of the parent inventory's "020" column that this format supports and that have shipped; picking one shows it as active;
the panel closes at once; the chip's ✕ returns to normal reading. Until other sub-features ship, the panel can be tested with the tools already shipped
(an empty group is not shown).

**Acceptance Scenarios**:

1. **Given** a PDF is open, **When** the reader opens Tools, **Then** the panel lists the shipped Navigate, Mark text and
   Draw tools available for PDF, grouped and labelled, each at least 44 × 44 pt.
2. **Given** an EPUB is open, **When** the reader opens Tools, **Then** no PDF-only tool (Pen, Shape, Eraser, Typewriter)
   is shown.
3. **Given** a tool is active, **When** the reader taps the chip's ✕, **Then** the reader is back in
   normal reading (select mode) and page turning by swipe / edge tap works again.
4. **Given** the Tools panel is open, **When** the reader presses Android Back, **Then** the panel closes and the book
   stays open.
5. **Given** a tool is active, **When** the reader leaves the book and opens it again, **Then** the reader is in normal
   reading (the active tool is not remembered across openings).
6. **Given** any book is open, **Then** the Tools panel never lists Hand, File Attachment, Export PDF with annotations
   or Relink.
7. **Given** Highlight is the active tool, **When** the reader finishes selecting text, **Then** the text is highlighted
   at once in the current colour and no selection bar appears; selecting another passage highlights it too, until the
   reader taps the chip's ✕.
8. **Given** Pen is the active tool on a PDF in Page view, **When** the reader swipes with one finger, **Then** a stroke
   is drawn and the page does not turn; **When** the reader swipes with two fingers, **Then** the page turns and Pen
   stays active.
9. **Given** the Tools panel is open on a PDF, **When** the reader picks Pen, **Then** the panel closes at once and a
   one-finger stroke draws; **When** the reader then taps "Pen" on the chip, **Then** Pen's options sheet opens, and Back
   closes it with Pen still active.
10. **Given** Highlight is the active tool, **When** the reader long-presses the chip, **Then** Highlight's options sheet
    opens with the colour picker; **When** the reader picks a colour and presses Back, **Then** the sheet closes,
    Highlight stays active and the next selection is highlighted in the new colour.
11. **Given** the Tools panel is open, **When** the reader long-presses Underline, **Then** Underline becomes the active
    tool and its options sheet opens over the page (the Tools panel closes).

### Edge Cases

- A tool needs something the phone does not offer right now (no voice for the book's language, translation model not
  downloaded and the reader declined): the tool is listed but disabled with the reason, never silently missing; if the
  cause can be fixed, a tap offers "Fix it", and once fixed the tool becomes available without reopening the book.
- The reader opens Tools while text is selected: the selection is dropped first (one layer at a time, Back closes the
  innermost).
- A tool is active and the bars auto-hide: the active-tool chip stays visible at the top centre so the reader knows what
  a touch does; it never overlaps the selection bar on the left edge or the bottom gesture area.
- No tool of a group applies to the format: the group is not shown.
- A long-press on a tool that has no options: on its Tools panel row it picks the tool like a tap; on the chip nothing
  happens.
- A Draw tool is active and the reader pinches: two fingers moving apart / together zoom as usual; only a two-finger
  swipe in the page-turn direction turns the page.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The phone reader MUST offer one "Tools" entry in its bottom bar that opens a panel of the tools available for
  the open book's format, grouped and named like the computer's toolbar groups.
- **FR-002**: The panel MUST list only tools that both the format supports and the phone provides; a tool that the phone
  provides but cannot run right now MUST be shown disabled with a short reason under its name. When the phone can fix the
  cause (download a model, install a voice), tapping the tool MUST open a short dialog with the reason and a "Fix it"
  action (closed by Back like every layer); when nothing can fix it, tapping MUST do nothing.
- **FR-003**: Picking a tool MUST make it the active tool, show it in an always-visible chip at the top centre while
  active (under the top bar when the bars show, below the status bar when they hide; tool icon, name and ✕, at least
  44 × 44 pt to tap), and offer a one-tap return to normal reading through the chip's ✕.
- **FR-003c**: Picking a tool MUST close the Tools panel at once, so the tool is in use after 2 taps (Tools → tool) while the bars show (SC-001).
  A long-press on a tool — its row in the Tools panel or the active-tool chip — MUST open that tool's options sheet when
  the tool has options (a long-press on a panel row also makes that tool active); tapping the tool's name on the chip
  MUST do the same, so options never depend on a long-press alone. A tool without options: a long-press on its row
  picks it like a tap, on the chip it does nothing. The options sheet closes on Back like every layer and keeps the tool
  active; what it contains belongs to the tool's own sub-feature, except the Mark text tools' colour (FR-003d).
- **FR-003a**: While a Mark text tool is active, every finished text selection MUST be marked at once with that tool's
  style and the current colour, without showing the selection bar; with no tool active, a selection shows the selection
  bar as today.
- **FR-003d**: The Mark text tools' options sheet MUST offer the colour, with the same hex picker as the selection bar's
  colour button. The current colour is one value per book format on the phone: changing it in the options sheet or in
  the selection bar changes it for both, and the next mark uses it.
- **FR-003b**: While a Draw tool is active, a one-finger touch on the page MUST only draw (no page turn by swipe or edge
  tap); a two-finger swipe MUST turn the page without turning the tool off.
- **FR-004**: Every tool panel and option sheet MUST close on Android Back before the book does, innermost layer first.
- **FR-005**: The active tool MUST reset to normal reading when the book is closed or another book is opened.
- **FR-013**: Every phone tool MUST be usable by touch: its controls live on the reader's bars, the active-tool chip or a
  sheet, never only in keyboard shortcuts; results are the same as on the computer.

### Key Entities

- **Tool**: a reading action the reader can make active (name, group, icon, formats it applies to, whether the phone
  provides it, why it is disabled when it is).
- **Active tool state**: which tool is active in the open book (one at a time, resets when the book closes).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A reader reaches any shipped tool from the open book in at most 2 taps while the bars show (Tools → tool),
  3 when the bars are hidden (one tap shows them). Scrolling the Tools panel to reach a tool is not counted as a tap.
- **SC-002**: For each format, the Tools panel lists every shipped tool the computer offers for that format; zero tools
  are shown for a format that does not support them.
- **SC-006**: Android Back closes the innermost open tool layer first in 100 % of tested layers (Tools panel, tool options,
  and each tool's own panels).

## Assumptions

- The entry point is one "Tools" control in the bottom bar opening a bottom sheet, not a copy of the computer's toolbar;
  the frequent text marks stay in the selection bar (020-2).
- "Select" is the normal reading mode and is not listed; Reading settings stay in the Appearance sheet ("Aa").
- Follows spec 019's phone reader structure (one reading surface, one chrome store, Back per layer).
