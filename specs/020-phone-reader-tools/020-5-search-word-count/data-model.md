# Data Model: 020-5 — Search in the book and Word count

The same layout is used on both hosts: Desktop migration `031_book_index_v2.sql` and Mobile migration
`002_book_index.sql`. The statements are shared in core `db/book-index/statements.ts`. Everything here is **derived
data**: it can be dropped and rebuilt from the book file at any time, and the book file is never written.

## `book_chunks` (existing; Desktop 021, Mobile new)

| Column | Type | Rule |
|---|---|---|
| `seq` | INTEGER PK | rowid alias. The FTS row has the same rowid. |
| `id` | TEXT UNIQUE | deterministic hash (book, chunk index, content), as today |
| `book_id` | TEXT FK → `books` ON DELETE CASCADE | |
| `chunk_index` | INTEGER | 0-based, reading order. Unique with `book_id`. Continuous across parts. |
| `part_index` | INTEGER **new** | the part that wrote this chunk (R9). Every chunk of a part is written in that part's transaction. |
| `content` | TEXT | **original** extracted text (visible text only, R5) |
| `location_start` / `location_end` | TEXT | `text-offset` JSON with `chapterIndex` (EPUB spine / PDF page / MD section / TXT 0) |
| `word_start` | INTEGER | words in the book before this chunk, under `WORD_RULE_VERSION` |
| `word_count` | INTEGER | words in this chunk (R2) |
| `word_langs` | TEXT **new** | JSON `{ "<lang>": words }`. The values add up to `word_count`. `<lang>` is a BCP 47 tag, or `und-<Script>`. |
| `embedding`, `created_at` | | unchanged |

**Rule**: a chunk never crosses a `chapterIndex` (already true in `chunkParagraphs`) or a part.

## `book_chunks_fts` (rebuilt)

`fts5(content, content='', contentless_delete=1, tokenize='trigram case_sensitive 0 remove_diacritics 1')`.

- Its `rowid` is `book_chunks.seq`. Its `content` is `foldForSearch(chunk.content)` (NFKC), written by the part's
  transaction, never by a trigger.
- The trigger `book_chunks_fts_after_delete` deletes `rowid = old.seq`. It also fires through the `books` cascade.
- It is **required** (decision 2026-12-04): migrations 031 / 002 always create it, and write the flag row below.

## `app_meta` (new; shared config, both hosts)

| Column | Type | Rule |
|---|---|---|
| `key` | TEXT PK | dotted name, e.g. `book_index.fts` |
| `value` | TEXT NOT NULL | for `book_index.fts`: `'trigram'` |

The search code reads `book_index.fts`: present → FTS candidates; absent → the ordered scan. In production it is always
present (FTS5 is required, and a build check enforces it); only the Mobile tests run without it (their `node:sqlite`
has no FTS5).

## `book_index_state` (new)

| Column | Type | Rule |
|---|---|---|
| `book_id` | TEXT PK FK → `books` ON DELETE CASCADE | |
| `rule_version` | INTEGER | `WORD_RULE_VERSION` used. A different value means the book's chunks are deleted and rebuilt. |
| `status` | TEXT | `building` · `ready` · `no_text` · `unsupported` (a book with no row = not built) |
| `parts_total` | INTEGER NULL | known once the book's structure is read (EPUB spine size after splitting, PDF page count, TXT / MD part plan) |
| `next_part` | INTEGER | first part not yet written. Resume starts here (FR-006a). |
| `attempt_part` / `attempts` | INTEGER NULL / INTEGER | the part in progress and how many times it was started. Raised **before** a part starts, in its own write; cleared when the part commits (R9). |
| `skipped_json` | TEXT | JSON `[{ part, chapterIndex, unit: 'page' \| 'section', reason: 'too_large' \| 'failed_twice' }]` (`page` for a PDF, `section` otherwise) |
| `updated_at` | TEXT | ISO time |

### State transitions

```text
(no row) ──enqueue / first run──▶ building(next_part=0)
building ──part commits──▶ building(next_part+1)
building ──part over limit, or attempts reach 2──▶ building(skipped += part, next_part+1)
building ──last part done──▶ ready   (or no_text when no part had any text; unsupported for formats without an extractor)
any ──rule_version differs, or the TXT text was edited (computer `txt:commit` today; 020-9 on the phone)──▶ chunks deleted, row reset to building(next_part=0)
any ──book removed──▶ rows gone (cascade)
```

## Pure models (core)

- **WordSpan** `{ start, end, lang, script }`: one word of the word rule (FR-006e, FR-006f). `wordSpans`, `countWords`
  and `wordBoundaries` are all derived from it.
- **PassageLanguage**: `{ declared?, book?, recognised }`, resolved in the order of R4.
- **SearchFold** `{ folded: string, map: Uint32Array }`: the NFKC-folded text, plus a map from folded positions to
  original positions (R6).
- **BookIndexQueue** `{ items: { bookId, importedAt, priority: 'open' \| 'normal' }[], running?: { bookId, part } }`.
  Pure transitions: `enqueue`, `openBook`, `partDone`, `pause(reason)`, `resume`. The order follows R8.
- **WordCountView** `{ total, chapter?, byLanguage[] (shown only when there are 2 or more), notCounted, state }`,
  derived from the stats DTO (R12).

## DTOs (no new channel; fields added)

- `BookSearchResultDto.ok` adds
  `index?: { state: 'building' | 'paused'; partsDone: number; partsTotal: number | null }` (`paused` = low-memory
  pause, R11) and `notSearched?: SkippedPartsDto`, where `SkippedPartsDto = { count: number; unit: 'page' | 'section' }`.
- **Stopping a search** (spec edge case "the search can be stopped"): `BookSearchRequestDto` adds `scanFrom?: number`
  (the chunk index where an ordered scan resumes) and the `ok` result adds `scan?: { next: number | null }`. A host may
  answer a scan in windows (`next` = the chunk index to continue from; `null` = the whole book was scanned, totals are
  exact). The store keeps calling with `scanFrom = next` and appending; **Stop** means it makes no further call and
  keeps the matches it has. FTS-backed queries and Desktop answer in one call (`scan` absent).
- `WordCountStatsDto.ok` adds:
  - `chapter?: { label: string; words: number; byLanguage: { lang: string; words: number }[] }` (the renderer passes
    the range);
  - `byLanguage: { lang: string; words: number }[]`;
  - `notCounted: SkippedPartsDto` (`count` 0 when nothing was skipped).
- `WordCountStatsDto` adds the state
  `{ state: 'indexing'; partsDone?: number; partsTotal?: number | null }`.
- `BookIndexStatusDto` adds `progress?: { partsDone: number; partsTotal: number | null }` (emitted after each part on
  the phone).

The full shapes are in [contracts/book-index.md](contracts/book-index.md).
