# Book text index, Search and Word count (spec 020-5)

Spec: `specs/020-phone-reader-tools/020-5-search-word-count/` (spec, research R1 – R14, contracts, quickstart).
This page is the map of the code; the decisions and their reasons are in `research.md`.

## One word rule (R2 – R5)

- `source/core/src/text/words/` — `wordSpans(paragraph, context)`, `countWords`, `wordBoundaries`,
  `WORD_RULE_VERSION`. A paragraph is split into runs of one script (`script-runs.ts`), each run gets a language
  (book language → passage `lang` → script default, R4), protected tokens (URL, e-mail, number) are one word, spaced
  scripts split at spaces / punctuation, unspaced scripts (CJK, Thai, Lao, Khmer, Myanmar) through `Intl.Segmenter`,
  Vietnamese compounds by the dictionary (R3). Any other script: one word per character.
- Only visible text is counted (R5): Markdown through `mdVisibleText` (no markup, link URL or image alt text), EPUB
  without navigation-only / hidden elements, PDF page text as pdf.js extracts it.
- Both hosts count with this rule, so the same book gives the same total on the computer and the phone (R13,
  `spike:wordcount:rule`).

## Matching (R6)

- `source/core/src/text/text-search.ts` — `parseTextSearchQuery`, `createTextMatcher` (Match case / Match diacritics /
  Whole words by `wordBoundaries`) over the ORIGINAL text, and `toTrigramMatchExpression` for the FTS candidates
  (`null` under 3 folded characters).
- `source/core/src/search/book-search.ts` — the search both hosts run: `collectBookSearchHits(query, source)` takes FTS
  candidates (or an ordered scan of the chunks, in windows), finds the exact matches, numbers them (book occurrence,
  occurrence in its chapter, chapter count), computes the word number (`word_start` + word spans) and the snippet;
  `orderBookSearchHits` (book order / bm25 relevance), `pageOfBookSearchHits`, `renumberBookSearchMatches` (the
  renderer's windowed scan). Tests: `source/core/tests/search/book-search.test.ts`.

## Storage (R7)

- Desktop migration `031_book_index_v2.sql`, Mobile migration `002_book_index.sql`: `book_chunks.part_index` +
  `word_langs` (JSON `{lang: words}`), contentless FTS5 `trigram` table `book_chunks_fts` (folded text, delete trigger),
  `book_index_state` (status `building | ready | no_text | unsupported`, `next_part`, `parts_total`, attempts,
  `skipped_json`, `rule_version`). FTS5 is required; its presence is the `app_meta` flag `book_index.fts`
  (`check:sqlite-fts`). The Mobile tests run on `node:sqlite` without FTS5 and take the ordered scan.
- Statements and codecs shared by both hosts: `source/core/src/db/book-index/` (`statements.ts`, `codec.ts`:
  `decodeBookIndexState`, `summarizeSkipped`). A book indexed under another `WORD_RULE_VERSION` is indexed again.

## The phone indexer (R8 – R11)

- `source/app/platforms/native/indexing/` — `book-indexer.ts` (runner around the pure core queue
  `app-models/book-index-queue.ts`), `book-text-source.ts` (ranged EPUB entries, pdf.js page by page, TXT / MD decoded
  in ranges), `book-index.worker.ts` (word rule + chunks in a Web Worker created per book), `count-part.ts`.
- Foreground only: it waits while a book opens, stops after the running part on background, resumes on `active`.
  One part = one chapter of at most 200 000 characters (a PDF page) committed in ONE host transaction; a part started
  twice without finishing is skipped (`failed_twice`), a PDF page over 2 000 000 characters at once (`too_large`).
  These bounds keep it within 64 MB by construction (R9).
- `memoryLow` (Android `onTrimMemory` in the `local-server` module → host `lifecycle` → `readmate:memory-low`): stops
  after the running part until the next `active` that follows a background; search says so (`index.state: 'paused'`).
- The open book goes first (`useBookIndexing` in `MobileReaderScreen`), then the book already begun, then the others by
  import date.

## Search

- No new IPC channel. `BookSearchRequestDto` gains `scanFrom`; the ok result gains `index` (`building | paused`,
  progress), `notSearched` (pages / sections skipped) and `scan.next` (windowed scan).
- Computer: `platforms/electron/search/book-search-query.ts` (rows for core search) and `book-search-service.ts`
  (one answer, the last search cached for pages and the relevance order).
- Phone: `platforms/native/bridge/search.ts` — FTS queries answered in one call; shorter queries (or no FTS) scanned in
  windows of 200 chunks; the renderer store asks for the next window until `next` is null, Stop = it asks no more.
  Skipped parts are reported, not re-read in the foreground (they were skipped because they were too large or ended
  the app twice).
- Renderer: the computer's `bookSearchStore` (windows, renumbering, `stop`, a throttled re-run while the index grows)
  through a `BookSearchSurface` per format (`useReaderSearch`): EPUB and PDF as before, TXT and Markdown new
  (`components/reader/renderers/search/textSearchDom.ts`: the same matcher on the rendered text, `pickSectionMatch`,
  CSS Custom Highlight API `rb-text-search-hit` / `rb-text-search-current`).
- Phone UI: Tools → Search (an action) opens `MobileSearchSheet` (layer `search`), a result opens the book there and
  leaves `MobileSearchMatchBar` (n of N, Previous / Next, reopen, ✕ clears).

## Word count

- `wordCount:getStats(bookId, range?)` (same channel, optional `range = { kind: 'chapter', from, to, label }`): the
  total by the word rule, words per language, the chapter's words, `notCounted`, the Foxit character figures;
  `indexing` with progress while the index is written.
- Computer: `platforms/electron/wordcount/word-count-service.ts`; phone: `platforms/native/bridge/word-count.ts`.
- Core `app-models/word-count-view.ts` — `chapterRangeFor` ("this chapter": EPUB spine section, PDF outline entry or
  the page without an outline, Markdown heading section, none for TXT) and the language rows (2+ languages, largest
  first, `Intl.DisplayNames` names or the catalogue's script names).
- Renderer: `wordCountStore` (range, details, live indexing progress) → Desktop `WordCountPanel` (This chapter / By
  language / not counted rows) and phone `MobileWordCountSheet` (layer `wordCount`).

## Checks

SDK `tests/text/words/*`, `tests/search/book-search.test.ts`, `tests/app-models/word-count-view.test.ts`,
`tests/app-models/book-index-queue.test.ts`; `mobile:test` (`bridge.test.ts` search / wordCount blocks,
`book-index-store.test.ts`, indexer tests); spikes `spike:search:index`, `spike:wordcount:rule`, `spike:pdf:search`;
the device trial page `/spike/book-index` (`npm run android:trial`).

## Trial result

The device trial (T022, quickstart §1) has not been run yet: memory at rest and the PSS peak while indexing, and the
quickstart's device rows (SC-003, "Search while building", SC-503, SC-506, "Word count UI") are still open.
