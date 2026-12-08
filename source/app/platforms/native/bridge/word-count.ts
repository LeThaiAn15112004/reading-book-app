/**
 * `wordCount` on the phone (spec 020-5, T047; contracts/book-index.md §3): the computer's Word count figures from the
 * phone's book text index — words by the shared word rule, words per language, "this chapter" (a `chapterIndex`
 * range), the parts not counted, and the character figures, read chunk by chunk (never the whole book at once).
 *
 * A book never indexed starts indexing (first in the queue) and answers `indexing`; a book still being indexed answers
 * `indexing` with its progress. The store asks again on the `bookIndex:status` broadcast.
 */
import { WORD_RULE_VERSION, accumulateTextStats, bookIndexCodec, createTextStats } from '@core'
import type { BookIndexer } from '../indexing/book-indexer'
import { MobileBookIndexStore } from '../stores/book-index-store'
import { idOf, type BridgeContext } from './context'

type WordCountGroup = Window['api']['wordCount']
type WordCountResult = Awaited<ReturnType<WordCountGroup['getStats']>>
type WordCountRange = Parameters<WordCountGroup['getStats']>[1]

const INDEXABLE = new Set(['epub', 'pdf', 'txt', 'md'])
/** Chunks read per page for the character figures. */
const STATS_PAGE_CHUNKS = 200

function validRange(range: WordCountRange): NonNullable<WordCountRange> | null {
  if (!range || range.kind !== 'chapter') return null
  const { from, to } = range
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > 1_000_000) return null
  return { kind: 'chapter', from, to, label: typeof range.label === 'string' ? range.label.slice(0, 500) : '' }
}

export function createWordCountGroup(ctx: Pick<BridgeContext, 'db' | 'library'>, indexer: Pick<BookIndexer, 'ensure'>): WordCountGroup {
  const store = new MobileBookIndexStore(ctx.db)
  return {
    async getStats(rawBookId, rawRange) {
      const bookId = idOf(rawBookId)
      if (!bookId) return { state: 'error', message: 'Missing book id.' } // i18n-ignore: invalid request from the renderer
      try {
        const book = await ctx.library.findById(bookId)
        if (!book) return { state: 'error', message: 'Unknown book.' } // i18n-ignore: invalid request from the renderer
        if (!INDEXABLE.has(String(book.format))) return { state: 'unsupported' }

        let state = await store.getState(bookId)
        const current = state !== null && state.ruleVersion === WORD_RULE_VERSION
        if (!current || state?.status === 'building') {
          const ensured = await indexer.ensure(bookId)
          if (ensured.state === 'unsupported') return { state: 'unsupported' }
          if (ensured.state === 'error') return { state: 'error', message: 'The book could not be prepared for word count.' } // i18n-ignore: shown through the store's generic message
          state = await store.getState(bookId)
        }
        if (!state || state.ruleVersion !== WORD_RULE_VERSION || state.status === 'building') {
          const known = state !== null && state.ruleVersion === WORD_RULE_VERSION
          return { state: 'indexing', partsDone: known ? state!.nextPart : 0, partsTotal: known ? state!.partsTotal : null }
        }
        if (state.status === 'unsupported') return { state: 'unsupported' }
        const stats = await store.stats(bookId)
        if (stats.chunkCount === 0) return { state: 'noText' }

        const text = createTextStats()
        for (let from = 0; ; ) {
          const rows = await store.pageOfChunks(bookId, from, STATS_PAGE_CHUNKS)
          for (const row of rows) accumulateTextStats(text, row.content)
          if (rows.length < STATS_PAGE_CHUNKS) break
          from = Number(rows[rows.length - 1]!.chunk_index) + 1
        }
        const result: WordCountResult = {
          state: 'ok',
          words: stats.totalWords,
          charactersWithSpaces: text.charactersWithSpaces,
          charactersNoSpaces: text.charactersNoSpaces,
          lines: text.lines,
          nonAsianWords: text.nonAsianWords,
          asianCharacters: text.asianCharacters,
          byLanguage: await store.wordTotals(bookId),
          notCounted: bookIndexCodec.summarizeSkipped(state.skipped) ?? { count: 0, unit: 'section' },
        }
        const range = validRange(rawRange)
        if (range) {
          const langs = await store.wordTotals(bookId, range)
          result.chapter = { label: range.label, words: langs.reduce((n, e) => n + e.words, 0), byLanguage: langs }
        }
        return result
      } catch (err) {
        return { state: 'error', message: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
