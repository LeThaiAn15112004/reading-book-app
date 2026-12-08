---

description: "Task list for 020-5 — Search in the book and Word count (phone + one shared rule on both hosts)"
---

# Tasks: 020-5 — Search in the book and Word count

**Input**: Design documents from `specs/020-phone-reader-tools/020-5-search-word-count/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/book-index.md](contracts/book-index.md), [quickstart.md](quickstart.md); 020-1 shipped (Tools panel).

**Tests**:

- Pure rules live in core and the Mobile store / bridge pieces run on `node:sqlite`. Both are tested with vitest, and
  the tests are written first.
- FTS5 is **required** in the app (decision 2026-12-04). `node:sqlite` has **no FTS5** (research R1), so Mobile
  tests apply the migrations through a helper that strips the FTS statements and the `app_meta` flag, and cover the
  ordered-scan path. The FTS path is covered by the Desktop spike on the real better-sqlite3 and by the device trial.
- The UI has no test runner. It is checked by typecheck, lint and the device pass of quickstart.md.

**Organization**:

- Phase 2 builds everything both stories need, and ends with the device trial (parent FR-023), which confirms the
  required FTS5 index on a real phone (a failure is a build defect, not a fallback). Phase 2 contains:
  - the word rule;
  - the matcher;
  - the extraction;
  - the shared storage;
  - the computer's indexer moved to the rule;
  - the phone indexer.
- Then: US1 Search (P1), then US2 Word count (P2).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task). **[Story]**: US1 or US2.
- Paths are from the repository root:
  - core = `source/core/src/` (tests in `source/core/tests/`);
  - Mobile host = `source/app/platforms/native/`;
  - Desktop Main = `source/app/platforms/electron/`;
  - phone reader = `source/app/screens/Reader/phone/`.
- **Rules for every task**:
  - core stays pure: no DOM / Node / React; only relative imports and `zustand/vanilla`; `Intl` is allowed;
  - the book file is never written;
  - the renderer never gets a path;
  - no new IPC channel: DTOs only gain fields;
  - every Main file changed gets a line in `source/scripts/desktop-main-changes.json`;
  - new strings go in `source/core/src/i18n/catalogue/{en,vi}/…`; Vietnamese follows the glossary (no "bạn");
  - reuse the computer's `bookSearchStore`, `useReaderSearch` surfaces and `wordCountStore`; never copy their logic.

---

## Phase 1: Setup

- [X] T001 From the repository root run `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run lint`
  and `npm run check:desktop-baseline`. Record in this task any failure that exists before the change; do not fix
  unrelated ones.
  - **Result (2026-12-04, before any 020-5 change)**: `sdk:test` 1501 / 1501, `mobile:test` 308 / 308, `typecheck`
    and `lint` pass. `check:desktop-baseline` 24 / 25: its "SDK test" step fails
    `tests/config/audiobook-zip-gate.test.ts` ("is OFF in the committed defaults"). Cause: the working copy has a
    local-only `audiobookZipImportEnabled: true` in `source/core/src/config/features.ts` (marked "LOCAL ONLY (do not
    commit)"), and inside the baseline run the test reads the working-copy file instead of `HEAD`. Not related to
    020-5; not fixed.
- [X] T002 Reference material, research R3 and SC-502. Create `source/core/tests/fixtures/word-count/` with:
  - one public-domain passage of at least 1 000 words for each of `vi`, `en`, `zh`, `ja`, `th`, as UTF-8
    `<lang>.txt`;
  - its hand split as `<lang>.words.txt`: one word per line, split by the FR-006e / FR-006f rules;
  - a `README.md` giving each text's source and licence, AND the hand-split convention per language (SC-502), written
    before splitting: `vi` — dictionary words, compounds once, proper names once; `zh` — words as in a standard
    dictionary (measure words and aspect particles `了 / 着 / 过` separate); `ja` — dictionary words, particles
    (`は / が / を / に …`) and auxiliaries separate, a verb with its inflection ending one word; `th` — dictionary
    words, compound nouns once; `en` — the FR-006f rules. The splitter is never run to make the hand split.

  Choose the Vietnamese compound list for R3. It must have a permissive licence (MIT / BSD / CC-BY / public domain);
  GPL sources are excluded. Record its source URL, licence and entry count in that `README.md` and in the repository's
  third-party notices file (find it with `git ls-files | grep -i -E "third|notice|licen"`). **Stop and ask** if no
  permissive list is found.
  - **Done (2026-12-04)**: the five passages, their hand splits (en 1 080, vi 1 320, zh 1 331, ja 1 138, th 1 137
    words) and the `README.md` (sources, licences, conventions). No permissive Vietnamese compound list exists
    (Viet74K is GPL; the lists labelled MIT are derived from it), so the owner chose the Vietnamese entries of English
    Wiktionary under **CC BY-SA 4.0** (kaikki.org Wiktextract extract of 2026-10-30, 20 762 words of 2 – 4 syllables);
    research R3 is updated. Recorded in the fixture `README.md` and in the new `THIRD_PARTY_NOTICES.md` at the
    repository root (the repository had no general notices file).

---

## Phase 2: Foundational (blocks both stories)

### Tests first (they must fail before their implementation)

- [X] T003 [P] Create `source/core/tests/text/words/word-rule.test.ts` with every row of contracts/book-index.md §1
  "Word rule guarantees":
  - `countWords('học sinh đi học', { bookLang: 'vi' }, dict)` gives total 3, where `dict` is a test dictionary
    containing `học sinh`;
  - `学生们在学习` with `zh` gives more than 1 and fewer than 6 words;
  - `well-known`, `don't`, `2026`, `3,5`, `1.000.000`, `https://a.b/c`, `x@y.vn` give 1 each;
  - stand-alone `— , ! … 😀 © ∑` give 0;
  - a run in an unsupported script (Ol Chiki sample) gives 1 per character;
  - `byLang` values add up to `total`;
  - `wordBoundaries` contains both ends of every span, and inside a `vi` run it also contains every syllable boundary.
- [X] T004 [P] Create `source/core/tests/text/words/passage-language.test.ts` for research R4:
  - a declared span wins over the book language;
  - the book language wins over recognition;
  - a Han run inside declared `vi` becomes `zh` (or `ja` when it contains kana);
  - undeclared Latin text with Vietnamese letters in at least 20 % of its syllables becomes `vi`, and English text
    becomes `und-Latn`;
  - Thai / Lao / Khmer / Myanmar map to `th` / `lo` / `km` / `my`;
  - Hangul maps to `ko`.
- [X] T005 [P] Create `source/core/tests/text/words/reference-passages.test.ts` (SC-502). For each fixture of T002,
  `|countWords(text) − handCount| / handCount ≤ 0.05`. In the `vi` passage, every two-syllable entry of the hand split
  that is in the dictionary counts once.
