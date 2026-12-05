# Contract: book text index, word rule, search and word count (020-5)

The rules here are shared by both hosts. Desktop implements them in Main plus its chunk worker; Mobile implements them
in the WebView indexer and the bridge. Storage is described in [data-model.md](../data-model.md).

## 1. Core API (`@core`)

```ts
// text/words/word-rule.ts
export const WORD_RULE_VERSION: number
export interface WordContext { declaredLangs?: readonly LangSpan[]; bookLang?: string }
export interface LangSpan { start: number; end: number; lang: string }
export interface WordSpan { start: number; end: number; lang: string; script: string }
/** The word lists, loaded lazily (R3 Vietnamese, R2 update 2026-12-04 Thai). */
export interface WordDictionaries { vi?: VietnameseDictionary; th?: ThaiDictionary }
export function wordSpans(paragraph: string, context: WordContext, dicts?: WordDictionaries): WordSpan[]
export function countWords(paragraph: string, context: WordContext, dicts?: WordDictionaries): { total: number; byLang: Record<string, number> }
/** Offsets where "Whole words" may start / end a match. Vietnamese runs also include syllable boundaries. */
export function wordBoundaries(text: string, context: WordContext, dicts?: WordDictionaries): ReadonlySet<number>
/** Which lists a paragraph needs (`vi` for a Vietnamese run, `th` for a Thai one), and loading them. */
export function dictionariesNeeded(paragraph: string, context: WordContext): Set<'vi' | 'th'>
export function loadWordDictionaries(languages: Iterable<'vi' | 'th'>, into?: WordDictionaries): Promise<WordDictionaries>
export function loadVietnameseDictionary(): Promise<VietnameseDictionary>   // lazy relative import (R3)
export function loadThaiDictionary(): Promise<ThaiDictionary>               // lazy relative import (R2 update)

// search/text-search.ts (extended)
export function foldForSearch(text: string): { folded: string; map: Uint32Array }   // NFKC + offset map
export function toTrigramMatchExpression(query: TextSearchQuery): string | null      // null → under 3 folded chars: scan
export function createTextMatcher(query: TextSearchQuery, boundaries?: (text: string) => ReadonlySet<number>): TextMatcher

// app-models/book-index-queue.ts — pure; app-models/word-count-view.ts — pure
```

**Word rule guarantees** (FR-006e, FR-006f), each covered by a test:

