# Feature Specification: 020-5 — Search in the book and Word count

**Feature Branch**: `020-phone-reader-tools` (sub-feature 020-5)

**Parent**: [020 Phone reader tools](../spec.md) — shared rules FR-014 – FR-017 and the FR-023 trial apply.

**Created**: 2026-12-01

**Status**: Draft

**Depends on**: 020-1 (Tools panel).

**Device trial first (FR-023)**: the phone's database must hold a full-text index. If not: Search reads the stored book
text without such an index — slower, with visible progress — and SC-003 is measured on a 100-page book.

**Input**: split of 020, Story 2 + Word count; clarification 2026-11-30 (background text index).

## Clarifications

### Session 2026-12-03

- Q: Which text does "the total number of words that can be shown on screen" cover? → A: A — every word the reader
  actually sees in the book (all chapters), never markup, metadata, hidden content or image descriptions; shown for the
  whole book and for the current chapter.
- Q: In a book with several languages, how is each passage's language decided (to pick how its words are split)? →
  A: A — the language the book declares for that passage (EPUB `xml:lang` / `lang`, PDF `/Lang`); else the book's own
  language; else, or when the passage is written in another script, the language recognised from the text itself.
- Q: Does the computer switch to the new word rule too? → A: A — one shared rule on both hosts; the computer's "Words"
  figure changes to it (character and line figures unchanged), so the same book gives the same count everywhere.
- Q: How accurate must word splitting be for Vietnamese / Chinese / Japanese / Thai? → A: A — within 5 % of a
  hand-split reference passage of at least 1 000 words, per language (Vietnamese, English, Chinese, Japanese, Thai).
- Q: Do numbers, stand-alone punctuation, symbols, emoji, hyphenated words and URLs count as words? → A: A — a number
  is one word ("2026", "3,5"); stand-alone punctuation, symbols and emoji are not words; a hyphenated or apostrophe form
  is one word ("well-known", "don't"); a URL or e-mail address is one word.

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

**Independent Test**: open a book on the computer and on the phone; both show the same counts, counted as words (not
syllables) in each of the book's languages.

**Acceptance Scenarios**:

1. **Given** Word count is picked, **Then** the book's and the current chapter's counts are shown.
2. **Given** the book's index is not ready yet, **Then** Word count says it is still counting and updates when ready.

### Edge Cases

- Search in a very large book (1 000+ pages): results appear progressively, the panel stays usable, and the search can
  be stopped.
- The reader searches a book whose index is still being built: results come from reading the book directly (slower,
  progressive) and the panel does not wait for the index.
- A passage mixes languages (a Vietnamese chapter quoting English, Chinese characters inside Vietnamese text): each run
  is counted with its own language's rule.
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
- **FR-006c**: Word count MUST show the book's and the current chapter's word counts. The phone and the computer MUST
  count with ONE shared rule (FR-006d – FR-006f): the computer's Word count "Words" figure moves to that rule too (its
  character and line figures are unchanged), so the same book gives the same count on both.
- **FR-006d**: Word count MUST count only the text the reader sees when the book is displayed: markup, metadata (title
  page data, manifest, navigation files), hidden content and image descriptions (alt text) MUST NOT be counted.
- **FR-006e**: Words MUST be counted per language, as words, never as syllables: Vietnamese syllables that form one
  word count as one word ("học sinh" = 1), languages written without spaces (Chinese, Japanese, Thai, Lao, Khmer,
  Burmese) are split into words, languages written with spaces are split at them. Each passage's language is, in order:
  the language the book declares for that passage; else the book's own language; else (and for a run of text in a
  different script than that language) the language recognised from the text itself.
- **FR-006f**: A number MUST count as one word ("2026", "3,5"); stand-alone punctuation, symbols and emoji MUST NOT
  count; a hyphenated or apostrophe form MUST count as one word ("well-known", "don't"); a URL or e-mail address MUST
  count as one word.

### Key Entities

- **Search result**: a match in the book with its place, surrounding text and chapter / page.
- **Book text index**: the searchable text of one book on the phone (state: not built / building / ready), used by
  Search and Word count, removed with the book.
- **Word**: the counting unit of Word count — a word of its passage's language (FR-006e), a number, a hyphenated /
  apostrophe form, a URL or an e-mail address (FR-006f); never a syllable, a punctuation mark, a symbol or an emoji.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-003**: A search for a word in a 300-page book lists its first results within 2 seconds, and jumping to a result
  shows the match within 1 second (100-page book under the FR-023 fallback).
- **SC-501**: For 5 reference books, the phone's word counts equal the computer's.
- **SC-502**: For each of Vietnamese, English, Chinese, Japanese and Thai, the word count of a reference passage of at
  least 1 000 words split by hand differs from the hand count by at most 5 %; a Vietnamese passage is never counted by
  syllables (a compound word such as "học sinh" counts once).

## Assumptions

- The trial result is recorded with the feature (parent SC-011).
- Word splitting and language recognition run on the device, without a network, on both hosts.
- Books already counted on the computer under the old space-split rule are recounted with the new rule; no figure
  under the old rule is kept.
