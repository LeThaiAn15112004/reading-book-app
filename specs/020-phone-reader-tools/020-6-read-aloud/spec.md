# Feature Specification: 020-6 — Read Aloud (EPUB)

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-6)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel).

**Device trial first (FR-023)**: the spoken sentence must be markable on the page as it is read. If not: Read Aloud
reads without marking the sentence; the page still follows the reading.

**Input**: split of 020, Story 5 (Read Aloud); clarification 2026-11-30 (EPUB only).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Listen to the book (Priority: P1)

On an EPUB, the reader starts Read Aloud; the phone reads from the current place with one of its own voices, the spoken
sentence is marked, the page follows, and pause / resume / speed are in the bottom bar.

**Why this priority**: the only story of this sub-feature.

**Independent Test**: open an EPUB in a language the phone has a voice for; start Read Aloud mid-chapter; it starts at the
current place, follows across a page turn and a chapter end, pauses and resumes at the same word.

**Acceptance Scenarios**:

1. **Given** an EPUB is open, **When** the reader starts Read Aloud, **Then** reading starts at the current place, the
   spoken sentence is marked (not under the FR-023 fallback), the page follows, and pause / resume / speed work from the
   bottom bar.
2. **Given** the phone has no voice for the book's language, **When** the reader opens Read Aloud, **Then** the tool says
   so and offers the phone's voice settings instead of failing silently.
3. **Given** Read Aloud is playing, **When** the reader turns the page by hand, **Then** reading continues from the new
   page's first sentence.
4. **Given** Read Aloud is playing, **When** the app goes to the background or the screen locks, **Then** reading
   keeps playing, with a system media notification that can pause it.

### Edge Cases

- A PDF, TXT or Markdown book: Read Aloud is not in the Tools panel.
- A phone call or another app's audio starts: reading pauses and does not resume by itself.
- The book is closed while reading: reading stops.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-019**: Read Aloud MUST use the voices the phone provides; with no voice for the book's language the tool MUST say
  so and point to the phone's voice settings.
- **FR-019a**: Read Aloud MUST be offered for EPUB books only, as on the computer; it MUST NOT appear in the Tools panel
  of a PDF, TXT or Markdown book.
- **FR-019b**: Pause / resume / speed MUST be in the bottom bar while reading; reading MUST stop when the book is closed
  and pause when other audio takes over.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-008**: Read Aloud starts speaking within 2 seconds of pressing play on a phone that has a voice for the book's
  language.

## Assumptions

- Keeps playing in the background with a media notification, as reading apps usually do on Android.
- The trial result is recorded with the feature (parent SC-011).