| Input | Count |
|---|---|
| `học sinh đi học` | 3 (`học sinh` · `đi` · `học`) |
| `学生们在学习` (zh) | as ICU splits it (≈ 3 – 4); never 6 characters, never 1 run |
| `รวมถึง` (th, with the Thai list) | 1 (ICU's `รวม` · `ถึง` joined); `ใด ๆ` counts as `ใด`; `พ.ศ.` 1 |
| `well-known`, `don't`, `2026`, `3,5`, `https://a.b/c`, `x@y.vn` | 1 each |
| `— , ! … 😀 © ∑` standing alone | 0 |
| a run of an unknown script with no segmenter | 1 per character |

**Matcher guarantees** (FR-006g, FR-006h):

- The default finds the text anywhere: `学` inside `学生`, `ook` inside `book`.
- "Whole words" requires both ends of the match to be in `wordBoundaries`. Inside Vietnamese text, `học` matches inside
  `học sinh` but not inside `họcx`.
- Always equal: NFC and NFD forms; full-width and half-width forms; NFKC compatibility forms (ligatures, plus `²`,
  `①`, `㎏`; documented in R6).
- Never equal: hiragana and katakana; simplified and traditional Chinese characters.
- Match case and Match diacritics are off by default.

## 2. Host API (`window.api`; same group shapes on both hosts)

| Group.method | Change |
|---|---|
| `bookIndex.ensure(bookId)` | Mobile: implemented (enqueue with priority `open`). Desktop: unchanged. |
| `bookIndex.onStatus(handler)` | Mobile: implemented. Both hosts: `progress?` field added. |
| `search.searchBook(request)` | Mobile: implemented. Both hosts: new matching (§1); `index?` (`building` / `paused`) and `notSearched?` in the result. Shorter than 3 folded characters → ordered scan (also when the `app_meta` FTS flag is absent: Mobile tests only). |
| `wordCount.getStats(bookId, range?)` | Mobile: implemented. Both hosts: new `range?: { kind: 'chapter'; from: number; to: number; label: string }` (chapterIndex range, chosen by the renderer per R12); `chapter?`, `byLanguage`, `notCounted` in the result; `indexing` carries progress. |

Stopping a search needs no channel: the phone answers an ordered scan in windows (`scanFrom` / `scan.next`,
data-model "Stopping a search"), and Stop means the store requests no further window.

Errors keep the current shapes (`unsupported`, `noText`, `error`). No new channel: `channels.ts`, `preload.ts` and
`bridge/*` change only through the types.

## 3. Phone host events

- `lifecycle { state: 'memoryLow' }`, new. It is sent by the host when the local-server module reports
  `onTrimMemory(≥ RUNNING_LOW)` or `onLowMemory()` while the app is in the foreground. The WebView dispatches it as
  `readmate:memory-low`.
- The existing `lifecycle background` / `active` events pause and resume the indexer. The existing
  `app.setReaderOpening` gate is honoured.

## 4. Phone indexer behaviour (FR-006a, FR-006i)

| Situation | Behaviour |
|---|---|
| An import finishes / a book with no `ready` index is opened | It is enqueued. The open book jumps the queue after the part in progress. |
| A book is opening | Wait (016 / 017 gate, at most 10 s). |
| App to background / screen off | Finish or drop the part in progress, then stop. Resume on `active`. |
| `memoryLow` | Stop after the part in progress. Resume on the next `active` after a background, or the next launch. |
| Part starts | `attempts` is raised in its own write. The part commits chunks, FTS rows, `word_langs`, `next_part` and clears `attempts` in ONE host transaction. |
| `attempts` reaches 2, or a page has more than 2 000 000 characters | The part is skipped (`skipped_json`) and the next part starts. |
| Book removed | Cascade. A running job for it is cancelled first. |
| TXT text edited (computer `txt:commit` today; 020-9 on the phone) | `resetBookIndex(bookId)`: chunks deleted, state reset, the book re-indexed from the EDITED text. |
| App start | Only books whose state is `building` or has an old `rule_version` are enqueued. A book with no state (imported before this feature) is indexed when it is first opened (`ensure`). |

## 5. Phone UI

- **Tools**: `search` and `wordCount` are shipped (`shippedOnPhone: true`) for EPUB, PDF, TXT and Markdown.
- **Search sheet** (chrome layer `search`; Back closes it):
  - the query field at the top, kept above the keyboard;
  - an options row: Match case · Match diacritics · Whole words;
  - the results list (snippet with the match emphasised, chapter or page label, "n results"), filled progressively;
  - an "Indexing… n / m" line while the index is building; "N sections not searched yet — low memory" during a
    low-memory pause; "N pages / sections not searched" when parts were skipped;
  - a "Stop" button while a search is running (it keeps the results found so far);
  - "No results for …" with the query kept.
- **Tapping a result** closes the sheet and shows the match bar: "n of N", Previous / Next, and a tap to reopen the
  sheet with the same results. The match is marked through the computer's per-format `BookSearchSurface`.
- **Word count sheet** (layer `wordCount`):
  - the book's total and the current chapter (or "This page" for a PDF without an outline);
  - a "By language" row that expands when there are 2 or more languages;
  - "Still counting… n / m" with live updates, and "N pages / sections not counted".
- All strings are in `catalogue/{en,vi}/reader-phone.ts`. Controls are at least 44 pt and named.

## 6. Computer UI

- **Word count panel**: the "Words" figure follows the new rule; "This chapter" and "By language" are added; characters
  and lines are unchanged.
- **Search panel**: the same options. "Found anywhere" is the new default behaviour.
