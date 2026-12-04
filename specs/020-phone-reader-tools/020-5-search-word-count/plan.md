# Implementation Plan: 020-5 — Search in the book and Word count

**Branch**: `020-5-search-word-count` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-04 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-5-search-word-count/spec.md`

## Summary

The phone gets Search and Word count. Each book gets a text index on the phone, built in the background. Both hosts
switch to ONE word rule and ONE matching rule, so the same book gives the same counts and the same matches everywhere:

- words are counted per language, never as syllables (Vietnamese compounds count once; Chinese / Japanese / Thai / Lao /
  Khmer / Burmese are split into words);
- by default, Search finds the typed text anywhere, also inside unspaced text. "Whole words" uses the word rule, with
  Vietnamese syllable boundaries also counting as word boundaries;
- composed and decomposed accents, full-width and half-width forms, and ligatures always match each other.

How (research R1 – R14):

- **One core module for the word rule** (`text/words/`): the language of each passage, then `Intl.Segmenter` for
  unspaced scripts, a Vietnamese compound dictionary, and the number / URL / hyphen rules.
- **One core matcher**: an NFKC offset map, plus the existing case and diacritic regex, plus word-rule boundaries.
- **One storage layout on both hosts**: chunk rows with word counts per language; a contentless FTS5 `trigram` index
  over folded text; a per-book index state (parts done, attempts, skipped pages). Desktop gets migration 031, Mobile
  migration 002, and both share the statements in core.
- **On the phone, an indexer in the WebView**:
  - a pure core queue: one book at a time, the open book first, then the newest import;
  - I/O stays on the WebView's main thread: ranged reads from the local server, pdf.js one page at a time, the SQL
    bridge;
  - a dedicated Web Worker splits and counts the text. It is terminated after each book, so the dictionary and the
    segmenters are freed;
  - every part is written in one host transaction, with a crash-safe attempt counter;
  - the indexer only runs in the foreground, pauses on a low-memory signal, and stays within 64 MB by construction.
- **The computer keeps its index worker** but uses the same core rule and storage. Its Search moves to the new
  matching; its Word count "Words" figure moves to the new rule and gains the current chapter and the breakdown by
  language.

**The device trial comes first** (parent FR-023). It checks three things on a real mid-range Android phone: FTS5
`trigram` in the phone's SQLite, `Intl.Segmenter` word splitting in the WebView, and the 64 MB peak. **FTS5 is
required** (decision 2026-12-04): the migrations create the index unconditionally, a check fails the build when the
phone's SQLite is built without FTS5, and a failed trial is a build defect to fix, not a fallback. Whether the index is
there is recorded in a shared config table (`app_meta`), which also lets the Mobile tests (whose `node:sqlite` has no
FTS5) run the ordered-scan path.

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19 (shared UI), Kotlin (one listener in the existing local-server
module)

**Primary Dependencies**: core `text/` (`htmlToParagraphs`, `chunkParagraphs`), `search/text-search.ts`, `zip/ranged-zip.ts`,
`db/` ports; `Intl.Segmenter` (ES2022, ICU in Chromium / Electron's Node); pdf.js (`pdfjs-dist`; legacy build in the
WebView); expo-sqlite 58 (SQLite 3.53.3, `-DSQLITE_ENABLE_FTS5`); better-sqlite3 12 (SQLite 3.53.2); the computer's
`bookSearchStore`, `useReaderSearch`, `wordCountStore`; the 020-1 phone reader (Tools catalogue, chrome reducer, sheets)

**Storage**: SQLite on both hosts — `book_chunks` (+ `part_index`, `word_langs`), `book_chunks_fts` rebuilt as a
contentless `trigram` index, new `book_index_state`, new shared config table `app_meta` (`book_index.fts` flag; FTS5 required, enforced by `check:sqlite-fts`); Desktop migration 031, Mobile migration 002; statements shared in
core `db/book-index/`. No new IPC channel (DTO fields only)

**Testing**: vitest (core `tests/text/words/*`, `tests/search/*`, `tests/app-models/book-index-queue.test.ts`, reference
passages per language; Mobile `platforms/native/tests/*` on `node:sqlite`, which has no FTS5, so they cover the scan
path); Desktop spikes `spike:search:index` (real better-sqlite3: trigram, migration 031, the shared statements) and
`spike:wordcount:rule`; typecheck / lint; device trial + pass of
[quickstart.md](quickstart.md)

**Target Platform**: Mobile host (Android WebView). Desktop: Search matching + Word count "Words" figure + chapter /
breakdown (FR-006c, FR-006g, FR-006h); its indexing flow stays as it is

**Project Type**: shared React UI + platform-agnostic core (single project, spec 009)

**Performance Goals**: first results ≤ 2 s and jump ≤ 1 s in a 300-page book (SC-003); a part (≤ 200 000 characters)
is indexed and committed in ≤ 1 s on the trial phone so an open book's index fills quickly

**Constraints**: ≤ 64 MB peak over the app at rest on a 4 GB phone (FR-006i, SC-506); foreground only; offline; core
pure (R1 – R3: `Intl` is ECMAScript, no DOM / Node); no `.native` / `.electron` import outside `platforms/` (R12);
Hermes never runs the word rule (the indexer runs in the WebView); EN + VI strings; ≥ 44 pt controls

**Scale/Scope**: 2 tools shipped on the phone; 1 core word-rule module (+ a dictionary data module); matcher upgrade;
2 migrations; 1 phone indexer (queue, runner, worker); 2 phone sheets; Desktop word count panel + search query changes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template (no principles), so the project rules of `CLAUDE.md` are the
gate:

| Rule | Status |
|---|---|
| Core pure: word rule, language of a passage, matcher, queue rules, statements in `source/core/src` (no DOM / Node / React) | ✅ |
| Same marks / data as the computer: same extraction code (core), same chunker, same rule, same statements → SC-501 | ✅ |
| The book file is never written: the index is derived data in SQLite, rebuilt at will | ✅ |
| Renderer never gets a path: the phone indexer reads through the local server / bridge by `bookId` | ✅ |
| Phone reader structure (019 / 020-1): one surface (format branch), one chrome store (+ layers `search`, `wordCount`) | ✅ |
| Desktop: no new IPC channel; `searchBook` / `getStats` / `bookIndex:status` DTOs gain optional fields | ✅ |
| Main-process changes listed in `source/scripts/desktop-main-changes.json` (chunk worker, search, word count) | ✅ (task) |
| i18n: `catalogue/{en,vi}/reader-phone.ts` + `reader-chrome.ts`; language names from `Intl.DisplayNames` (data, not literals) | ✅ |
| Boundaries: Kotlin listener in the existing module; no new package (dictionary is in-repo data, licence recorded) | ✅ |

**Post-design re-check:** unchanged. No new IPC channel, no new package, no new store type. Two migrations, both on
derived data (dropping and rebuilding it is safe). ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-5-search-word-count/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/book-index.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/
├── text/words/                      # NEW: the ONE word rule (FR-006d – FR-006f)
│   ├── passage-language.ts          #   declared lang → book lang → script / Vietnamese letters (R4)
│   ├── script-runs.ts               #   split a paragraph into runs of one script + language
│   ├── word-rule.ts                 #   countWords / wordSpans / wordBoundaries, WORD_RULE_VERSION
│   ├── vietnamese-compounds.ts      #   longest match over syllables (R3)
│   └── data/vi-compounds.ts         #   dictionary data, lazily imported
├── text/html-to-text.ts             # + lang spans, hidden content and <rt>/<rp> dropped (R5)
├── text/pdf-page-text.ts            # NEW: moved from electron/chunking/pdf-text.ts (pdfPageText) — same on both hosts
├── text/chunk-text.ts               # + per-chunk word counts by language, part boundaries
├── text/text-stats.ts               # words via the new rule (characters / lines unchanged)
├── search/text-search.ts            # NFKC offset map, word-rule boundaries, trigram query builder (R6)
├── app-models/book-index-queue.ts   # NEW: queue order, gates, attempts, skip rules (R8, R9)
├── app-models/word-count-view.ts    # NEW: totals, chapter range, breakdown rows (R12)
├── app-models/phone-reader-tools.ts # search + wordCount shipped
├── app-models/phone-reader-chrome.ts# + layers search / wordCount
├── db/book-index/statements.ts      # NEW: shared SQL (chunks, FTS, state, stats)
├── db/desktop/migrations/031_book_index_v2.sql
├── db/mobile/migrations/002_book_index.sql
└── i18n/catalogue/{en,vi}/reader-phone.ts · reader-chrome.ts
source/core/tests/text/words/*  ·  tests/search/*  ·  tests/app-models/book-index-queue.test.ts  ·  tests/fixtures/word-count/*

source/app/platforms/electron/
├── chunking/*                       # worker uses core rule / pdf-page-text; writes parts + state + FTS rows
├── search/book-search-query.ts      # trigram candidates or ordered scan, core matcher
├── wordcount/*                      # chapter range + byLanguage + skipped
└── persistence/migrate.ts           # + 031

source/app/platforms/native/
├── indexing/                        # NEW (WebView side)
│   ├── book-indexer.ts              #   runner: gates, parts, host transactions, status events
│   ├── book-text-source.ts          #   EPUB (ranged zip) / PDF (pdf.js page by page) / TXT · MD (ranged decode)
│   └── book-index.worker.ts         #   chunk + count + fold (terminated after each book)
├── bridge/book-index.ts · search.ts · word-count.ts   # replace the three unavailable groups
├── stores/book-index-store.ts       # NEW: statements on the host SQL driver
├── db/migrate.ts                    # + 002
├── host/lifecycle.ts                # + memoryLow event
└── modules/local-server/android/…   # onTrimMemory → event

source/app/screens/Reader/
├── components/chrome/WordCountPanel.tsx      # chapter + breakdown + skipped (Desktop)
├── logic/search/bookSearchStore.ts           # partial-index refresh, skipped note
├── logic/wordCount/wordCountStore.ts         # chapter range, breakdown
└── phone/
    ├── components/MobileSearchSheet.tsx      # NEW
    ├── components/MobileSearchMatchBar.tsx   # NEW (n of N, previous / next, reopen)
    ├── components/MobileWordCountSheet.tsx   # NEW
    └── logic/useReadingSurface.tsx           # search adapter (the computer's useReaderSearch per format)
docs/implementation_plan/phone_reader.md · docs/implementation_plan/book_index.md (NEW) · CLAUDE.md
```

**Structure Decision**: single project (spec 009). The rules live in core. The storage statements are shared in core
`db/`. Indexing I/O is per host. The phone's UI sits next to the 020 reader and reuses the computer's search and word
count stores.

## Phases

- **Phase 0**: [research.md](research.md) — R1 – R14. Nothing is open: the trial (R1) confirms the required FTS5 index
  on a real phone; the ordered scan is only the path for queries shorter than 3 characters.
- **Phase 1**: [data-model.md](data-model.md), [contracts/book-index.md](contracts/book-index.md),
  [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order:

1. **Device trial page** (FTS5 trigram, `Intl.Segmenter`, memory baseline).
2. Core word rule, with reference passages (tests).
3. Matcher (tests).
4. Shared statements, then the two migrations, then the Desktop chunk worker, search and word count
   (`spike:search:index`, `spike:wordcount:rule`).
5. Mobile store and bridge groups (tests).
6. Phone indexer: queue, then text sources, then worker, then gates and memoryLow.
7. Phone sheets (search, match bar, word count).
8. Desktop panel (chapter, breakdown).
9. i18n, docs, device pass (SC-003, SC-501 – SC-506).

## Complexity Tracking

No violations.
