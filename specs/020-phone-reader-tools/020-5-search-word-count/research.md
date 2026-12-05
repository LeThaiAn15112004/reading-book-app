# Research: 020-5 — Search in the book and Word count

Decisions for [plan.md](plan.md). Each entry gives the **Decision**, then the **Rationale**, then the
**Alternatives considered**.

## R1 — Device trial first (parent FR-023)

**Decision**: a dev-build-only trial page (`screens/Reader/phone/debug/BookIndexTrialPage.tsx`) runs on a mid-range
4 GB Android phone and records four results in this folder (`trial-results.md`):

1. `PRAGMA compile_options` contains `ENABLE_FTS5`, and `CREATE VIRTUAL TABLE … USING fts5(content, content='',
   contentless_delete=1, tokenize='trigram case_sensitive 0 remove_diacritics 1')` succeeds. An insert, a match and
   a delete all work.
2. `Intl.Segmenter` with `granularity: 'word'` exists in the WebView and splits `zh`, `ja`, `th`, `lo`, `km` and
   `my` samples with `isWordLike`. The WebView version is recorded.
3. Memory at rest, and while indexing a 1 000-page EPUB and a 1 000-page PDF, measured as Total PSS from
   `adb shell dumpsys meminfo` (sampled each second).
4. SC-003 timings on a 300-page book.

**No fallback** (decision 2026-12-04, replaces the FR-023 fallback for 020-5): FTS5 is required on both hosts.
- Migrations 031 / 002 create the trigram table unconditionally and write `app_meta('book_index.fts', 'trigram')`.
- A build check (`source/scripts/check-sqlite-fts.mjs`, in `npm run check`) fails when the phone's SQLite would be
  built without FTS5: `app.json` must not set `enableFTS: false` on the `expo-sqlite` plugin, and
  `node_modules/expo-sqlite/android/build.gradle` must contain `-DSQLITE_ENABLE_FTS5`.
- A failed trial is a build defect to fix before release.
- The search code reads the `app_meta` flag: present → FTS candidates for queries of 3+ folded characters; absent →
  the ordered scan. In production the flag is always present; it is absent only in the Mobile tests (see "Test gap").

**Expected**: a pass. The repository's expo-sqlite 58 builds SQLite 3.53.3 with `-DSQLITE_ENABLE_FTS5`
(`node_modules/expo-sqlite/android/build.gradle`). `trigram` has existed since 3.34, and its `remove_diacritics`
option since 3.45.

**Checked on the computer (2026-12-04)**: better-sqlite3 under Electron's Node creates the contentless `trigram`
table:

- `"hoc sinh"` finds `học sinh`; `"们在学"` finds the middle of `学生们在学习`; `"abc"` finds NFKC-folded `ＡＢＣ`;
- `DELETE … WHERE rowid` works;
- `Intl.Segmenter` (ICU 74.2) splits `学生们在学习` into `学生 · 们 · 在 · 学习` and Thai into words.

**Test gap**: Node 22.13's `node:sqlite`, which Mobile vitest uses, has **no FTS5** (`no such module: fts5`). Mobile
tests apply the migrations through a test helper that strips the FTS statements and the `app_meta` flag row, so the
code takes the ordered-scan path. The FTS statements are covered by the Desktop spike on the real better-sqlite3 (the
same shared statements) and by the device trial.