- [X] T006 [P] Create `source/core/tests/search/text-search.test.ts` (or extend the existing matcher tests if `grep -rl createTextMatcher source/core/tests` finds them):
  - `foldForSearch('ＡＢＣ ﬁ é')` folds to `abc fi é` under NFKC + lowercasing, and its `map` points each
    folded position at its original position;
  - `toTrigramMatchExpression` returns `null` for `学生` and `ở`, and a quoted phrase for `hoc sinh`;
  - the matcher finds `学` inside `学生` and `ook` inside `book` by default;
  - with `wholeWords`, the `vi` boundary function finds `học` in `học sinh` but not in `họcx`, and the `zh` one does
    not find `学` in `学生`;
  - `あ` never matches `ア`; `书` never matches `書`;
  - matchCase / matchDiacritics off by default: `hoc sinh` finds `Học sinh`;
  - an NFD text finds an NFC query and the reverse.
- [X] T007 [P] Create `source/core/tests/text/html-to-text.test.ts`:
  - `<p lang="en">` inside `<body xml:lang="vi">` yields a paragraph whose lang span is `en`;
  - `<span hidden>`, `style="display:none"` and `style="visibility:hidden"` content is dropped;
  - `<ruby>漢<rt>かん</rt></ruby>` yields `漢`;
  - `<img alt="x">` and `title="y"` never appear in the text.

  And create `source/core/tests/epub/reading-order.test.ts` for T013 (d): an OPF whose spine has a `linear="no"` item,
  whose manifest has a `properties="nav"` item that is ALSO in the spine and an NCX, gives a reading order without
  those three; a linear title page stays in it.
- [X] T008 [P] Create `source/core/tests/app-models/book-index-queue.test.ts` for data-model "BookIndexQueue":
  - `enqueue` orders by `importedAt`, newest first;
  - `openBook(id)` puts it first, and takes over only at `partDone` of the running book, which keeps its `next_part`;
  - `pause('background' | 'memoryLow' | 'opening')` stops after the running part;
  - `resume` continues;
  - two `partStarted` without a `partDone` give `skip`;
  - a removed book leaves the queue and cancels the running job.
- [X] T009 [P] Create `source/app/platforms/native/tests/book-index-store.test.ts` on `createNodeSqliteDriver()` with
  migrations 001 + 002 applied through the test helper `source/app/platforms/native/tests/migrate-without-fts.ts`
  (strips the `fts5` table, its trigger and the `app_meta` flag row — node:sqlite has no FTS5):
  - `beginPart` raises `attempts` and `attempt_part`;
  - `commitPart` writes the chunks (continuous `chunk_index`, `word_start`, `word_langs`, `part_index`), sets
    `next_part`, clears `attempts`, and is all-or-nothing when a statement fails;
  - `skipPart` appends `{ part, chapterIndex, unit, reason }` to `skipped_json` (`unit` `page` for a PDF, `section`
    otherwise);
  - `hasFts()` is false without the flag row (and true on a driver where the flag row exists);
  - a `rule_version` different from `WORD_RULE_VERSION` resets the book;
  - deleting the `books` row removes the chunks and the state (cascade).

### Implementation — word rule, extraction, matcher, queue (core)

- [X] T010 [P] Create `source/core/src/text/words/script-runs.ts`: `scriptRuns(text)` returns runs of one Unicode
  script, using `\p{Script=…}` regexes for Latin, Han, Hiragana, Katakana, Hangul, Thai, Lao, Khmer, Myanmar,
  Cyrillic, Greek, Arabic, Hebrew, Devanagari, else `Other`. Common / Inherited characters join the previous run (the
  next one at the start). Then create `source/core/src/text/words/passage-language.ts`:
  `resolveRunLanguage(run, { declared?, book? })` implementing research R4 exactly (declared → book → recognised;
  recognised also when the run's script differs from the declared / book language's script), plus the Vietnamese
  letter test (`ăâđêôơư` or a stacked tone mark, at least 20 % of syllables).
- [X] T011 Create `source/core/src/text/words/vietnamese-compounds.ts`:
  - `type VietnameseDictionary = { has(entry: string): boolean; maxSyllables: number }`;
  - `groupSyllables(syllables, dict)`: forward longest match of up to 4 syllables on lowercase NFC; consecutive
    capitalised syllables inside a sentence form one word;
  - `loadVietnameseDictionary()`: `await import('./data/vi-compounds.js')` (relative, lazy).

  Generate `source/core/src/text/words/data/vi-compounds.ts` from the list chosen in T002 as
  `export const VI_COMPOUNDS: readonly string[]` (lowercase NFC, multi-syllable entries only, sorted, header comment
  with source + licence). Add the generator script `source/scripts/build-vi-compounds.mjs` (input file path as its
  argument).
- [X] T012 Create `source/core/src/text/words/word-rule.ts` per research R2 and contracts §1:
  - `WORD_RULE_VERSION = 1`;
  - `wordSpans` / `countWords` / `wordBoundaries`;
  - protected tokens first (URL, e-mail, numbers with `,` / `.` / leading sign);
  - spaced scripts split at white space and punctuation, keeping inner `-` / `'` / `’`;
  - `vi` runs grouped by `groupSyllables`;
  - unspaced scripts through a cached `new Intl.Segmenter(lang, { granularity: 'word' })`, keeping `isWordLike`;
  - one word per character when `Intl.Segmenter` is missing, or for `Other` / `und-*` unspaced scripts;
  - `\p{P}`, `\p{S}` and `\p{Extended_Pictographic}` alone never count.

  Export it from `source/core/src/text/index.ts` / `source/core/src/index.ts`. T003 and T004 pass.
- [X] T013 Extraction, the same on both hosts (research R5):
  - (a) `source/core/src/text/html-to-text.ts`: add `htmlToLangParagraphs(html, bookLang?)` returning
    `{ text, langs: LangSpan[] }[]`. It tracks `lang` / `xml:lang` on an element stack, drops `hidden`, inline
    `display:none` / `visibility:hidden`, `<rt>` and `<rp>`, and never emits attribute text. Keep `htmlToParagraphs`
    as a wrapper. T007 passes.
  - (b) Move `pdfPageText` from `source/app/platforms/electron/chunking/pdf-text.ts` to
    `source/core/src/text/pdf-page-text.ts` (same join rule), and import it back in `pdf-text.ts`.
  - (c) Create `source/app/components/reader/renderers/md/mdVisibleText.ts`:
    `mdVisibleParagraphs(source)` parses with the SAME remark + `remark-gfm` pipeline `MdRenderer` uses. It returns
    the text of headings, paragraphs, list items, table cells and code blocks (never `#` / `*`, link URLs or image
    alt), each with `chapterIndex` = the number of headings before it (0 = before the first heading, so heading `i`
    starts section `i + 1`). Main imports this module (T019): if the Main bundle cannot load `remark` (the
    `music-metadata` case in `CLAUDE.md`), mark it `external` in `vite.config.ts`'s Main build and in the
    `electron-builder.json5` allowlist (`node source/scripts/desktop-package-deps.mjs --write`).
  - (d) Create `source/core/src/epub/reading-order.ts`: `epubReadingOrder(opf)` returns the spine hrefs in order,
    without spine items marked `linear="no"`, the manifest item with `properties="nav"` and the NCX (FR-006d); a linear
    title page stays. Both hosts read EPUB text only through it. T007's `reading-order.test.ts` passes.
