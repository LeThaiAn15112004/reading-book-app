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

### Session 2026-12-04

- Q: For languages written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Burmese), how does Search match the
  typed text, and does the computer follow? → A: C — by default the text is found anywhere (even mid-word); with
  "Whole words" on, a match must sit on word boundaries of the shared word rule; one matching rule on both hosts.
- Q: Which different forms of the same text does Search treat as equal, in every language? → A: B — the computer's
  three options (Match case, Match diacritics, Whole words; all off by default, so "hoc sinh" finds "học sinh"); always
  equal: composed / decomposed accents, full-width / half-width forms, compatibility ligatures ("ﬁ" = "fi"); hiragana
  and katakana stay different, as do simplified and traditional Chinese.
- Q: When a passage's language cannot be decided, or there is no word splitter for it, how is it counted? → A: A —
  by its script: spaced scripts split at spaces; Han → Chinese splitter (Japanese splitter when the run has kana); Thai /
  Lao / Khmer / Burmese → that script's splitter; no splitter at all → each character is one word.
- Q: For a book in several languages, does Word count show only totals or also a count per language? → A: B — totals
  always; when the book has two or more languages, an expandable per-language breakdown for the book and the chapter.
- Q: With "Whole words" on, does a Vietnamese syllable find the compound word it belongs to ("học" → "học sinh")? →
  A: B — yes for Vietnamese: syllable boundaries (spaces) also count as boundaries; for Chinese / Japanese / Thai only
  whole words of the splitter match ("学" does not match inside "学生").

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
2. **Given** a Vietnamese book quoting English, **When** the reader expands the breakdown, **Then** Vietnamese and
   English counts are listed for the book and the chapter, and each pair adds up to its total.
3. **Given** the book's index is not ready yet, **Then** Word count says it is still counting and updates when ready.

### Edge Cases

- Search in a very large book (1 000+ pages): results appear progressively, the panel stays usable, and the search can
  be stopped.
- The reader searches a book whose index is still being built: results come from reading the book directly (slower,
  progressive) and the panel does not wait for the index.
- A passage's language cannot be recognised (too short, Han characters that may be Chinese or Japanese) or has no
  word splitter: it is counted by its script (FR-006e fallback), the same way on both hosts.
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
- **FR-006c**: Word count MUST show the book's and the current chapter's word counts. When the book's counted text is in
  two or more languages, Word count MUST also offer an expandable breakdown of words per language (language name +
  count, for the book and for the current chapter; text counted by the script fallback is listed under its script); the
  per-language figures add up to the totals. A one-language book shows no breakdown. The phone and the computer MUST
  count with ONE shared rule (FR-006d – FR-006f): the computer's Word count "Words" figure moves to that rule too (its
  character and line figures are unchanged), so the same book gives the same count on both.
- **FR-006d**: Word count MUST count only the text the reader sees when the book is displayed: markup, metadata (title
  page data, manifest, navigation files), hidden content and image descriptions (alt text) MUST NOT be counted.
- **FR-006e**: Words MUST be counted per language, as words, never as syllables: Vietnamese syllables that form one
  word count as one word ("học sinh" = 1), languages written without spaces (Chinese, Japanese, Thai, Lao, Khmer,
  Burmese) are split into words, languages written with spaces are split at them. Each passage's language is, in order:
  the language the book declares for that passage; else the book's own language; else (and for a run of text in a
  different script than that language) the language recognised from the text itself.
  When that still gives no language, or no word splitter exists for it, the passage MUST be counted by its script:
  scripts written with spaces are split at them; Han characters use the Chinese splitter, or the Japanese one when the
  run contains kana; Thai, Lao, Khmer and Burmese use that script's splitter; a script with no splitter at all counts
  each character as one word. Both hosts MUST apply this fallback identically.
- **FR-006f**: A number MUST count as one word ("2026", "3,5"); stand-alone punctuation, symbols and emoji MUST NOT
  count; a hyphenated or apostrophe form MUST count as one word ("well-known", "don't"); a URL or e-mail address MUST
  count as one word.
- **FR-006g**: Search MUST find the typed text anywhere in the book's text by default, including inside a run of a
  language written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Burmese), so a word-splitting error never hides
  a match. With the "Whole words" option on, a match MUST start and end on word boundaries of the shared word rule
  (FR-006e – FR-006f); in Vietnamese text a syllable boundary (a space) also counts as a boundary, so "học" matches
  inside "học sinh" but not "họcx", while in Chinese, Japanese and Thai only whole words of the splitter match ("学"
  does not match inside "学生"). The phone and the computer MUST use this ONE matching rule (the computer's Search
  moves to it), so the same query in the same book lists the same matches on both.
- **FR-006h**: Search MUST offer the computer's three options on both hosts — Match case, Match diacritics, Whole words —
  all off by default (so "hoc sinh" finds "học sinh" and "Học"). Whatever the options, these forms MUST always be treated
  as the same text: composed and decomposed accents (Unicode normalization), full-width and half-width forms ("ＡＢＣ" =
  "ABC", "ｱ" = "ア") and compatibility ligatures ("ﬁ" = "fi"). Hiragana and katakana MUST stay different, and so MUST
  simplified and traditional Chinese characters. The match MUST be marked on the page over the book's original text.

### Key Entities

- **Search result**: a match in the book with its place, surrounding text and chapter / page.
- **Book text index**: the searchable text of one book on the phone (state: not built / building / ready), used by
  Search and Word count, removed with the book; holds word counts per chapter and per language.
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
- **SC-503**: In a Chinese, a Japanese and a Thai reference book, a search for a word that appears inside a sentence
  (no spaces around it) lists every occurrence found by a plain text scan of the book; the phone and the computer list
  the same matches for the same query, with "Whole words" off and on.
- **SC-504**: A reference book whose text mixes composed and decomposed Vietnamese accents and full-width / half-width
  Japanese and Latin forms: a query typed in either form lists every occurrence in both forms, on both hosts.
- **SC-505**: With "Whole words" on, "học" finds every "học sinh" in a Vietnamese reference book and no word that
  merely starts with "học" ("họcx"); "学" finds no "学生" in a Chinese reference book; same results on both hosts.

## Assumptions

- The trial result is recorded with the feature (parent SC-011).
- Word splitting and language recognition run on the device, without a network, on both hosts.
- Books already counted on the computer under the old space-split rule are recounted with the new rule; no figure
  under the old rule is kept.