**Alternatives**: assume FTS5 without a trial (rejected: FR-023 requires the trial); a native search engine (a new
dependency, and still not the computer's rule).

## R2 — One word rule in core

**Decision**: `source/core/src/text/words/word-rule.ts` exports `wordSpans(paragraph, context)` (the start and end of
each word, its language and its script), `countWords` and `wordBoundaries`, plus `WORD_RULE_VERSION`. The pipeline
for one paragraph:

1. Split the paragraph into **runs** of one script (Unicode `Script` property: Latin, Han, Hiragana / Katakana,
   Hangul, Thai, Lao, Khmer, Myanmar, Cyrillic, …; Common and Inherited characters join their neighbour).
2. Give each run its **language** (R4).
3. Take out the **protected tokens** first, as one word each: URL, e-mail address, number (`2026`, `3,5`,
   `1.000.000`, `-4`).
4. Split the rest:
   - **spaced scripts**: split at white space and punctuation, but keep inner `-`, `'` and `’` (`well-known`,
     `don't`);
   - **Vietnamese**: build syllables the same way, then group them by R3;
   - **unspaced scripts**: `new Intl.Segmenter(lang, { granularity: 'word' })`, keeping the `isWordLike` segments;
     when no segmenter covers the script, each character is one word (spec fallback).
5. Never count stand-alone punctuation, symbols or emoji (`\p{P}`, `\p{S}`, `\p{Extended_Pictographic}`).

`Intl.Segmenter` is ECMAScript (`lib: ES2022` includes it), so core rule R1 holds. It runs in Electron's Node worker
(full ICU) and in the WebView. It never runs in Hermes: the React Native host imports no core code (OD-1), and the
indexer runs in the WebView.

**Rationale**: one function used by the indexer on both hosts, by the matcher's "Whole words", and by the "word N of
M" figure means one count everywhere (FR-006c, SC-501). The 5 % accuracy target (SC-502) rests on ICU's dictionaries
for Chinese, Japanese and Thai, and on R3 for Vietnamese.

**Alternatives**: keep the current space split, `countSearchWords` (rejected: it counts syllables and whole CJK runs);
ship our own CJK / Thai dictionaries (megabytes of data, while ICU already has them); an ML segmenter (memory, model
size, licences).

**Update 2026-12-04 (owner decision, T005)**: measured against the reference passages, plain ICU segments gave
zh −6.8 %, ja +17.2 %, th +14.1 % (SC-502 asks ≤ 5 %). ICU's units are finer or coarser than the dictionary unit of
the hand-split conventions, so the rule brings them to that unit:
- `ja`: kana that continues a Han stem, and a て / た / たり ending after kana, join the word before them; particles never
  do (convention "a verb with its inflection ending is one word") → +3.7 %;
- `zh`: 的 / 了 / 着 at the end of a segment, and a measure word after a one-character numeral, split off, except a
  short list of dictionary words ending in them (convention "measure words and aspect particles are separate") → −2.8 %;
- `th`: adjacent ICU segments are joined by forward longest match (≤ 4) against a Thai word list, `ๆ` joins the word
  it repeats, an abbreviation (`พ.ศ.`) is one word → +3.9 %. The list is the Thai headwords of English Wiktionary
  (Wiktextract extract, CC BY-SA 4.0 like R3's list; the owner chose it): `text/words/data/th-words.ts`, 16 068
  entries, built by `source/scripts/build-th-words.mjs`, lazily imported only when a Thai run appears. Every headword is
  kept, not only those ICU splits today, so the list does not depend on the ICU version.
These are part of `WORD_RULE_VERSION` 1.

## R3 — Vietnamese compounds

**Decision**: forward longest match over syllables, up to 4 syllables, against a list of multi-syllable Vietnamese
words. A sequence that matches nothing stays one word per syllable. Proper-name runs (consecutive capitalised
syllables inside a sentence) are one word. The list is in-repo data (`text/words/data/vi-compounds.ts`, about 0.6 MB of
source, lowercase NFC entries). It is loaded by a dynamic relative import only when a Vietnamese run appears, and takes
about 3 – 5 MB as a `Set` in the worker. **Licence gate**: the list must carry a permissive licence (MIT / BSD /
CC-BY / public domain). The task that adds it records the source and licence in the third-party notices. A
Viet74K-derived list is the first candidate; GPL sources (VnCoreNLP, underthesea data) are excluded.

**Update 2026-12-04 (owner decision, T002)**: no permissive list exists — Viet74K is GPL, and the lists labelled
MIT (`ipa-dict`, `vntk/dictionary`) are derived from it. The gate is widened to **CC BY-SA 4.0 for this one data
file**: the list is built from the Vietnamese entries of English Wiktionary (Wiktextract extract on kaikki.org,
20 762 words of 2 – 4 syllables) and `vi-compounds.ts` is distributed under CC BY-SA 4.0 as a separate file, with
attribution in `THIRD_PARTY_NOTICES.md`; the share-alike terms apply to that file only. GPL sources stay excluded.
Entries use mixed tone-mark placement ("thuỷ" / "thủy"), so lookup normalises it. Details:
`source/core/tests/fixtures/word-count/README.md`.

**Rationale**: longest match with a good list usually reaches about 95 % agreement on running text. That meets
SC-502's 5 % with margin, and needs no model.

**Alternatives**: syllable counting (spec rejects it); CRF / neural segmenters (memory, licence, speed on a phone);
bidirectional matching (could come later behind `WORD_RULE_VERSION` if SC-502 fails).

## R4 — Language of a passage

**Decision**: the order of FR-006e, implemented as `passage-language.ts`:

1. **Declared language**:
   - EPUB: the nearest `xml:lang` / `lang` on the element or its ancestors. `htmlToParagraphs` now emits language
     spans (R5).
   - PDF: the catalog `/Lang`, read by pdf.js `getMetadata()` / the raw trailer. Marked-content `/Lang` is not read
     (pdf.js does not expose it reliably).
2. **The book's language**: the OPF `dc:language` (EPUB), or the catalog `/Lang` (PDF), or none (TXT / MD).
3. **Recognised from the text**, which also applies to a run whose script differs from the declared language:
   - Han together with kana → `ja`; Han alone → `zh`; Hangul → `ko`;
   - Thai, Lao, Khmer and Myanmar scripts → `th`, `lo`, `km`, `my`;
   - Latin with Vietnamese-only letters (`ă â đ ê ô ơ ư` or a stacked tone mark) in at least 20 % of its syllables →
     `vi`;
   - any other Latin text → `und-Latn`; other scripts → `und-<Script>`.

**Rationale**: recognition only has to separate the languages whose splitting differs. English versus French makes no
difference to counting, so no language-identification model is needed. The data is a few KB.

**Alternatives**: an n-gram identifier such as `franc` or `cld3` (megabytes, a new package, and nothing to gain for
counting); trusting the declared language only (wrong for undeclared TXT books).

## R5 — Only visible text (FR-006d)

**Decision**: one extraction module in core, used by both hosts:

- **EPUB**: `htmlToParagraphs` is extended. It drops `<head>`, `script`, `style` and `svg` as today, drops `<rt>` and
  `<rp>` (pronunciation guides above the text, not words of it), and drops elements with `hidden` or an inline
  `display:none` / `visibility:hidden`. It never reads attributes, so `alt`, `title` and `aria-label` are never
  counted. It returns paragraphs with language spans. Only the reading order is read: spine items marked
  `linear="no"`, the manifest item with `properties="nav"` and the NCX are skipped; OPF metadata (title / author
  records) and the manifest are never text. A title page that is a linear spine item is read and counted (FR-006d).
- **PDF**: `pdfPageText` moves to core `text/pdf-page-text.ts`, so both hosts join pdf.js items identically. Both
  hosts use the legacy pdf.js build.
- **TXT**: the reader's decoder.
- **Markdown**: the source with its syntax stripped by the same rule the Markdown reader uses for its text offsets.

**Rationale**: identical input text is the precondition for identical counts (SC-501).

**Alternatives**: extract on each host separately (the counts would drift); count rendered DOM text (only exists
while a chapter is displayed).

## R6 — Search matching (FR-006g, FR-006h)

**Decision**: two stages on both hosts.

1. **Candidates**:
   - For a query of at least 3 characters after folding, an FTS5 `trigram` index (contentless, `case_sensitive 0
     remove_diacritics 1`) returns the candidate chunks. It is filled with the **NFKC-folded** chunk text, written
     explicitly by the writer (triggers cannot run NFKC). The query becomes one trigram phrase over the folded query.
   - For a shorter query (very common in Chinese and Japanese: `学生`, `ở`), the book's chunks are scanned in reading
     order, a page of chunks at a time. (The scan is also what runs when the `app_meta` flag is absent, which only
     happens in the Mobile tests.)
2. **Exact match**: the core matcher runs on the **original** chunk text through an NFKC offset map. It folds each
   character, keeps a map from folded positions back to original positions, applies the existing case / diacritic
   regex variants, and maps offsets back.
   - **Whole words** accepts a match only if both ends are word-rule boundaries (R2). Inside a Vietnamese run, syllable
     boundaries (spaces) also count.
   - Hiragana and katakana are not folded together, and neither are simplified and traditional Chinese characters
     (NFKC keeps both distinctions).
   - "Relevance" order uses `bm25()` for indexed queries; scanned queries order by matches per chunk.

**Note**: NFKC also folds other compatibility forms (`²` → `2`, `①` → `1`, `㎏` → `kg`), which is wider than the spec's
list. This is accepted and documented in the contract: these are the same text for a reader.

**Rationale**: `trigram` makes "found anywhere" possible in every script, including the middle of a Latin word or a
Thai run. The original text stays the source of truth for offsets and highlighting.

**Alternatives**: keep `unicode61` (a CJK or Thai run is one token, so a mid-sentence word is never found); a bigram
column for CJK only (two mechanisms, and Latin mid-word still missing); scanning only, without FTS (simplest, but
FR-023 asks for the index, and 1 000-page books benefit from it).

## R7 — Storage and migrations

**Decision**:

- Shared statements live in `core/src/db/book-index/statements.ts`.
- Desktop migration `031_book_index_v2.sql` and Mobile migration `002_book_index.sql` create the same objects:
  - `book_chunks` gets two new columns: `part_index` and `word_langs` (JSON `{lang: words}`);
  - `book_chunks_fts` is created (Desktop: dropped and recreated) as contentless `trigram` with
    `contentless_delete=1`, plus a delete trigger that removes the FTS row when a chunk row goes (including through
    the `books` cascade);
  - a new table, `book_index_state`.
- Desktop's migration deletes every chunk row, as migration 021 did. The data is derived, and the spec requires
  recounting under the new rule.
- `WORD_RULE_VERSION` is stored per book. A mismatch means the book is reindexed.

**Rationale**: the same layout on both hosts lets one set of statements and tests cover both. Dropping derived data is
safe.

**Alternatives**: per-language counts in a separate table (more joins; JSON per chunk is enough); keeping the old
`unicode61` table alongside the new one (two indexes to maintain).

## R8 — Phone indexer architecture

**Decision**: the indexer lives on the WebView side, in `platforms/native/indexing/`.

- **Queue** (pure core `app-models/book-index-queue.ts`):
  - one book at a time;
  - the book open in the reader goes first. It takes over after the part in progress of another book, which resumes
    later at its next part;
  - then books by `imported_at`, newest first.
  - Books join the queue when an import job finishes, and when a book with no ready index is opened.
- **Gates**: the runner waits while a book is opening (the 016 / 017 gate in `readerOpeningStore`). It stops after the
  part in progress when the app goes to the background (`lifecycle background`) or memory runs low (R10). It resumes
  on `lifecycle active` (for `memoryLow`: on the next active after a background, or a relaunch).
- **Main thread** (I/O only):
  - EPUB: ranged reads of the book from the local server, using the core ranged ZIP reader, one spine entry inflated at
    a time;
  - PDF: pdf.js (legacy), one page at a time;
  - TXT / MD: ranged UTF-8 decoding (`TextDecoder` with `stream: true` over 1 MB ranges). Legacy encodings are
    detected on the first 64 KB by the reader's decoder;
  - SQL goes through the host bridge (`sql.transaction` = one host transaction per part).
- **Worker** (`book-index.worker.ts`): paragraphs in; chunks, word counts by language and folded FTS text out. It is
  created per book and terminated after the book, which frees the dictionary and the segmenters.

**Rationale**: the WebView's main thread must stay smooth for reading, so word splitting goes to the worker. Ending
the worker after each book is the simplest way to release memory. I/O stays where the bridge and pdf.js already live.

**Alternatives**: index in the React Native host (Hermes has no `Intl.Segmenter`, and core is not imported there by
design); run everything on the main thread with yields (jank during long CJK chapters); a native Android background
service (excluded by the spec: foreground only).

## R9 — Staying within 64 MB (FR-006i)

**Decision**: the limit is met by construction, and checked on the device (SC-506).

- **A part** is a chapter, but at most 200 000 characters. A larger chapter is split at paragraph boundaries, and a
  single larger paragraph at sentence boundaries. A PDF part is one page.
- **PDF**: `page.cleanup()` after each page. The document is destroyed and reopened every 50 pages, because pdf.js
  caches fonts and objects per document. Pages are fetched by range (`disableAutoFetch`, `disableStream: false`).
- **Nothing holds the whole file**: EPUB entries are inflated one at a time; TXT / MD are decoded in ranges.
- **Crash safety**: before a part starts, `book_index_state.attempts` for that part is raised in its own write.
  Success clears it in the part's transaction. When the WebView process dies (out of memory or a crash) and the app
  comes back, the raised counter is there. At 2 the part is skipped: it is recorded in `skipped_json` and counted as
  "not indexed". A page whose extracted text is larger than 2 000 000 characters is skipped at once.
- **Measure** (quickstart): Total PSS at rest versus the peak during indexing.

**Rationale**: JavaScript cannot measure its own process's memory reliably (`performance.memory` is non-standard and
covers only the JS heap). Bounding every input, plus a counter that survives a crash, is enforceable.

**Alternatives**: polling `performance.memory` as the only guard (misses native pdf.js memory); a fixed time budget
(says nothing about memory).

## R10 — Low-memory signal

**Decision**: the existing Kotlin module `modules/local-server` registers `ComponentCallbacks2`. When
`onTrimMemory(level)` reports `level >= TRIM_MEMORY_RUNNING_LOW` while the app is in the foreground, or `onLowMemory()`
fires, it emits `memoryLow`. The host forwards it as `lifecycle { state: 'memoryLow' }`. The bridge dispatches it in
the WebView as `readmate:memory-low`, and the indexer stops after the part in progress. iOS (not built yet) will map
`AppState` `memoryWarning` to the same event.

**Rationale**: the WebView page receives no memory signals itself. The module is already autolinked, so no new package
is needed.

**Alternatives**: React Native `AppState` `memoryWarning` (on Android it is not driven by `onTrimMemory`); ignoring
the signal (the spec requires the pause).

## R11 — Search while a book is being indexed

**Decision**:

- The search answers from the parts already done. The result carries `index: { state: 'building', partsDone,
  partsTotal }`, and the store runs the query again on every `bookIndex.onStatus` progress event (throttled to 1 s)
  until the index is `ready`.
- The open book is first in the queue (R8), so its remaining parts are read straight away. This is how "reads the book
  directly, progressively" is met without a second extraction path.
- Skipped parts are extracted on demand for the search only (nothing is stored), under the same 2-attempt rule. Parts
  that still fail are reported as "N pages / sections not searched" (`unit`: `page` for a PDF, `section` otherwise).
- **Low-memory pause** (FR-006a / FR-006i): while the indexer is paused by `memoryLow`, nothing reads the remaining
  parts (reading them would defeat the pause). The result carries `index: { state: 'paused', partsDone, partsTotal }`;
  the sheet says "N sections not searched yet — low memory". When indexing resumes, the progress events re-run the
  query and the results complete.

**Rationale**: one extraction path, results as soon as each part lands, and the panel never waits.

**Alternatives**: a separate in-memory scan of the unindexed parts (extracts the same text twice and doubles peak
memory); wait for the whole index (forbidden by FR-006a).

## R12 — Word count view, chapters and languages

**Decision**:

- `chapterIndex` is stored per chunk, and chunks never cross a chapter. It means:
  - EPUB: the spine index;
  - PDF: the 0-based page;
  - Markdown: the heading section, using the reader's own rule for "chapter" (`logic/readerPlace.ts`);
  - TXT: 0.
- **The current chapter's count** is the sum over a range:
  - EPUB: one spine index;
  - PDF: the page range of the top-level outline entry containing the current page; with no outline, the current
    page, labelled "This page";
  - Markdown: the current section;
  - TXT: no chapter row.
- **Breakdown**: the `word_langs` values summed (core `word-count-view.ts`). It is shown only when there are two or
  more languages, with names from `Intl.DisplayNames` in the UI language. `und-<Script>` is labelled by script name
  (catalogue). The rows always add up to the total.
- **Skipped parts** are shown as "N pages not counted" (PDF) or "N sections not counted" (EPUB / TXT / Markdown).

**Rationale**: what "chapter" means is already decided by the reader. One sum over chunks serves both hosts.

**Alternatives**: a stats table per chapter (redundant with the chunks); PDF chapter = page (wrong for books with an
outline).

## R13 — Same count on both hosts (SC-501)

**Decision**: both hosts use the same code: extraction (R5), chunker, word rule, folding and statements. The remaining
risk is a different ICU version between Electron (ICU 74.2 today) and the phone's WebView (recorded by the trial),
which could split some CJK / Thai words differently. It is checked on 5 reference books before release (quickstart). `WORD_RULE_VERSION` lets a future fix
reindex everywhere.

**Alternatives**: our own CJK / Thai dictionaries to remove the ICU dependency (kept in reserve if the reference check
fails).

## R14 — Computer changes

**Decision**:

- **Chunk worker**: same flow, but uses the core rule, records parts and state, and writes FTS rows itself. The heap
  stays at 768 MB; FR-006i applies to the phone only.
- **`book-search-query.ts`**: trigram candidates or the ordered scan, plus the core matcher. The `prefix '2 3'` option
  and search-as-you-type prefixes are no longer needed: trigram matches anywhere.
- **Word count panel**: the "Words" figure follows the new rule. "This chapter" and the breakdown are added.
  Characters and lines are unchanged (FR-006c).
- **IPC**: no new channel; the DTOs gain optional fields.
- **Approvals**: the Main files touched are approved in `source/scripts/desktop-main-changes.json`.

**Rationale**: FR-006c and FR-006g put both hosts on one rule. Changing only the shared pieces keeps the risk on the
computer small.