- [X] T014 `source/core/src/text/chunk-text.ts` (update `source/core/tests/text/chunk-text.test.ts` and
  `text-stats.test.ts` to the new counts first):
  - `chunkParagraphs` takes paragraphs with `langs` and a `context` and fills, per chunk, `wordCount` and `wordLangs`
    (via `countWords`, plus the dictionary when given). `wordLangs` adds up to `wordCount`;
  - a new `partIndex` input makes a chunk never cross a part;
  - add `planParts(paragraphs, maxChars = 200_000)`: one part per `chapterIndex`, split at paragraph (then sentence)
    boundaries when larger;
  - remove the private space-split `countWords`.

  In `source/core/src/text/text-stats.ts`, words come from `countWords`; characters and lines are unchanged.
- [X] T015 `source/core/src/search/text-search.ts`:
  - add `foldForSearch(text)`: NFKC per code point plus a `Uint32Array` map back to original offsets;
  - add `toTrigramMatchExpression(query)`: `null` when the folded query is under 3 characters, else a quoted FTS5
    phrase with `"` doubled;
  - `createTextMatcher` gets an optional `boundaries(text) => ReadonlySet<number>` used for `wholeWords` (replacing
    the `\p{L}` look-around). It runs the existing case / diacritic regex on the folded text and maps match offsets
    back through `map`.
  - Delete `toFts5MatchExpression` and `countSearchWords` once their callers (T020, T031) move. T006 passes.
- [X] T016 [P] Create `source/core/src/app-models/book-index-queue.ts`: the pure reducer of data-model
  "BookIndexQueue" with actions `enqueue`, `openBook`, `partStarted`, `partDone`, `partFailed`, `pause`, `resume`,
  `remove`, and a `next()` selector. Export it from `app-models/index.ts`. T008 passes.

### Implementation — storage (both hosts)

