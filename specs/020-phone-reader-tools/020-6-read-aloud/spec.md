# Feature Specification: 020-6 — Read Aloud (every text format)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-6)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Implemented — closed 2026-12-08 (accepted by the user)

**Depends on**: 020-1 (Tools panel).

**Device trial first (FR-023)**: the spoken sentence must be markable on the page as it is read. If not: Read Aloud
reads without marking the sentence; the page still follows the reading.

**Trial result (FR-023, quickstart T1, EPUB)**: passed — the spoken sentence is marked; no fallback
(`PHONE_READ_ALOUD_MARK_SENTENCE` stays `true`). Reported 2026-12-08. Phone, Android version and mark delay: not
recorded.

**Final result (T039, T053, T054)**: accepted by the user on 2026-12-08 — the device passes (PDF Page / Scroll, TXT,
Markdown) and the computer's hand checks D1 – D6 passed; Read Aloud is closed.

**Input**: split of 020, Story 5 (Read Aloud); clarification 2026-11-30 (EPUB only), superseded on 2026-12-06: every
text format (EPUB, PDF, TXT, Markdown) on the phone AND on the computer.

## Clarifications

### Session 2026-12-04

- Q: Does the phone keep the computer's Read Aloud options (two modes "read what is visible" / "read on from here", a
  volume slider)? → A: B — one mode only: read on continuously from the current place; speed with the computer's steps
  (0.75× · 1× · 1.25× · 1.5× · 2×); no volume control in the app (the phone's own volume keys).
- Q: What happens when the phone has no voice for the book's language? → A: B — Read Aloud does not start by itself; it
  says so and offers two choices: open the phone's voice settings, or read with the phone's default voice anyway.
- Q: Are pause / speed always on screen while reading, given the phone's bars auto-hide after 4 s? → A: A — while Read
  Aloud is on, a small read-aloud strip (play/pause · speed · ✕ stop) stays visible just above the bottom edge and never
  auto-hides; the other bars keep auto-hiding as before.
- Q: Can the reader use other tools while listening, or does picking another tool stop Read Aloud? → A: A — Read Aloud
  runs alongside and is not the active tool: selecting text, marking and every other tool keep working, and the strip
  stays.
- Q: What does the system media notification show, and do headset / Bluetooth buttons control Read Aloud? → A: A — book
  title, cover and current chapter; play/pause and ✕ stop; the headset / Bluetooth play-pause button toggles reading; no
  sentence or chapter skip buttons.
- Q: Does a short sound of another app (a message chime, a navigation prompt) stop Read Aloud for good? → A: No — a
  short sound that only asks others to lower their volume pauses reading and reading resumes by itself when the sound
  ends; a phone call or another app's music / video pauses it without resuming.

### Session 2026-12-06

- Q: Which formats offer Read Aloud? → A: every text format — EPUB, PDF, TXT and Markdown — on the phone AND on the
  computer (the 2026-11-30 "EPUB only" answer is withdrawn). The computer's Read Aloud keeps its menu, its two modes,
  speed and volume, and gains the three formats; this is the one exception to parent FR-017 that this sub-feature makes.
- Q (defaults taken while planning, research R15 – R21): what does Read Aloud read where a format has no chapters or no
  text? → A: a PDF reads page after page in the order of its text layer; a PDF page with no text (a scan) is skipped
  like an empty EPUB chapter, and a PDF with no text at all says "Nothing to read here". TXT and Markdown read in
  blocks of whole paragraphs (a Markdown heading always starts a new block). On the computer, editing a TXT book's text
  while Read Aloud is on stops it.

### Session 2026-12-08 (device check of increments A – D)

- Q: What does the phone's media notification hold? → A: it sits in the notification list (and on the lock screen) with
  three buttons: speed (cycles 0.75× → 1× → 1.25× → 1.5× → 2×; its icon shows the current speed, and the strip and the
  remembered speed follow it), play / pause, and ■ stop. ■ stop, or swiping the notification away, removes it and ends
  Read Aloud. This replaces the 2026-12-04 answer's "play/pause and ✕ stop".
- Device findings: a page turned by hand while reading is stable; a phone call pauses as specified. Leaving with Home or
  locking the screen read only to the end of the page and stopped — the notification never appeared, so the media
  service never went to the foreground and Android stopped it. Fixed with the notification.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Listen to the book (Priority: P1)

On a book in any text format (EPUB, PDF, TXT, Markdown), the reader starts Read Aloud; the phone reads from the current place with one of its own voices, the spoken
sentence is marked, the page follows, and pause / resume / speed / stop are on a read-aloud strip that stays on screen.

**Why this priority**: the only story of this sub-feature.

**Independent Test**: open an EPUB in a language the phone has a voice for; start Read Aloud mid-chapter; it starts at the
current place, follows across a page turn and a chapter end, pauses and resumes at the same word. Repeat on a PDF (across
a page end), a TXT and a Markdown book.

**Acceptance Scenarios**:

1. **Given** a book in a text format (EPUB, PDF, TXT or Markdown) is open, **When** the reader starts Read Aloud, **Then** reading starts at the current place, the
   spoken sentence is marked (not under the FR-023 fallback), the page follows, and pause / resume / speed / stop work
   from the read-aloud strip, which stays visible while the reading bars hide.
2. **Given** the phone has no voice for the book's language, **When** the reader starts Read Aloud, **Then** nothing is
   spoken yet; the tool says which language has no voice and offers "Open voice settings" (the phone's text-to-speech
   settings) and "Read with the default voice"; only the second choice starts reading, in the phone's default voice.
3. **Given** Read Aloud is playing, **When** the reader turns the page by hand, **Then** reading continues from the new
   page's first sentence.
4. **Given** Read Aloud is playing, **When** the app goes to the background or the screen locks, **Then** reading
   keeps playing, with a system media notification showing the book's title, cover and current chapter, whose speed,
   play / pause and ■ stop buttons work, and the headset's play / pause button pauses and resumes it.
5. **Given** a PDF, TXT or Markdown book is open on the computer, **When** the reader opens the toolbar's Read Aloud
   menu and picks either mode, **Then** it reads as it does for an EPUB: the spoken sentence is marked, the page follows,
   and speed, volume, pause and stop work as before.

### Edge Cases

- A PDF page with no text (a scanned page, an image): it is skipped; a PDF with no text anywhere: "Nothing to read here",
  nothing is spoken.
- A PDF in two columns or with text boxes: the sentences are read in the order of the page's text layer (the order the
  search and the selection use); no reading-order repair.
