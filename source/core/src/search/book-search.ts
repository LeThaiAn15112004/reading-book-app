/**
 * In-book search over the book text index, shared by both hosts (spec 020-5, T031; contracts/book-index.md §1 – §2).
 *
 * The host gives rows of `book_chunks` — FTS5 `trigram` candidates when it has them, else the chunks in reading order
 * (the ordered scan, for queries under 3 folded characters) — and this module finds the EXACT matches in them with the
 * shared matcher, numbers them in reading order (occurrence, rank inside the chapter, matches per chapter), and builds
 * the fields of a result row (word number, snippet). Pure: no SQL, no I/O.
 *
 * A scan may be answered in WINDOWS (the phone, so a search can be stopped): `collectBookSearchHits` with `maxChunks`
 * stops after about that many chunks and says where to continue; the caller renumbers what it accumulated with
 * `renumberBookSearchMatches`.
 */
import { wordBoundaries, wordSpans, type WordContext } from '../text/words/word-rule.js'
import { createTextMatcher, toTrigramMatchExpression, type TextMatcher, type TextSearchQuery } from './text-search.js'

/** One `book_chunks` row as search needs it. */
export interface BookSearchRow {
  chunkIndex: number
  /** EPUB spine index / 0-based PDF page / Markdown section / 0 for TXT (from `location_start`). */
  chapterIndex: number
  /** Words of the book before this chunk (`word_start`). */
  wordStart: number
  /** The original extracted text of the chunk. */
  content: string
  /** `word_langs`: the chunk's words per language. */
  wordLangs: Readonly<Record<string, number>>
  /** FTS5 `bm25()` of the chunk for the query (lower = more relevant); absent on the scan path. */
  score?: number
}

/** Where the rows come from. `candidates` may be absent (no FTS table): then every query scans. */
export interface BookSearchRowSource {
  /** Candidate chunks for a `toTrigramMatchExpression` phrase, in any order (all of them: totals are exact). */
  candidates?: (match: string) => Promise<readonly BookSearchRow[]> | readonly BookSearchRow[]
  /** Chunks in reading order from `fromChunkIndex`, at most `pageSize`; fewer (or none) at the end of the book. */
  scan: (fromChunkIndex: number, pageSize: number) => Promise<readonly BookSearchRow[]> | readonly BookSearchRow[]
}

/** One exact match, before it becomes a result row. */
export interface BookSearchHit {
  /** 1-based, reading order. */
  occurrence: number
  chunkIndex: number
  chapterIndex: number
  /** 0-based rank among the matches of the same chapter. */
  chapterOccurrence: number
  chapterMatchCount: number
  /** Relevance (lower = better): the chunk's `bm25`, or minus its number of matches on the scan path. */
  score: number
  /** The containing chunk (shared, not copied) and the match's offsets in its text. */
  row: BookSearchRow
  start: number
  end: number
}

/** The fields of a `BookSearchMatchDto`. */
export interface BookSearchMatchFields {
  occurrence: number
  wordIndex: number
  chunkIndex: number
  chapterIndex: number
  chapterOccurrence: number
  chapterMatchCount: number
  snippet: { before: string; match: string; after: string }
  score: number
}

export type BookSearchOrder = 'position' | 'relevance'

/** Chunks read per scan page. */
export const BOOK_SEARCH_SCAN_PAGE = 100
/** About this many characters of context on each side of a match. */
export const BOOK_SEARCH_SNIPPET_CHARS = 60

/** The `chapterIndex` of a `text-offset` location JSON (`location_start`); 0 when it is absent or malformed. */
export function chapterIndexOfLocation(json: string | null | undefined): number {
  if (!json) return 0
  try {
    const value = (JSON.parse(json) as { chapterIndex?: unknown } | null)?.chapterIndex
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
  } catch {
    return 0
  }
}

/**
 * The word-rule context of a chunk, from its `word_langs`: the language with the most words, when it is a real
 * language (an `und-<Script>` row says the language was not known).
 */
export function wordContextOfChunk(wordLangs: Readonly<Record<string, number>>): WordContext {
  let best: string | undefined
  let bestWords = 0
  for (const [lang, words] of Object.entries(wordLangs)) {
    if (words > bestWords && !lang.startsWith('und')) {
      best = lang
      bestWords = words
    }
  }
  return best ? { bookLang: best } : {}
}