- [X] T017 Create `source/core/src/db/book-index/statements.ts` (and its `index.ts`, exported like `db/txt/`): the
  statements of data-model.md for:
  - `book_index_state`: get / upsert / `beginPart` / `commitPart` / `skipPart` / reset;
  - `book_chunks`: insert with `part_index`, `word_start`, `word_count`, `word_langs`; select a page by `chunk_index`
    range; stats; word totals by language with `json_each` over a `chapterIndex` range;
  - `book_chunks_fts`: insert `(rowid, content)`; candidate `MATCH` with `bm25()`;
  - `app_meta`: get / set; `hasFts` = the row `book_index.fts` exists.

  Then create the migrations:
  - `source/core/src/db/desktop/migrations/031_book_index_v2.sql`, in this order: drop the three 021 triggers and
    `book_chunks_fts` FIRST (so the delete does not fire them row by row); `DELETE FROM book_chunks`; add columns
    `part_index INTEGER NOT NULL DEFAULT 0` and `word_langs TEXT NOT NULL DEFAULT '{}'`; create `book_chunks_fts USING
    fts5(content, content='', contentless_delete=1, tokenize='trigram case_sensitive 0 remove_diacritics 1')`, trigger
    `book_chunks_fts_after_delete` (`DELETE FROM book_chunks_fts WHERE rowid = old.seq`), table `book_index_state`
    exactly as data-model.md, table `app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)` and the row
    `('book_index.fts', 'trigram')`; header comment like 021's, saying FTS5 is required (decision 2026-12-04);
  - `source/core/src/db/mobile/migrations/002_book_index.sql`: the same objects, unconditionally, with `book_chunks`
    created fresh (021's columns + the two new ones). There is no optional step and no runtime fallback.

  Register 031 in `source/app/platforms/electron/persistence/migrate.ts` and 002 in
  `source/app/platforms/native/db/migrate.ts`. Create `source/app/platforms/native/tests/migrate-without-fts.ts`
  (applies `MOBILE_MIGRATIONS` with the `fts5` table, its trigger and the `app_meta` flag row removed; used by every
  Mobile test that migrates).

  Create `source/scripts/check-sqlite-fts.mjs` and the root script `check:sqlite-fts`, added to `npm run check`: it
  fails when `app.json`'s `expo-sqlite` plugin sets `enableFTS: false`, when
  `node_modules/expo-sqlite/android/build.gradle` lacks `-DSQLITE_ENABLE_FTS5`, or when `031_book_index_v2.sql` /
  `002_book_index.sql` lack the `fts5` table or the flag row. Include a negative test like `check:boundaries` does.
- [X] T018 Create `source/app/platforms/native/stores/book-index-store.ts` on the Mobile `SqlDriver`, using T017's
  statements:
  - `getState`;
  - `beginPart(bookId, part)` as its own write;
  - `hasFts()` (reads `app_meta`, cached);
  - `commitPart(bookId, part, chunks, ftsRows)` as ONE `transaction` batch: chunks + FTS rows when `hasFts()` +
    `next_part` + clear `attempts`;
  - `skipPart`, `reset`, `markReady` / `markNoText`, `pageOfChunks`, `ftsCandidates`, `wordTotals(range?)`.

  T009 passes.

### Implementation — the computer's indexer moves to the rule

- [X] T019 Desktop chunking, `source/app/platforms/electron/chunking/*`:
  - `extract-book-text.ts` uses `epubReadingOrder` + `htmlToLangParagraphs` (EPUB; book language from the OPF
    `dc:language`), core `pdfPageText` (PDF; book language = catalog `/Lang` from `getMetadata()`),
    `mdVisibleParagraphs` (Markdown) and the TXT decoder on the book's **latest edited copy** when `txt_documents` has
    one (`{userData}/txt-edits/{bookId}/r{revision}.txt`), else the file (FR-006b);
  - add `resetBookIndex(bookId)` in `book-chunk-service.ts` (delete the book's chunks — the FTS trigger follows —,
    reset `book_index_state`, start chunking again) and call it from the `txt:commit` handler
    (`source/app/platforms/electron/ipc/txt.ipc.ts` or its service) after a commit whose text revision changed;
  - `book-chunk.worker.ts` loads the Vietnamese dictionary when a `vi` run appears, plans parts, and writes each part
    with T017's statements in one better-sqlite3 transaction (chunks, FTS rows from `foldForSearch`, state);
  - `book-chunk-writer.ts` `hasBookChunks` becomes "state is `ready` and `rule_version` = `WORD_RULE_VERSION`";
  - `book-chunk-service.ts` keeps its 768 MB worker, the opening pause and the `bookIndex:status` events, and adds
    `progress` to them.

  Add the changed files to `source/scripts/desktop-main-changes.json` ("spec 020-5: one word rule + trigram index").
- [X] T020 Add the Desktop spikes `source/app/platforms/electron/spikes/book-index/run-search-index.mjs` and
  `run-wordcount-rule.mjs`. Like `spike:audio:migration`, they re-launch with the app's Electron binary under
  `ELECTRON_RUN_AS_NODE` because better-sqlite3 is built for Electron.
  - `spike:search:index`: migration 031 on a populated 030 database removes old chunks; a fixture EPUB / PDF / TXT /
    MD is chunked; trigram finds `hoc sinh`, `们在学`, `abc` (stored `ＡＢＣ`); the scan path answers `学生`; deleting
    the book leaves no chunk / FTS / state row.
  - `spike:wordcount:rule`: totals by language and chapter ranges on the mixed fixture; the Markdown section split.

  Register both in the root `package.json` next to the other `spike:*` scripts, and add them to `CLAUDE.md`'s spike
  list.

### Implementation — device trial (parent FR-023; gates the indexed path)

- [X] T021 Create the dev-only trial page `source/app/screens/Reader/phone/debug/BookIndexTrialPage.tsx` and register it
  as `/spike/book-index` in `source/app/App.tsx` next to `/spike/typewriter`, only when `import.meta.env.DEV`. It runs
  research R1 (1) – (2) through the real Mobile SQL driver and the WebView:
  - `PRAGMA compile_options`;
  - create / insert / match / delete on a temporary trigram table;
  - `Intl.Segmenter` on the `zh` / `ja` / `th` / `lo` / `km` / `my` samples;
  - `navigator.userAgent`.

  It shows ✓ / ✗ per check and a "Copy results" button.
- [X] T022 **Device trial (real phone)**: run `/spike/book-index` and quickstart.md §1 (memory at rest with
  `adb shell dumpsys meminfo`). Write `specs/020-phone-reader-tools/020-5-search-word-count/trial-results.md` with:
  date, phone, WebView version, each check and PSS at rest. Add a "Trial result" line to `spec.md`. FTS5 is
  required: if the trigram check fails, it is a build defect — find why (`expo-sqlite` plugin options, build flags)
  and fix it before release; there is no fallback.
  Accepted by the user on 2026-12-08: the phone works (FTS5 trigram index, Search and Word count). Phone, WebView
  version and PSS figures not recorded, so no `trial-results.md` was written; the result is the "Trial result" line
  in `spec.md`.

### Implementation — the phone indexer (WebView side)

- [X] T023 Create `source/app/platforms/native/indexing/book-text-source.ts`. It streams one book's parts without
  holding the whole file (research R8, R9):
  - **EPUB**: `openBookZip(ctx, bookId)` from `bridge/ranged-book.ts`; the reading order from core
    `epubReadingOrder` (T013 d); one entry inflated at a time; `htmlToLangParagraphs`; book language from
    `dc:language`.
  - **PDF**: pdf.js (the WebView's legacy build) over a `PDFDataRangeTransport` fed by `bookSource(ctx, bookId)`, with
    `disableAutoFetch: true`; one page at a time with core `pdfPageText`; `page.cleanup()` after each page; the
    document destroyed and reopened every 50 pages; book language from the catalog `/Lang`; a page whose text exceeds
    2 000 000 characters is reported as `too_large`.
  - **TXT**: detect the encoding with the Mobile `decodeTxtBytes` on the first 64 KB, then
    `TextDecoder(encoding, { stream: true })` over 1 MB ranges, with the same BOM / `\r\n` normalisation as the reader
    (carry a trailing `\r` across ranges).
  - **Markdown**: `mdVisibleParagraphs` on the decoded source.

  Each yields `{ part, chapterIndex, paragraphs }` from core `planParts`, plus `partsTotal`.
  - **Done (2026-12-05)**: `indexing/book-text-source.ts`. Parts are numbered by core `createPartPlanner` (the
    streaming form of `planParts`, same parts) so EPUB / TXT / MD match the computer's numbering; a PDF part is one page
    (`partsTotal` = page count). TXT paragraphs come from core `plainTextParagraphs` / `createPlainTextSplitter`, now
    also used by Desktop's `extract-book-text.ts`; the blank-line decision is made in a first pass over the ranges
    (stops at the first blank line). The PDF source raises the attempt counter BEFORE extracting a page
    (`hooks.begin`). Tests: `tests/book-text-source.test.ts` (1 MB boundary inside `
` and inside a character).
- [X] T024 Create `source/app/platforms/native/indexing/book-index.worker.ts` (a Vite `?worker` module). Its message
  in is `{ paragraphs, context, partIndex, firstChunkIndex, wordStart }`; its message out is
  `{ chunks, ftsRows, words }`, using `chunkParagraphs` + `foldForSearch`. It loads the Vietnamese dictionary on the
  first `vi` run. It is created per book and terminated when the book ends or is paused.
  - **Done (2026-12-05)**: `indexing/count-part.ts` (shared counting) + `book-index.worker.ts` (module worker; the
    WebView build now sets `worker.format: 'es'` so the word lists stay lazy chunks). The message in is
    `{ paragraphs, context, partIndex }`: `firstChunkIndex` / `wordStart` are not needed, because the store assigns
    the book-wide `chunk_index`, `word_start` and the chunk id (`indexing/chunk-id.ts`) inside `commitPart`.
- [X] T025 Create `source/app/platforms/native/indexing/book-indexer.ts`, the runner. It owns a
  `book-index-queue.ts` state and loops while not paused:
  - pick `next()`;
  - wait for the reader-opening gate (the `readerOpeningStore` signal the 016 gate uses, at most 10 s);
  - `beginPart` (own write);
  - extract (T023), then count in the worker (T024);
  - `commitPart` (one host transaction);
  - emit `bookIndex` status `{ state: 'indexing', progress }`; `ready` / `noText` at the end.

  Events:
  - `readmate:foreground` with `active: false` pauses it after the running part; `active: true` resumes;
  - `readmate:memory-low` pauses it until the next `active` that follows a `background`, and emits the status
    `{ state: 'indexing', progress, paused: 'memoryLow' }` so open searches can say so (R11);
  - at start-up, a state with `attempts ≥ 2` on `attempt_part` → `skipPart(failed_twice)`; a `too_large` page →
    `skipPart` at once.

  It exposes `ensure(bookId)` (= `openBook`), `enqueue(bookId, importedAt)`, `remove(bookId)`, `onStatus`.
  - **Done (2026-12-05)**: `indexing/book-indexer.ts`. A part started twice without being done is skipped as the
    contract and the computer do (`attempts` reaches 2): after one kill, the next launch resumes at `next_part` and
    skips that part. A part that throws inside the app is retried once from `next_part`, then skipped. An extraction
    error stops the book until the next launch. `BookIndexStatusDto` gained `paused?: 'memoryLow'` (type only).
- [X] T026 Low-memory signal (research R10):
  - (a) In `source/app/platforms/native/modules/local-server/android/src/main/java/expo/modules/readmate/localserver/LocalServerModule.kt`
    register a `ComponentCallbacks2` on `appContext.reactContext` in `OnCreate` (unregister in `OnDestroy`). On
    `onTrimMemory(level >= TRIM_MEMORY_RUNNING_LOW)` while foreground, or on `onLowMemory()`, send the module event
    `memoryLow`. Declare `Events("memoryLow")`.
  - (b) In `source/app/platforms/native/host/local-server.ts` export `addMemoryLowListener`. In `host/lifecycle.ts`
    forward it as `send('lifecycle', { state: 'memoryLow' })`. Add `'memoryLow'` to the lifecycle payload type in
    `host/protocol.ts`.
  - (c) In `source/app/platforms/native/bridge/app.ts` dispatch `readmate:memory-low` for that state (do not run the
    flush handlers).
  - Add a test in `source/app/platforms/native/tests/bridge.test.ts` (memoryLow event → DOM event; background still
    flushes).
  - **Done**: already in the working copy (Kotlin `ComponentCallbacks2`, `addMemoryLowListener`, lifecycle
    `memoryLow`, `readmate:memory-low`, bridge test).
- [X] T027 Wire the indexer into the bridge:
  - (a) `source/app/platforms/native/bridge/book-index.ts` implements `bookIndex.ensure` (→ `indexer.ensure`, answers
    like Desktop's `EnsureBookIndexResult`) and `bookIndex.onStatus` (with `progress`);
  - (b) in `bridge/index.ts` replace `unavailableGroup('bookIndex')`, create the indexer in `startMobileBridge`, and
    at start-up enqueue ONLY the books whose state is `building` or has an old `rule_version` (by `imported_at`,
    newest first). A book with no state row (imported before this feature) is NOT enqueued at start-up: it is indexed
    when first opened, through (e) (FR-006a);
  - (c) in `bridge/import.ts`, after a successful `runJob`, `indexer.enqueue(bookId, importedAt)`;
  - (d) in the remove-book path call `indexer.remove(bookId)` BEFORE the delete;
  - (e) make sure the phone reader calls `bookIndexApi.ensure(bookId)` on open: reuse
    `source/app/screens/Reader/logic/hooks/useBookIndexing.ts` from `MobileReaderScreen.tsx` if it is not called
    there yet.

  Add `source/app/platforms/native/tests/book-indexer.test.ts` with a fake text source + fake worker on
  `node:sqlite`. It checks:
  - the order (open book first);
  - pause on background or memory-low after the running part;
  - resume at `next_part` after a simulated kill between `beginPart` and `commitPart`;
  - two kills → skipped;
  - remove during a run → no rows left;
  - at start-up a book with no state row is not enqueued, a `building` one is.
  - **Done (2026-12-05)**: `bridge/book-index.ts`; `BridgeContext.bookIndexer`; start-up `resumeAtStartup()`; import
    enqueues after the row is saved; `removeBook` cancels first and `deleteCascade` now deletes `book_chunks` +
    `book_index_state` explicitly (the host transaction has no `foreign_keys`); `MobileReaderScreen` calls
    `useBookIndexing`. The bridge test suite builds the API with `autoIndex: false`. Tests:
    `tests/book-indexer.test.ts` (10).
- [X] T028 Checkpoint: `npm run sdk:test`, `npm run sdk:typecheck:tests`, `npm run mobile:test`, `npm run typecheck`,
  `npm run check:sqlite-fts`, `npm run build`, then `npm run dev` once and open an EPUB, a PDF and a Markdown book
  (Main must load its bundle with `mdVisibleText`), `npm run spike:search:index`, `npm run spike:wordcount:rule`. T003 – T009
  pass, Desktop starts, and both spikes pass.
  Accepted by the user on 2026-12-08 (the automatic checks as recorded at T054).

---

## Phase 3: User Story 1 — Search in the book (P1) 🎯 MVP

**Goal**: on the phone, the reader searches the open EPUB / PDF / TXT / Markdown book, sees every match with its
context and chapter / page, jumps to one with it marked, and moves with next / previous. Results appear while the book
is still being indexed. Both hosts match by FR-006g / FR-006h.

**Independent test**: quickstart.md rows SC-003, "Search while building", SC-503, SC-504, SC-505, "Scanned PDF", and
the spec's Independent Test (a word that appears several times in each format).

### Tests first

  - **Partial (2026-12-05)**: `sdk:test` 1638 / 1638, `mobile:test` 422 / 422, `sdk:typecheck:tests`, `typecheck`,
    `lint`, `check:sqlite-fts`, `check:boundaries`, `check:platform-adapters`, `build`, `build:web`,
    `check:build-split`, `spike:search:index` 28 / 28 and `spike:wordcount:rule` 12 / 12 pass. Left: `npm run dev`
    and opening an EPUB, a PDF and a Markdown book by hand (Main loading `mdVisibleText`).
- [X] T029 [P] [US1] Create `source/core/tests/search/book-search.test.ts` for the shared search core of T030, with an
  in-memory row source:
  - the total is exact;
  - `occurrence` / `chapterOccurrence` / `chapterMatchCount` are in reading order;
  - `wordIndex` uses `word_start` plus `countWords` before the match;
  - the snippet is split `before / match / after`;
  - paging (`offset` / `limit`) works;
  - `relevance` orders by the candidates' `bm25` when given, else by matches per chunk;
  - a query under 3 folded characters asks for the ordered scan.
- [X] T030 [P] [US1] Add a `search.searchBook` block to `source/app/platforms/native/tests/bridge.test.ts` (scan path):
  - the 12-match case of acceptance scenario 1 returns 12 matches with snippets and chapter indexes;
  - "no match" returns `totalMatches: 0`;
  - while the book is `building`, the result carries `index: { state: 'building', partsDone, partsTotal }` and the
    matches of the done parts;
  - while the indexer is paused by `memoryLow`, `index.state` is `paused` and the parts not done are not read;
  - skipped parts give `notSearched: { count, unit }` (`page` for a PDF, `section` otherwise);
  - a scan answered in windows: `scan.next` advances, `scanFrom = next` continues, `next: null` at the end with exact
    totals (Stop = no further call);
  - an unknown book returns `error`.

### Implementation

- [X] T031 [US1] Create `source/core/src/search/book-search.ts`: `searchBookChunks({ query, options, order, offset,
  limit }, rows)`. `rows` is an async source with `candidates(trigramExpr)` (may be absent) and
  `scan(fromChunkIndex, pageSize)`. The function builds the matcher (T015) with `wordBoundaries` per chunk (context
  from the chunk's `word_langs`), counts exactly, and builds the `BookSearchMatchDto` fields (snippets of about 60
  characters each side). Export it from `source/core/src/search/index.ts`. T029 passes. Then rewrite
  `source/app/platforms/electron/search/book-search-query.ts` / `book-search-service.ts` to feed it from
  better-sqlite3 (T017 statements; `bm25` kept for `relevance`). Add `index?` (`building` / `paused`),
  `notSearched?: SkippedPartsDto`, `scan?: { next: number | null }` to `BookSearchResultDto` and `scanFrom?` to
  `BookSearchRequestDto` in `source/app/platforms/electron/ipc/api-types.ts` (data-model "DTOs"; Desktop answers in
  one call, `scan` absent), and update the `query` comment
  ("unicode61" → "trigram or ordered scan"). Add the Main files to `desktop-main-changes.json`.
- [X] T032 [US1] Create `source/app/platforms/native/bridge/search.ts`: `searchBook(request)` feeds
  `searchBookChunks` from `book-index-store.ts` (FTS candidates when `hasFts()` and the expression is not `null`,
  else the scan, answered in windows of about 200 chunks with `scan.next`). It answers from the done parts with
  `index: building` — or `index: paused` while the indexer is paused by `memoryLow`, without reading the parts not
  done (R11). For each skipped part it tries the T023 source for that part once, in memory only (not stored), and
  counts the parts that still fail into `notSearched` with their unit. A book with no text gives `noText`. Replace `unavailableGroup('search')` in `bridge/index.ts`.
  T030 passes.
- [X] T033 [US1] `source/app/screens/Reader/logic/search/bookSearchStore.ts`:
  - while the last result has `index.state` `building` or `paused`, re-run the current query on each
    `bookIndexApi.onStatus` `progress` of this book, throttled to 1 s, keeping the scroll position of the list;
  - when a result has `scan.next !== null`, request the next window (`scanFrom = next`) and append, until `null`;
  - add `stop()`: no further window or re-run for the current query, the matches found so far stay, `status` becomes
    `stopped` (a new submit starts over);
  - expose `indexProgress`, `indexPaused`, `notSearched` and `searching` for the panels;
  - `handleIndexStatus` also takes `progress` and `paused`.

  No Desktop behaviour change: Desktop never returns `building`, `paused` or `scan`.
- [X] T034 [US1] TXT and Markdown search surfaces (both hosts gain them):
  - (a) In `source/app/components/reader/renderers/txt/TxtRenderer.tsx` add the api `setSearchHighlights(matcher |
    null)` (paint every hit through the same backdrop as annotation marks, in the search colour of
    `EpubRenderer.setSearchHighlights`) and `goToSearchMatch({ occurrence, count })` (re-find the `occurrence`-th hit
    of the matcher in the canonical text, `scrollToOffset`, then mark it as current).
  - (b) In `source/app/components/reader/renderers/md/MdRenderer.tsx` add the same two methods over the rendered text
    of heading section `chapterIndex` (section `s` = after heading `s − 1`; mount the rest first like
    `scrollToHeading`), using the same Range / highlight mechanism as the EPUB renderer.
  - (c) In `source/app/screens/Reader/logic/hooks/useReaderSearch.ts` add `txtSearchSurface` / `mdSearchSurface`
    (chapter labels: TXT `[]`; Markdown the heading texts with "Start" for section 0), selected by new options
    `isTxtSurface` / `txtApiRef` / `isMdSurface` / `mdApiRef`, and pass them from `ReaderScreen.tsx`.
- [X] T035 [US1] Phone surface: in `source/app/screens/Reader/phone/logic/readingSurface.ts` add
  `search: { open(): void; close(): void; isOpen: boolean }`. In `useReadingSurface.tsx` call `useReaderSearch` with
  the format's api ref (the only per-format branch), `searchOpen` from the chrome layer `search`, and the sheet's
  query / submit id.
- [X] T036 [P] [US1] In `source/core/src/app-models/phone-reader-chrome.ts` add `ChromeLayer` `'search'` (comment:
  spec 020-5; Back closes it; the match bar is not a layer). In `phone-reader-tools.ts` ship `search`
  (`shippedOnPhone: true`, all four formats, kind `action`: a tap opens the sheet, no chip). Update
  `source/core/tests/app-models/phone-reader-tools.test.ts` / `phone-reader-chrome.test.ts`.
- [X] T037 [US1] Create `source/app/screens/Reader/phone/components/MobileSearchSheet.tsx` (contracts §5), on
  `MobileSheet`, layer `search`, `useBackClose`:
  - the query field at the top with `enterKeyHint="search"` (submit = Enter or the search button), kept above the
    keyboard with `useKeyboardOverlap` (acceptance 4);
  - an options row of three 44 pt toggles: Match case, Match diacritics, Whole words (`bookSearchStore.options`);
  - the status line: "Indexing… n / m" while `building`; "N sections not searched yet — low memory" while `paused`;
    "n results"; "N pages / sections not searched";
  - a 44 pt "Stop" button while `searching` (`bookSearchStore.stop()`; edge case "the search can be stopped");
  - a virtualised results list: snippet with the match in bold, chapter / page label from `chapterLabels()`;
    "Load more" when `hasMore`;
  - empty state "No results for “…”" with the query kept;
  - "This book has no searchable text" for `noText`;
  - tapping a result: `goToMatch`, close the sheet, show the match bar.
- [X] T038 [US1] Create `source/app/screens/Reader/phone/components/MobileSearchMatchBar.tsx`: shown at the top while
  the store has results and the sheet is closed. It contains "n of N", Previous / Next (the store's
  `goPrevious` / `goNext`, 44 pt), a tap on the text to reopen the sheet with the same results, and ✕ to clear
  (`paint(null)`). It sits under `MobileActiveToolChip` and never covers the page's top tap zone more than the chip
  does. Mount it and the sheet in `source/app/screens/Reader/phone/MobileReaderScreen.tsx`; the Tools panel's Search
  row opens the sheet.
- [X] T039 [P] [US1] Strings. In `source/core/src/i18n/catalogue/en/reader-phone.ts` and `vi/reader-phone.ts` add
  `search: { title, placeholder, submit, matchCase, matchDiacritics, wholeWords, indexing, pausedLowMemory, results,
  notSearchedPages, notSearchedSections, stop, noResults, noText, loadMore, matchOf, previous, next, clear }`. EN and VI
  (no "bạn"):

  | Key | EN | VI |
  |---|---|---|
  | `title` | Search in book | Tìm trong sách |
  | `placeholder` | Word or phrase | Từ hoặc cụm từ |
  | `submit` | Search | Tìm |
  | `matchCase` | Match case | Phân biệt hoa thường |
  | `matchDiacritics` | Match diacritics | Phân biệt dấu |
  | `wholeWords` | Whole words | Nguyên từ |
  | `indexing` | Indexing… {done} / {total} | Đang lập chỉ mục… {done} / {total} |
  | `results` | `{ one: "{count} result", other: "{count} results" }` | `{count} kết quả` |
  | `pausedLowMemory` | `{ one: "{count} section not searched yet — low memory", other: "{count} sections not searched yet — low memory" }` | `{count} phần chưa được tìm — máy thiếu bộ nhớ` |
  | `notSearchedPages` | `{ one: "{count} page not searched", other: "{count} pages not searched" }` | `{count} trang chưa được tìm` |
  | `notSearchedSections` | `{ one: "{count} section not searched", other: "{count} sections not searched" }` | `{count} phần chưa được tìm` |
  | `stop` | Stop | Dừng |
  | `noResults` | No results for “{query}” | Không có kết quả cho “{query}” |
  | `noText` | This book has no searchable text | Sách này không có chữ để tìm |
  | `loadMore` | Load more | Xem thêm |
  | `matchOf` | {index} of {total} | {index} / {total} |
  | `previous` | Previous | Trước |
  | `next` | Next | Sau |
  | `clear` | Clear search | Xoá tìm kiếm |

  Reuse the computer's `reader-chrome` search labels where the key already exists instead of duplicating it.
- [X] T040 [US1] Desktop search panel: in `source/app/screens/Reader/components/chrome/ReaderSearchPanel.tsx` show
  `notSearched` when present, by its unit (add `notSearchedPages` / `notSearchedSections` to the `reader-chrome`
  catalogue with the T039 wording). Nothing else changes in the panel.
- [X] T041 [US1] Checkpoint: `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run lint`,
  `npm run spike:search:index`. On the phone, run the quickstart.md rows SC-003, "Search while building", SC-503,
  SC-504, SC-505, "Scanned PDF", "Stop a search" and "Low-memory search", and the spec's Independent Test in all four formats. Note the rows that cannot be
  run here.
  Accepted by the user on 2026-12-08: Search works on the phone; per-row figures not recorded.

---

## Phase 4: User Story 2 — Word count (P2)

**Goal**: the phone shows the book's and the current chapter's word counts under the shared rule, with a per-language
breakdown for books in several languages. The computer's Word count shows the same figures.

**Independent test**: quickstart.md rows SC-501, "Word count UI", SC-506, plus acceptance scenarios 1 – 3 of US2.

### Tests first

- [X] T042 [P] [US2] Create `source/core/tests/app-models/word-count-view.test.ts` for `word-count-view.ts`:
  - one language: `byLanguage` is hidden;
  - two languages: rows sorted by words (descending), adding up to the total, for the book and for the chapter;
  - `und-Latn` / `und-Han` rows get a script label key;
  - `notCounted` `{ count, unit }` passes through (`count` 0 → no line);
  - the `indexing` state carries `partsDone / partsTotal`.

  Then add the chapter-range helper: EPUB spine `[i, i]`; PDF outline entry → page range, or the current page with
  `labelKind: 'page'` when there is no outline; Markdown section; TXT `null`.
- [X] T043 [P] [US2] Add a `wordCount.getStats` block to `source/app/platforms/native/tests/bridge.test.ts`:
  - `ok` with `words`, `byLanguage` and `chapter` for a range;
  - `indexing` with progress while `building`;
  - `notCounted: { count: 1, unit: 'section' }` after a skipped EPUB part, `unit: 'page'` for a PDF;
  - `noText` / `unsupported` / `error` shapes like Desktop's.

### Implementation

- [X] T044 [US2] Create `source/core/src/app-models/word-count-view.ts` (`toWordCountView(dto, uiLanguage)` and
  `chapterRangeFor(format, place)`), exported from `app-models/index.ts`. T042 passes.
- [X] T045 [US2] Desktop:
  - `source/app/platforms/electron/wordcount/word-count-service.ts` / `word-count-query.ts`:
    `getStats(bookId, range?)`; `words` = the state's total under `WORD_RULE_VERSION`; `byLanguage` from T017's
    totals; `chapter` for `range`; `notCounted` (count + unit) from `skipped_json`; characters / lines unchanged;
  - extend `WordCountStatsDto` in `api-types.ts`, the preload signature `getStats(bookId, range?)` and
    `source/app/bridge/wordCount.ts`;
  - add the Main files to `desktop-main-changes.json`.
- [X] T046 [US2] Create `source/app/platforms/native/bridge/word-count.ts`: `getStats(bookId, range?)` from
  `book-index-store.ts` (`indexing` + progress while `building`; characters / lines from the chunk text like
  Desktop). Replace `unavailableGroup('wordCount')` in `bridge/index.ts`. T043 passes.
- [X] T047 [US2] `source/app/screens/Reader/logic/wordCount/wordCountStore.ts`:
  - take the current place (`chapterRangeFor` from the reader's `readerPlace` inputs) and pass `range`;
  - refresh on `bookIndexApi.onStatus` `progress` (throttled to 1 s) while `indexing`, and once on `ready`;
  - expose `toWordCountView` for both UIs.
- [X] T048 [US2] Desktop panel `source/app/screens/Reader/components/chrome/WordCountPanel.tsx`:
  - the "Words" row shows the new figure;
  - add a "This chapter" (or "This page") row and an expandable "By language" list (only with 2 or more languages;
    names from `Intl.DisplayNames([uiLanguage], { type: 'language' })`, script names from the catalogue);
  - add "N pages / sections not counted" by unit;
  - keep the other rows as they are.
- [X] T049 [US2] Create `source/app/screens/Reader/phone/components/MobileWordCountSheet.tsx` on `MobileSheet`,
  layer `wordCount`, `useBackClose`. It shows:
  - the book total and the chapter total in large type;
  - the "By language" disclosure row (44 pt, `aria-expanded`) listing language and count for the book and the
    chapter;
  - "Still counting… n / m" with live updates (acceptance 3), and "N pages / sections not counted";
  - "This book has no text to count" for `noText`.

  Add `ChromeLayer` `'wordCount'` in `phone-reader-chrome.ts`, ship `wordCount` in `phone-reader-tools.ts` (kind
  `action`, all four formats) and update their tests. Mount the sheet in `MobileReaderScreen.tsx`; the Tools panel's
  Word count row opens it.
- [X] T050 [P] [US2] Strings:
  - `reader-phone.ts` `wordCount: { title, book, chapter, page, byLanguage, counting, notCountedPages,
    notCountedSections, noText }`:

    | Key | EN | VI |
    |---|---|---|
    | `title` | Word count | Số từ |
    | `book` | Whole book | Cả cuốn |
    | `chapter` | This chapter | Chương này |
    | `page` | This page | Trang này |
    | `byLanguage` | By language | Theo ngôn ngữ |
    | `counting` | Still counting… {done} / {total} | Đang đếm… {done} / {total} |
    | `notCountedPages` | `{ one: "{count} page not counted", other: "{count} pages not counted" }` | `{count} trang chưa được đếm` |
    | `notCountedSections` | `{ one: "{count} section not counted", other: "{count} sections not counted" }` | `{count} phần chưa được đếm` |
    | `noText` | This book has no text to count | Sách này không có chữ để đếm |

  - `reader-chrome.ts` (Desktop panel): `thisChapter`, `thisPage`, `byLanguage`, `notCountedPages`,
    `notCountedSections` with the same wording;
  - script names `{ Latn, Han, Hira, Kana, Hang, Thai, Laoo, Khmr, Mymr, Cyrl, Grek, Arab, Hebr, Deva, Other }` in
    both catalogues (EN "Latin script" … ; VI "Chữ Latinh" …).
- [X] T051 [US2] Checkpoint: `npm run sdk:test`, `npm run mobile:test`, `npm run typecheck`, `npm run lint`,
  `npm run spike:wordcount:rule`. On the phone and the computer, run the quickstart.md rows SC-501, "Word count UI",
  "Nav / title page", "TXT edited (computer)", "Part timing" and SC-506 (memory, foreground only, resume, low memory,
  queue order). Note the rows that cannot be run here.
  Accepted by the user on 2026-12-08: Word count works on the phone and the computer; per-row figures not recorded.

---

## Phase 5: Polish & cross-cutting

- [X] T052 [P] Create `docs/implementation_plan/book_index.md`: the word rule (R2 – R5), the matcher (R6), the storage
  (R7, migrations 031 / 002, FTS5 required + `app_meta` flag + `check:sqlite-fts`), the phone indexer (queue, gates, per-part transactions, attempts, memoryLow, the
  64 MB construction), the computer's changes, the trial result, and the spikes. Add a "Search and Word count (spec
  020-5)" section to `docs/implementation_plan/phone_reader.md` pointing to it.
- [X] T053 [P] Update `CLAUDE.md`:
  - a short paragraph "Book text index, Search and Word count (spec 020-5)": one word rule in core `text/words/`,
    trigram FTS + ordered scan, `book_index_state`, the phone indexer under `platforms/native/indexing/` (foreground
    only, 64 MB), `memoryLow` host event, no new IPC channel;
  - the migrations range "001–031";
  - the Mobile bridge groups now including `bookIndex` / `search` / `wordCount`;
  - the two new spikes.
- [X] T054 Run `npm run check` and `npm run check:desktop-baseline`. Confirm `git diff --stat` shows no change to the
  annotation sync, import or TXT edit paths beyond the planned files.
  Result (2026-12-08): typecheck, lint, sdk:test (1753), boundaries, sqlite-fts, store checks, build, build:web,
  build-split pass. Not green for reasons outside 020-5: check:single-install (another agent's worktree under
  `.claude/worktrees/`), mobile:test (ads.config.json local edit; 020-6 read-aloud-surface-pure), and
  check:desktop-baseline flags the planned migration 031 only (every Main file change approved).
- [X] T055 Set **Status** in `specs/020-phone-reader-tools/020-5-search-word-count/spec.md` to "Implemented" (with the
  trial result and the device rows still open), then commit and push to the working branch.

---

## Dependencies & execution order

- **Order**: Phase 1 → Phase 2 → US1 → US2 → Phase 5. US2 depends only on Phase 2 and T047's store, so it can start in
  parallel with US1 once T028 passes.
- **Phase 2**:
  - T002 before T005 and T011;
  - tests T003 – T009 in parallel;
  - T010 → T011 → T012 → T013 → T014; T015 after T012; T016 in parallel;
  - T017 → T018; T019 after T013 – T017; T020 after T019;
  - T021 → **T022 (device trial)**. It does not block the code (both paths are built) but must be recorded before
    release;
  - T023 after T013 / T014; T024 after T014 / T015; T025 after T016, T018, T023, T024; T026 in parallel; T027 after
    T025 / T026; T028.
- **US1**: T029 ∥ T030 → T031 → T032 → T033 → T034 → T035 → T036 ∥ T039 → T037 → T038 → T040 → T041.
- **US2**: T042 ∥ T043 → T044 → T045 ∥ T046 → T047 → T048 ∥ T049 → T050 → T051.
- **Phase 5**: T052 ∥ T053 → T054 → T055.

## Parallel examples

```text
# Phase 2 tests
T003 word-rule.test.ts · T004 passage-language.test.ts · T005 reference-passages.test.ts · T006 text-search.test.ts ·
T007 html-to-text.test.ts · T008 book-index-queue.test.ts · T009 book-index-store.test.ts
# Phase 2 implementation
T010 script-runs / passage-language · T016 book-index-queue.ts · T026 memoryLow (Kotlin + host + bridge)
# US1
T029 book-search.test.ts · T030 bridge search tests · T036 chrome / tools · T039 strings
# US2
T042 word-count-view.test.ts · T043 bridge word-count tests · T048 Desktop panel · T050 strings
```

## Implementation strategy

1. **Rule and storage first.** Phase 2 delivers one word rule, one matcher, one storage layout, and the indexer on
   both hosts, all tested before any UI. The device trial (T022) is recorded there. Without a device, the code still
   ships both paths, and the trial row stays open.
2. **MVP** = Phase 2 + US1 (T001 – T041): Search on the phone in all four formats, with the computer on the same
   matching.
3. **Increment**: US2 (Word count on both hosts, with the chapter and the breakdown).
4. After each story, check the device with quickstart.md; then Polish.
