import { describe, expect, it } from 'vitest'
import {
  BOOK_SEARCH_SCAN_PAGE,
  chapterIndexOfLocation,
  collectBookSearchHits,
  pageOfBookSearchHits,
  renumberBookSearchMatches,
  searchBookChunks,
  type BookSearchRow,
  type BookSearchRowSource,
} from '../../src/search/book-search'
import { parseTextSearchQuery, type TextSearchQuery } from '../../src/search/text-search'

function q(raw: string, options = {}): TextSearchQuery {
  const query = parseTextSearchQuery(raw, options)
  if (!query) throw new Error('no query')
  return query
}

function row(chunkIndex: number, chapterIndex: number, content: string, wordStart = chunkIndex * 100, score?: number): BookSearchRow {
  return { chunkIndex, chapterIndex, wordStart, content, wordLangs: { en: 10 }, ...(score === undefined ? {} : { score }) }
}

/** An in-memory row source; `calls` records which path answered. */
function source(rows: BookSearchRow[], withCandidates = true) {
  const calls = { candidates: 0, scan: [] as number[] }
  const src: BookSearchRowSource = {
    scan: (from, size) => {
      calls.scan.push(from)
      return rows.filter((r) => r.chunkIndex >= from).slice(0, size)
    },
  }
  if (withCandidates) {
    src.candidates = () => {
      calls.candidates += 1
      // Best first, as `ORDER BY rank` would give them: not reading order.
      return [...rows].filter((r) => r.content.toLowerCase().includes('cat')).sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    }
  }
  return { src, calls }
}

const BOOK = [
  row(0, 0, 'The cat sat. A cat ran.', 0, -1),
  row(1, 0, 'No animal here.', 6, -0.5),
  row(2, 1, 'Another cat in chapter two.', 9, -3),
  row(3, 2, 'cat cat cat', 14, -2),
]

describe('book search (spec 020-5, T029)', () => {
  it('counts every match exactly and numbers them in reading order', async () => {
    const { src, calls } = source(BOOK)
    const page = await searchBookChunks({ query: q('cat') }, src)
    expect(calls.candidates).toBe(1)
    expect(page.totalMatches).toBe(6)
    expect(page.matches.map((m) => m.occurrence)).toEqual([1, 2, 3, 4, 5, 6])
    expect(page.matches.map((m) => [m.chapterIndex, m.chapterOccurrence, m.chapterMatchCount])).toEqual([
      [0, 0, 2],
      [0, 1, 2],
      [1, 0, 1],
      [2, 0, 3],
      [2, 1, 3],
      [2, 2, 3],
    ])
  })

  it('gives the word number from word_start plus the words before the match', async () => {
    const { src } = source(BOOK)
    const page = await searchBookChunks({ query: q('cat') }, src)
    // chunk 0: "The cat" → word 2; "The cat sat. A cat" → word 5.
    expect(page.matches[0]!.wordIndex).toBe(2)
    expect(page.matches[1]!.wordIndex).toBe(5)
    // chunk 2 starts at word 9: "Another cat" → 9 + 1 + 1.
    expect(page.matches[2]!.wordIndex).toBe(11)
  })

  it('splits the snippet into before / match / after', async () => {
    const { src } = source(BOOK)
    const page = await searchBookChunks({ query: q('cat') }, src)
    expect(page.matches[2]!.snippet).toEqual({ before: 'Another ', match: 'cat', after: ' in chapter two.' })
  })

  it('pages with offset / limit and keeps the total exact', async () => {
    const { src } = source(BOOK)
    const first = await searchBookChunks({ query: q('cat'), offset: 0, limit: 4 }, src)
    expect(first.matches).toHaveLength(4)
    expect(first.hasMore).toBe(true)
    const second = await searchBookChunks({ query: q('cat'), offset: 4, limit: 4 }, src)
    expect(second.totalMatches).toBe(6)
    expect(second.matches.map((m) => m.occurrence)).toEqual([5, 6])
    expect(second.hasMore).toBe(false)
  })

  it('orders by bm25 for relevance when candidates give it (stable inside a chunk)', async () => {
    const { src } = source(BOOK)
    const page = await searchBookChunks({ query: q('cat'), order: 'relevance' }, src)
    expect(page.matches.map((m) => m.chunkIndex)).toEqual([2, 3, 3, 3, 0, 0])
    expect(page.matches.map((m) => m.occurrence)).toEqual([3, 4, 5, 6, 1, 2])
  })

  it('orders by matches per chunk for relevance on the scan path', async () => {
    const rows = BOOK.map(({ score: _score, ...rest }) => rest)
    const { src } = source(rows, false)
    const page = await searchBookChunks({ query: q('cat'), order: 'relevance' }, src)
    expect(page.matches.map((m) => m.chunkIndex)).toEqual([3, 3, 3, 0, 0, 2])
  })

  it('scans in reading order for a query under 3 folded characters', async () => {
    const { src, calls } = source(BOOK)
    const page = await searchBookChunks({ query: q('ca') }, src)
    expect(calls.candidates).toBe(0)
    expect(calls.scan[0]).toBe(0)
    expect(page.totalMatches).toBe(6)
  })

  it('answers a scan in windows that continue where the last one stopped', async () => {
    const rows = Array.from({ length: BOOK_SEARCH_SCAN_PAGE * 2 + 5 }, (_, i) => row(i, Math.floor(i / 50), i % 2 === 0 ? 'ab cd' : 'xy'))
    const { src } = source(rows, false)
    const first = await collectBookSearchHits(q('ab'), src, { maxChunks: BOOK_SEARCH_SCAN_PAGE })
    expect(first.next).toBe(BOOK_SEARCH_SCAN_PAGE)
    expect(first.hits).toHaveLength(BOOK_SEARCH_SCAN_PAGE / 2)
    const second = await collectBookSearchHits(q('ab'), src, { fromChunkIndex: first.next!, maxChunks: BOOK_SEARCH_SCAN_PAGE })
    const third = await collectBookSearchHits(q('ab'), src, { fromChunkIndex: second.next!, maxChunks: BOOK_SEARCH_SCAN_PAGE })
    expect(third.next).toBeNull()
    const all = renumberBookSearchMatches([...first.hits, ...second.hits, ...third.hits])
    expect(all).toHaveLength(103)
    expect(all.at(-1)!.occurrence).toBe(103)
    // Chapter 1 (chunks 50 – 99) was read in the first window, chapter 2 across the first two.
    expect(all.filter((h) => h.chapterIndex === 2).every((h) => h.chapterMatchCount === 25)).toBe(true)
  })

  it('finds nothing without error', async () => {
    const { src } = source(BOOK)
    const page = await searchBookChunks({ query: q('zebra') }, src)
    expect(page).toEqual({ totalMatches: 0, offset: 0, matches: [], hasMore: false })
    expect(pageOfBookSearchHits([], {})).toEqual(page)
  })

  it('reads the chapter index of a location', () => {
    expect(chapterIndexOfLocation('{"kind":"text-offset","chapterIndex":4,"offset":0}')).toBe(4)
    expect(chapterIndexOfLocation('nope')).toBe(0)
    expect(chapterIndexOfLocation(null)).toBe(0)
  })
})