/** The matcher of one chunk: "Whole words" asks the word rule of the chunk's language. */
function matcherFor(query: TextSearchQuery, row: BookSearchRow, cache: Map<string, TextMatcher>): TextMatcher {
  if (!query.options.wholeWords) {
    let plain = cache.get('')
    if (!plain) cache.set('', (plain = createTextMatcher(query)))
    return plain
  }
  const lang = wordContextOfChunk(row.wordLangs).bookLang ?? ''
  let matcher = cache.get(lang)
  if (!matcher) {
    const context: WordContext = lang ? { bookLang: lang } : {}
    matcher = createTextMatcher(query, (text) => wordBoundaries(text, context))
    cache.set(lang, matcher)
  }
  return matcher
}

/**
 * Whether the query can use the FTS5 `trigram` index: `null` = under 3 folded characters, the ordered scan answers it.
 */
export function bookSearchMatchExpression(query: TextSearchQuery): string | null {
  return toTrigramMatchExpression(query)
}

/** Every match in `rows` (sorted here into reading order), numbered from `firstOccurrence`. */
function matchRows(query: TextSearchQuery, rows: readonly BookSearchRow[], firstOccurrence = 1): BookSearchHit[] {
  const ordered = isInReadingOrder(rows) ? rows : [...rows].sort((a, b) => a.chunkIndex - b.chunkIndex)
  const matchers = new Map<string, TextMatcher>()
  const hits: BookSearchHit[] = []
  for (const row of ordered) {
    const found = matcherFor(query, row, matchers).find(row.content)
    if (found.length === 0) continue
    const score = row.score ?? -found.length
    for (const match of found) {
      hits.push({
        occurrence: firstOccurrence + hits.length,
        chunkIndex: row.chunkIndex,
        chapterIndex: row.chapterIndex,
        chapterOccurrence: 0,
        chapterMatchCount: 0,
        score,
        row,
        start: match.start,
        end: match.end,
      })
    }
  }
  return hits
}

function isInReadingOrder(rows: readonly BookSearchRow[]): boolean {
  for (let i = 1; i < rows.length; i++) if (rows[i]!.chunkIndex < rows[i - 1]!.chunkIndex) return false
  return true
}

/**
 * Numbers matches given in reading order: `occurrence` 1…n, `chapterOccurrence` and `chapterMatchCount` per chapter.
 * In place; returns the same array. Works on hits and on result rows alike (a window appended to earlier ones).
 */
export function renumberBookSearchMatches<
  T extends { occurrence: number; chapterIndex: number; chapterOccurrence: number; chapterMatchCount: number },
>(matches: T[]): T[] {
  const perChapter = new Map<number, number>()
  matches.forEach((match, i) => {
    match.occurrence = i + 1
    const rank = perChapter.get(match.chapterIndex) ?? 0
    match.chapterOccurrence = rank
    perChapter.set(match.chapterIndex, rank + 1)
  })
  for (const match of matches) match.chapterMatchCount = perChapter.get(match.chapterIndex) ?? 0
  return matches
}

export interface CollectOptions {
  /** Scan from this chunk index (a scan answered in windows). Default 0. */
  fromChunkIndex?: number
  /** Stop the scan after about this many chunks (at a page end) and report `next`. Default: the whole book. */
  maxChunks?: number
  /** Force the ordered scan (the host has no FTS table). */
  noIndex?: boolean
}

export interface CollectedHits {
  /** In reading order, numbered inside what was collected. */
  hits: BookSearchHit[]
  /** Where a windowed scan continues; null = the book was read to its end (or the FTS index answered). */
  next: number | null
  /** Whether the FTS candidates answered (`false` = the ordered scan). */
  usedIndex: boolean
}

/** Every exact match of `query` the source holds (or, for a windowed scan, of one window). */
export async function collectBookSearchHits(
  query: TextSearchQuery,
  source: BookSearchRowSource,
  options: CollectOptions = {},
): Promise<CollectedHits> {
  const expression = options.noIndex ? null : bookSearchMatchExpression(query)
  if (expression !== null && source.candidates) {
    const rows = await source.candidates(expression)
    return { hits: renumberBookSearchMatches(matchRows(query, rows)), next: null, usedIndex: true }
  }
  const rows: BookSearchRow[] = []
  let from = Math.max(0, Math.trunc(options.fromChunkIndex ?? 0))
  const limit = options.maxChunks ?? Number.POSITIVE_INFINITY
  let next: number | null = null
  for (;;) {
    const page = await source.scan(from, BOOK_SEARCH_SCAN_PAGE)
    for (const row of page) rows.push(row)
    if (page.length < BOOK_SEARCH_SCAN_PAGE) break
    from = page[page.length - 1]!.chunkIndex + 1
    if (rows.length >= limit) {
      next = from
      break
    }
  }
  // Rows are dropped right after matching: only the hits (and their chunks) stay.
  return { hits: renumberBookSearchMatches(matchRows(query, rows)), next, usedIndex: false }
}

