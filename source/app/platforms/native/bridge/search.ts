/**
 * `search` on the phone (spec 020-5, T032; contracts/book-index.md §2, data-model "Stopping a search"): the shared core
 * search (`collectBookSearchHits`) over the phone's book text index.
 *
 * - A query the FTS5 `trigram` index can answer (3 folded characters or more, and the FTS table exists) is answered in
 *   ONE call, with exact totals; pages come from the last search kept here.
 * - A shorter query (or no FTS table: the tests) is an ordered scan answered in WINDOWS of about 200 chunks: every match
 *   of the window, `scan.next` = where to continue. The store keeps asking until `next` is null; Stop = it asks no more.
 * - While the book is still being indexed, the answer comes from the parts already written, with
 *   `index: building` — or `paused` while the indexer waits for memory (R11): the parts not written are not read.
 * - Parts that were skipped are reported as `notSearched` (pages for a PDF, sections otherwise). They are not read
 *   again here: a part is skipped because it was too large or ended the app twice, so reading it in the foreground
 *   would risk the same end.
 */
import {
  WORD_RULE_VERSION,
  bookIndexCodec,
  bookSearchMatchExpression,
  bookSearchMatchFieldsList,
  chapterIndexOfLocation,
  collectBookSearchHits,
  orderBookSearchHits,
  pageOfBookSearchHits,
  parseTextSearchQuery,
  type BookChunkRow,
  type BookIndexState,
  type BookSearchHit,
  type BookSearchRow,
  type BookSearchRowSource,
} from '@core'
import type { BookIndexer } from '../indexing/book-indexer'
import { MobileBookIndexStore } from '../stores/book-index-store'
import { idOf, type BridgeContext } from './context'

type SearchGroup = Window['api']['search']
type SearchResult = Awaited<ReturnType<SearchGroup['searchBook']>>
type OkResult = Extract<SearchResult, { state: 'ok' }>

/** Chunks read per window of an ordered scan (≈ 80 000 words): long enough to be quick, short enough to Stop. */
export const SCAN_WINDOW_CHUNKS = 200
const INDEXABLE = new Set(['epub', 'pdf', 'txt', 'md'])

function toRow(row: BookChunkRow & { rank?: number }): BookSearchRow {
  const out: BookSearchRow = {
    chunkIndex: Number(row.chunk_index),
    chapterIndex: chapterIndexOfLocation(row.location_start),
    wordStart: Number(row.word_start),
    content: row.content,
    wordLangs: bookIndexCodec.decodeWordLangs(row.word_langs),
  }
  if (typeof row.rank === 'number') out.score = row.rank
  return out
}

export function createSearchGroup(ctx: Pick<BridgeContext, 'db' | 'library'>, indexer: Pick<BookIndexer, 'ensure' | 'pausedReason'>): SearchGroup {
  const store = new MobileBookIndexStore(ctx.db)
  /** The last FTS search (pages, sort order), keyed by book, index size and query. */
  let last: { key: string; hits: BookSearchHit[]; byRelevance: readonly BookSearchHit[] | null } | null = null

  const rowsOf = (bookId: string, fts: boolean): BookSearchRowSource => {
    const source: BookSearchRowSource = {
      scan: async (from, size) => (await store.pageOfChunks(bookId, from, size)).map(toRow),
    }
    // A negative LIMIT is no limit in SQLite: totals are exact.
    if (fts) source.candidates = async (match) => (await store.ftsCandidates(bookId, match, -1)).map(toRow)
    return source
  }

  const indexField = (state: BookIndexState | null): OkResult['index'] => {
    const building = state === null || state.ruleVersion !== WORD_RULE_VERSION || state.status === 'building'
    if (!building) return undefined
    return {
      state: indexer.pausedReason() === 'memoryLow' ? 'paused' : 'building',
      partsDone: state && state.ruleVersion === WORD_RULE_VERSION ? state.nextPart : 0,
      partsTotal: state && state.ruleVersion === WORD_RULE_VERSION ? state.partsTotal : null,
    }
  }

  return {
    async searchBook(request) {
      const startedAt = performance.now()
      const bookId = idOf(request?.bookId)
      if (!bookId) return { state: 'error', message: 'Missing book id.' } // i18n-ignore: invalid request from the renderer
      try {
        const book = await ctx.library.findById(bookId)
        if (!book) return { state: 'error', message: 'Unknown book.' } // i18n-ignore: invalid request from the renderer
        if (!INDEXABLE.has(String(book.format))) return { state: 'unsupported' }

        let state = await store.getState(bookId)
        const complete = state !== null && state.ruleVersion === WORD_RULE_VERSION && state.status !== 'building'
        if (!complete) {
          // Not written yet (or under an old rule): make sure it is on its way, first in the queue.
          const ensured = await indexer.ensure(bookId)
          if (ensured.state === 'unsupported') return { state: 'unsupported' }
          if (ensured.state === 'error') return { state: 'error', message: 'The book could not be prepared for search.' } // i18n-ignore: shown through the store's generic message
          state = await store.getState(bookId)
        }
        if (state?.ruleVersion === WORD_RULE_VERSION && state.status === 'unsupported') return { state: 'unsupported' }
        const stats = await store.stats(bookId)
        const index = indexField(state)
        if (stats.chunkCount === 0 && !index) return { state: 'noText' }

        const result: OkResult = {
          state: 'ok',
          totalMatches: 0,
          totalWords: stats.totalWords,
          offset: 0,
          matches: [],
          hasMore: false,
          elapsedMs: 0,
        }
        if (index) result.index = index
        const skipped = state ? bookIndexCodec.summarizeSkipped(state.skipped) : null
        if (skipped) result.notSearched = skipped

        const query = parseTextSearchQuery(String(request.query ?? ''), {
          matchCase: request.matchCase === true,
          matchDiacritics: request.matchDiacritics === true,
          wholeWords: request.wholeWords === true,
        })
        if (query && stats.chunkCount > 0) {
          const fts = await store.hasFts()
          if (fts && bookSearchMatchExpression(query) !== null) {
            const { matchCase, matchDiacritics, wholeWords } = query.options
            const key = [bookId, stats.chunkCount, stats.totalWords, query.tokens.join(' '), matchCase, matchDiacritics, wholeWords].join('\u0000')
            if (last?.key !== key) last = { key, hits: (await collectBookSearchHits(query, rowsOf(bookId, true))).hits, byRelevance: null }
            const cached = last
            let ordered: readonly BookSearchHit[] = cached.hits
            if (request.order === 'relevance') ordered = cached.byRelevance ??= orderBookSearchHits(cached.hits, 'relevance')
            const page = pageOfBookSearchHits(cached.hits, request, ordered)
            result.totalMatches = page.totalMatches
            result.offset = page.offset
            result.matches = page.matches
            result.hasMore = page.hasMore
          } else {
            const window = await collectBookSearchHits(query, rowsOf(bookId, false), {
              fromChunkIndex: typeof request.scanFrom === 'number' && Number.isFinite(request.scanFrom) ? request.scanFrom : 0,
              maxChunks: SCAN_WINDOW_CHUNKS,
              noIndex: true,
            })
            result.totalMatches = window.hits.length
            result.matches = bookSearchMatchFieldsList(window.hits)
            result.scan = { next: window.next }
          }
        } else if (query) {
          result.scan = { next: null }
        }
        result.elapsedMs = Math.round(performance.now() - startedAt)
        return result
      } catch (error) {
        console.warn('[bridge] search.searchBook failed', error)
        return { state: 'error', message: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}
