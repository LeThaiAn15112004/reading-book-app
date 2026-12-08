import {
  bookIndexCodec,
  collectBookSearchHits,
  orderBookSearchHits,
  pageOfBookSearchHits,
  parseTextSearchQuery,
  type BookSearchHit,
} from '@core'
import { ensureBookChunks } from '../chunking/book-chunk-service'
import type { BookSearchRequestDto, BookSearchResultDto } from '../ipc/api-types'
import { getDatabase } from '../persistence/db'
import { bookSearchRowSource, isBuilding, readBookChunkStats, readBookIndexStateRow } from './book-search-query'
import { tMain } from '../i18n/main-translate'

/**
 * The last computed search, so "load more" pages and switching the sort order don't redo the query + counting. The key
 * includes the book's chunk count: a book whose index grew (or was rebuilt) misses.
 */
let lastSearch: { key: string; hits: BookSearchHit[]; byRelevance: readonly BookSearchHit[] | null } | null = null

/**
 * Search one book (spec 020-5): the shared core search (`collectBookSearchHits`) over this connection's rows — FTS5
 * `trigram` candidates, or the ordered scan for queries under 3 folded characters. Answered in one call (no `scan`).
 *
 * A book that was never indexed starts background indexing and answers `indexing`; the renderer retries when the
 * `bookIndex:status` broadcast reports `done`. A book whose index is still being written is searched over the parts
 * already done (`index: building`).
 */
export async function searchBook(request: BookSearchRequestDto): Promise<BookSearchResultDto> {
  const startedAt = performance.now()
  const bookId = request.bookId.trim()
  if (!bookId) return { state: 'error', message: 'Missing book id.' } // i18n-ignore: invalid request from the renderer

  const query = parseTextSearchQuery(request.query, {
    matchCase: request.matchCase === true,
    matchDiacritics: request.matchDiacritics === true,
    wholeWords: request.wholeWords === true,
  })

  const db = getDatabase()
  let stats = readBookChunkStats(db, bookId)
  if (stats.chunkCount === 0) {
    const ensured = await ensureBookChunks(bookId)
    if (ensured.state === 'indexing') return { state: 'indexing' }
    if (ensured.state === 'unsupported') return { state: 'unsupported' }
    if (ensured.state === 'error') {
      return { state: 'error', message: tMain('main.messages.search.prepareFailed') }
    }
    // `ready`: indexing finished in the meantime, or the book has no extractable text.
    stats = readBookChunkStats(db, bookId)
    // Say so instead of answering every query with an empty, "successful" result list.
    if (stats.chunkCount === 0) return { state: 'noText' }
  }

  const state = readBookIndexStateRow(db, bookId)
  let hits: BookSearchHit[] = []
  let ordered: readonly BookSearchHit[] = []
  if (query) {
    const { matchCase, matchDiacritics, wholeWords } = query.options
    const key = [bookId, stats.chunkCount, stats.totalWords, query.tokens.join(' '), matchCase, matchDiacritics, wholeWords].join('\u0000')
    if (lastSearch?.key !== key) {
      const collected = await collectBookSearchHits(query, bookSearchRowSource(db, bookId))
      lastSearch = { key, hits: collected.hits, byRelevance: null }
    }
    const cached = lastSearch
    hits = cached.hits
    if (request.order === 'relevance') {
      cached.byRelevance ??= orderBookSearchHits(hits, 'relevance')
      ordered = cached.byRelevance
    } else {
      ordered = hits
    }
  }

  const page = pageOfBookSearchHits(hits, request, ordered)
  const result: Extract<BookSearchResultDto, { state: 'ok' }> = {
    state: 'ok',
    totalMatches: page.totalMatches,
    totalWords: stats.totalWords,
    offset: page.offset,
    matches: page.matches,
    hasMore: page.hasMore,
    elapsedMs: Math.round(performance.now() - startedAt),
  }
  if (isBuilding(state)) result.index = { state: 'building', partsDone: state.nextPart, partsTotal: state.partsTotal }
  const skipped = state ? bookIndexCodec.summarizeSkipped(state.skipped) : null
  if (skipped) result.notSearched = skipped
  return result
}