- A Markdown book with no headings, or a TXT book: read in blocks of whole paragraphs; the page follows the sentence.
- Code blocks and tables of a Markdown book are read as their text, like any paragraph.
- The computer, a TXT book: an edit of the text while Read Aloud is on stops it ("Reading aloud stopped").
- A phone call or another app's music / video starts: reading pauses and does not resume by itself.
- A short sound of another app (a message chime, a navigation prompt): reading pauses for the sound and resumes by itself
  right after it, unless the reader paused or stopped meanwhile.
- The text is laid out again while reading (font size, margins, rotation): reading goes on; the next sentence is marked
  and brought back into view.
- The book is closed while reading: reading stops.
- The reader picks a Mark text tool or selects text while listening: reading goes on, the mark is made as usual, the
  read-aloud strip and the active-tool chip are both shown.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-019**: Read Aloud MUST use the voices the phone provides; with no voice for the book's language it MUST NOT start
  speaking by itself: it MUST say so and offer both "Open voice settings" (the phone's text-to-speech settings) and "Read
  with the default voice". A voice for the same language in another region counts as a voice (as on the computer).
- **FR-019a**: Read Aloud MUST be offered for every text format — EPUB, PDF, TXT and Markdown — on the phone (Tools
  panel) and on the computer (toolbar). It reads the book's text in reading order: the EPUB's chapters, the PDF's pages
  (in the order of each page's text layer, pages without text skipped), and the TXT / Markdown text from top to bottom.
  The spoken sentence's language follows the language rule of spec 020-5 (the passage's declared language, then the
  book's, then the language recognised from the text). An audiobook is not a text format and has no Read Aloud.
- **FR-019g**: On the computer, Read Aloud on a PDF, TXT or Markdown book MUST behave as it does on an EPUB today: the
  same menu, both modes ("read what is visible" / "read on from here"), speed and volume, the spoken sentence marked and
  the page following it. Nothing else on the computer changes (parent FR-017). Editing a TXT book's text while it reads
  stops Read Aloud.
- **FR-019b**: While Read Aloud is on (playing or paused), a read-aloud strip with play / pause, speed and ✕ stop MUST stay
  visible just above the bottom edge of the page and MUST NOT auto-hide; the reader's other bars keep their usual
  auto-hide, and the strip never covers the text being marked. ✕ (or closing the book) ends Read Aloud and removes the
  strip. Reading MUST stop when the book is closed and pause when other audio takes over (a call or another app's
  music / video: no automatic resume; a short sound that only asks for lower volume: resume by itself after it).
- **FR-019c**: Read Aloud on the phone MUST have ONE mode: it reads on continuously from the current place through the
  following pages and chapters until paused, stopped or the end of the book. The computer's "read what is visible" mode
  is not offered on the phone.
- **FR-019d**: Speed MUST offer exactly the computer's steps — 0.75×, 1×, 1.25×, 1.5×, 2× — and the chosen speed MUST be
  remembered for the next time. The phone shows no volume control; loudness follows the phone's own volume keys.
- **FR-019e**: Read Aloud MUST NOT be the reader's active tool (020-1): starting it leaves the active tool as it is, and
  picking, using or clearing any tool — or selecting text — MUST NOT stop or pause the reading.
- **FR-019f**: While Read Aloud is on, the phone MUST show a system media notification (also on the lock screen) with the
  book's title, cover and current chapter and three buttons: speed (the next step of FR-019d, its icon showing the
  current speed; the strip and the remembered speed follow it), play / pause, and a ■ stop button that ends Read Aloud
  like the strip's ✕. Swiping the notification away also ends Read Aloud (Android lets a media notification be swiped
  away only while paused). A headset or Bluetooth play / pause button MUST pause and resume reading. There are no
  previous / next sentence or chapter buttons. The notification disappears when Read Aloud ends.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-008**: Read Aloud starts speaking within 2 seconds of pressing play on a phone that has a voice for the book's
  language, in every text format.
- **SC-009**: On each of the four formats, on both hosts, a 10-minute listening run reads every sentence once, in order,
  with the spoken sentence marked (unless the FR-023 fallback is in force on the phone) and on screen.

## Assumptions

- Keeps playing in the background with a media notification (FR-019f), as reading apps usually do on Android.
- The trial result is recorded with the feature (parent SC-011).
