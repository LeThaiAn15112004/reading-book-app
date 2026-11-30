# Feature Specification: 020-5 — Search in the book and Word count

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-5)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel).

**Device trial first (FR-023)**: the phone's database must hold a full-text index. If not: Search reads the stored book
text without such an index — slower, with visible progress — and SC-003 is measured on a 100-page book.

**Input**: split of 020, Story 2 + Word count; clarification 2026-11-30 (background text index).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Search in the book (Priority: P1)

The reader looks for a word or phrase in the open book, sees the matches with a bit of surrounding text and their
chapter / page, and jumps to one; the match is shown highlighted on the page, and next / previous moves through the
matches.

**Why this priority**: the most-used reading aid the phone lacks; it does not change the book or any mark.

**Independent Test**: in an EPUB, a PDF, a TXT and a Markdown book, search a word known to appear several times; every
match is listed; tapping one opens its place with the match visible; next / previous go through all of them.

**Acceptance Scenarios**:

1. **Given** a book is open, **When** the reader searches a word that appears 12 times, **Then** 12 results are listed,
   each with surrounding text and its chapter or page.
2. **Given** results are listed, **When** the reader taps one, **Then** the reader shows that place with the match
   visibly marked, and the search can be reopened with the same results.
3. **Given** a search with no match, **Then** the panel says so and keeps the query for editing.
4. **Given** the keyboard is open for the query, **Then** the query field and the first results stay visible above it.

### User Story 2 - Word count (Priority: P2)

The reader sees the word count of the book and of the current chapter.

**Why this priority**: uses the same text index as Search; small once Search is in.

**Independent Test**: open a book whose counts are known from the computer; the phone shows the same counts.

**Acceptance Scenarios**:

1. **Given** Word count is picked, **Then** the book's and the current chapter's counts are shown.
2. **Given** the book's index is not ready yet, **Then** Word count says it is still counting and updates when ready.

### Edge Cases

- Search in a very large book (1 000+ pages): results appear progressively, the panel stays usable, and the search can
  be stopped.
- The reader searches a book whose index is still being built: results come from reading the book directly (slower,
  progressive) and the panel does not wait for the index.
- The app is closed while a book is being indexed: indexing resumes later; a half-built index is never used.
- A PDF without a text layer (scanned pages): Search says the book has no searchable text.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-006**: Users MUST be able to search the open book (EPUB, PDF, TXT, Markdown), see each match with surrounding text
  and its chapter or page, jump to a match with it visibly marked, and move to the next / previous match.
- **FR-006a**: The phone MUST build a text index of each book in the background after it is imported, and for a book
  imported before this feature the first time it is opened; Search and Word count MUST use it. The indexing MUST wait
  while a book is opening (like the other background work) and MUST NOT block reading. Until a book's index is ready,
  Search MUST read the book directly and show results as they are found; Word count MUST say it is still counting.
- **FR-006b**: A book's index MUST be removed with the book, and MUST be rebuilt when a TXT book's text is edited (020-9).
- **FR-006c**: Word count MUST show the book's and the current chapter's word counts, counted the same way as on the
  computer.

### Key Entities

- **Search result**: a match in the book with its place, surrounding text and chapter / page.
- **Book text index**: the searchable text of one book on the phone (state: not built / building / ready), used by
  Search and Word count, removed with the book.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-003**: A search for a word in a 300-page book lists its first results within 2 seconds, and jumping to a result
  shows the match within 1 second (100-page book under the FR-023 fallback).
- **SC-501**: For 5 reference books, the phone's word counts equal the computer's.

## Assumptions

- The trial result is recorded with the feature (parent SC-011).