/** Matches in the requested order; `relevance` is stable (equally relevant chunks keep reading order). */
export function orderBookSearchHits<T extends { score: number }>(hits: readonly T[], order: BookSearchOrder): readonly T[] {
  return order === 'relevance' ? [...hits].sort((a, b) => a.score - b.score) : hits
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ')
}

/** Context around a match, cut on spaces so the edges show no half words, split for emphasis without HTML. */
export function bookSearchSnippet(content: string, start: number, end: number, chars = BOOK_SEARCH_SNIPPET_CHARS): BookSearchMatchFields['snippet'] {
  let from = Math.max(0, start - chars)
  let to = Math.min(content.length, end + chars)
  if (from > 0) {
    const space = content.indexOf(' ', from)
    if (space !== -1 && space < start) from = space + 1
  }
  if (to < content.length) {
    const space = content.lastIndexOf(' ', to)
    if (space > end) to = space
  }
  return {
    before: (from > 0 ? '…' : '') + collapseWhitespace(content.slice(from, start)).trimStart(),
    match: collapseWhitespace(content.slice(start, end)),
    after: collapseWhitespace(content.slice(end, to)).trimEnd() + (to < content.length ? '…' : ''),
  }
}

/** Word starts of a chunk by the word rule, read once per chunk for all its matches. */
export type WordStartsCache = Map<BookSearchRow, number[]>

function wordStartsOf(row: BookSearchRow, cache?: WordStartsCache): number[] {
  let starts = cache?.get(row)
  if (!starts) {
    starts = wordSpans(row.content, wordContextOfChunk(row.wordLangs)).map((span) => span.start)
    cache?.set(row, starts)
  }
  return starts
}

/**
 * 1-based number of the match's first word in the whole book: the chunk's `word_start` plus the words of the chunk
 * that start before the match (by the word rule, in the chunk's language).
 */
export function bookSearchWordIndex(hit: Pick<BookSearchHit, 'row' | 'start'>, cache?: WordStartsCache): number {
  const starts = wordStartsOf(hit.row, cache)
  let lo = 0
  let hi = starts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid]! < hit.start) lo = mid + 1
    else hi = mid
  }
  return hit.row.wordStart + lo + 1
}

/** A result row (only built for the rows returned: "the" can have 100 000 matches in a long book). */
export function bookSearchMatchFields(hit: BookSearchHit, cache?: WordStartsCache): BookSearchMatchFields {
  return {
    occurrence: hit.occurrence,
    wordIndex: bookSearchWordIndex(hit, cache),
    chunkIndex: hit.chunkIndex,
    chapterIndex: hit.chapterIndex,
    chapterOccurrence: hit.chapterOccurrence,
    chapterMatchCount: hit.chapterMatchCount,
    snippet: bookSearchSnippet(hit.row.content, hit.start, hit.end),
    score: hit.score,
  }
}

/** Result rows of many hits, segmenting each chunk once. */
export function bookSearchMatchFieldsList(hits: readonly BookSearchHit[]): BookSearchMatchFields[] {
  const cache: WordStartsCache = new Map()
  return hits.map((hit) => bookSearchMatchFields(hit, cache))
}

export interface BookSearchPageRequest {
  query: TextSearchQuery
  order?: BookSearchOrder
  offset?: number
  limit?: number
}

export interface BookSearchPage {
  totalMatches: number
  offset: number
  matches: BookSearchMatchFields[]
  hasMore: boolean
}

export const BOOK_SEARCH_DEFAULT_PAGE = 200
export const BOOK_SEARCH_MAX_PAGE = 1000

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.min(Math.max(Math.trunc(value), min), max)
}

/** One page of `hits` (already collected) in the requested order. */
export function pageOfBookSearchHits(
  hits: readonly BookSearchHit[],
  request: { order?: BookSearchOrder; offset?: number; limit?: number },
  ordered: readonly BookSearchHit[] = orderBookSearchHits(hits, request.order ?? 'position'),
): BookSearchPage {
  const offset = clampInt(request.offset, 0, ordered.length, 0)
  const limit = clampInt(request.limit, 1, BOOK_SEARCH_MAX_PAGE, BOOK_SEARCH_DEFAULT_PAGE)
  const page = ordered.slice(offset, offset + limit)
  return {
    totalMatches: hits.length,
    offset,
    matches: bookSearchMatchFieldsList(page),
    hasMore: offset + page.length < ordered.length,
  }
}

/** Search a whole book in one call: exact total, one page of rows. */
export async function searchBookChunks(request: BookSearchPageRequest, source: BookSearchRowSource): Promise<BookSearchPage> {
  const { hits } = await collectBookSearchHits(request.query, source)
  return pageOfBookSearchHits(hits, request)
}
