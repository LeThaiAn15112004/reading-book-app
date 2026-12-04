# Quickstart: validating 020-5 — Search in the book and Word count

What the data model and the contracts promise is in [data-model.md](data-model.md) and
[contracts/book-index.md](contracts/book-index.md). This page lists only how to check it.

## Prerequisites

- `npm install` at the repository root. `npm run check` is green.
- A mid-range Android phone with 4 GB of RAM, USB debugging on, and `adb` on the PATH. `npm run android` installs a
  build with the local server.
- Reference material:
  - 5 reference books (EPUB, PDF, TXT, Markdown, and one mixed Vietnamese + English + Chinese EPUB);
  - one 300-page and one 100-page book (SC-003);
  - a 1 000-page EPUB and a 1 000-page PDF (SC-506);
  - Chinese, Japanese and Thai books (SC-503);
  - one book that mixes NFC / NFD and full-width / half-width forms (SC-504).
- Reference passages of at least 1 000 words, split by hand, for Vietnamese, English, Chinese, Japanese and Thai.
  They live in `source/core/tests/fixtures/word-count/`, are public-domain texts, and record their source.

## 1. Device trial (do this first, parent FR-023)

1. Open the dev-build trial page at `/spike/book-index` (dev builds only).
2. Record in `trial-results.md`:
   - whether FTS5 `trigram` works (create, insert, match, delete);
   - `Intl.Segmenter` word output for the `zh` / `ja` / `th` / `lo` / `km` / `my` samples, and the WebView version;
   - memory at rest:
     `adb shell dumpsys meminfo com.<app id> | findstr "TOTAL PSS"` (Windows) or `| grep "TOTAL PSS"`.
3. FTS5 is required: if it fails, the build is defective (check `npm run check:sqlite-fts` and the `expo-sqlite`
   plugin options); fix it before release. There is no fallback.

## 2. Automated checks

```bash
npm run sdk:test            # word rule (incl. reference passages SC-502), matcher, queue, word-count view
npm run mobile:test         # Mobile store + bridge groups + indexer runner on node:sqlite (FTS stripped by the test helper → the scan path)
npm run check:sqlite-fts    # the phone build keeps FTS5 (expo-sqlite plugin options + build flag)
npm run spike:search:index  # Desktop: migration 031 on the real better-sqlite3, search modes, delete cascade
npm run spike:wordcount:rule # Desktop: chunk worker under the new rule, per-language totals, chapter ranges
npm run check
```

Expected results:

- Each language's passage is within 5 % of its hand count, and `học sinh` counts once.
- Matcher cases pass: `学` inside `学生` with Whole words off, and not with it on; `học` inside `học sinh` with Whole
  words on.
- In the indexer, a run killed mid-part resumes at that part; a part started twice is skipped; skipped parts are
  reported.

## 3. Device pass

| Check | Steps | Expected |
|---|---|---|
| SC-506 memory | Import the 1 000-page EPUB, then the PDF. Sample Total PSS every second until each index is `ready`. | Peak ≤ at-rest + 64 MB. No "app closed" events in `adb logcat`. |
| Foreground only | Start indexing the 1 000-page PDF, press Home for 1 minute, come back. | Progress does not move while in the background, then resumes at the next part. |
| Resume | Force-stop the app halfway, then reopen it. | Progress continues from the part reached, not from 0. |
| Low memory | `adb shell am send-trim-memory <pkg> RUNNING_LOW` while indexing. | Indexing stops after the current part and resumes after the next background → foreground. |
| Queue order | Import 10 books, then open the 7th. | The 7th is indexed next. The others follow newest first. |
| SC-003 | 300-page book, search a word that appears often. | First results ≤ 2 s; tap → the match is visible ≤ 1 s. |
| Search while building | Search a fresh 1 000-page book at once. | Results appear and grow; "Indexing… n / m" is shown; the panel stays usable. |
| SC-503 | Chinese / Japanese / Thai books: search a word that sits mid-sentence. | Same occurrences as a plain text scan, on the phone and on the computer. |
| SC-504 | The NFC / NFD and full-width / half-width book: type each form. | Every occurrence in both forms is found. |
| SC-505 | Vietnamese book, Whole words: `học`. Chinese book, Whole words: `学`. | `học sinh` is found and `họcx` is not; `学生` is not found. |
| SC-501 | The 5 reference books on the phone and on the computer. | Total, chapter and per-language counts are identical. |
| Word count UI | The mixed-language book. | Total, chapter, and a "By language" breakdown whose rows add up to the totals. |
| Scanned PDF | A PDF with no text layer. | Search says the book has no searchable text. |
| Stop a search | In the 1 000-page book, search `a` and press Stop. | The search stops at once; the results found so far stay. |
| Low-memory search | `adb shell am send-trim-memory <pkg> RUNNING_LOW` during indexing, then search. | "N sections not searched yet — low memory"; after background → foreground the results complete. |
| Nav / title page | An EPUB with a nav document in the spine and a linear title page. | The nav text is not counted; the title page is. |
| TXT edited (computer) | Edit a TXT book on the computer, then open Word count. | The count follows the edited text. |
| Part timing | Dev build with indexing timing on: index the 300-page EPUB. | Each part commits in ≤ 1 s (plan Performance Goals). |
| Book removed | Remove a book while it is being indexed. | Its job stops; no `book_chunks` / `book_index_state` rows remain. |
