import { ensureBookChunks } from '../chunking/book-chunk-service'
import type { WordCountRangeDto, WordCountStatsDto } from '../ipc/api-types'
import { getDatabase } from '../persistence/db'
import { isBuilding, readBookChunkStats, readBookIndexStateRow, readWordTotalsByLang } from '../search/book-search-query'
import { accumulateTextStats, bookIndexCodec, createTextStats } from '@core'
import { iterateBookChunkContents } from './word-count-query'
import { tMain } from '../i18n/main-translate'

/** A valid "this chapter" range from the renderer (integers, from ≤ to, label ≤ 500 chars), else null. */
function validRange(range: WordCountRangeDto | undefined): WordCountRangeDto | null {
  if (!range || range.kind !== 'chapter') return null
  const { from, to } = range
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > 1_000_000) return null
  return { kind: 'chapter', from, to, label: typeof range.label === 'string' ? range.label.slice(0, 500) : '' }
}

/**
 * Word Count statistics for one book — Words (by the shared word rule), words per language, the current chapter's
 * words (spec 020-5), Characters (with/without spaces), Lines, Non-Asian words, Asian characters — all read from the
 * `book_chunks` index search maintains. Nothing here re-opens or re-parses the original file.
 *
 * A book never indexed starts indexing and answers `indexing`; a book whose index is still being written answers
 * `indexing` with its progress. The renderer retries when the `bookIndex:status` broadcast reports `done`.
 */
export async function getWordCountStats(bookId: string, rawRange?: WordCountRangeDto): Promise<WordCountStatsDto> {
  const id = bookId.trim()
  if (!id) return { state: 'error', message: 'Missing book id.' } // i18n-ignore: invalid request from the renderer
  const range = validRange(rawRange)

  const db = getDatabase()
  let stats = readBookChunkStats(db, id)
  if (stats.chunkCount === 0) {
    const ensured = await ensureBookChunks(id)
    if (ensured.state === 'indexing') return { state: 'indexing' }
    if (ensured.state === 'unsupported') return { state: 'unsupported' }
    if (ensured.state === 'error') {
      return { state: 'error', message: tMain('main.messages.wordCount.prepareFailed') }
    }
    // `ready`: indexing finished in the meantime, or the book has no extractable text.
    stats = readBookChunkStats(db, id)
  }
  const state = readBookIndexStateRow(db, id)
  const skippedParts = state?.skipped ?? []
  if (isBuilding(state)) return { state: 'indexing', partsDone: state.nextPart, partsTotal: state.partsTotal }

  const textStats = createTextStats()
  for (const row of iterateBookChunkContents(db, id)) {
    accumulateTextStats(textStats, row.content)
  }
  const byLanguage = readWordTotalsByLang(db, id)
  const skipped = bookIndexCodec.summarizeSkipped(skippedParts)

  const result: WordCountStatsDto = {
    state: 'ok',
    words: stats.totalWords,
    charactersWithSpaces: textStats.charactersWithSpaces,
    charactersNoSpaces: textStats.charactersNoSpaces,
    lines: textStats.lines,
    nonAsianWords: textStats.nonAsianWords,
    asianCharacters: textStats.asianCharacters,
    byLanguage,
    notCounted: skipped ?? { count: 0, unit: 'section' },
  }
  if (range) {
    const chapterLangs = readWordTotalsByLang(db, id, range)
    result.chapter = {
      label: range.label,
      words: chapterLangs.reduce((n, entry) => n + entry.words, 0),
      byLanguage: chapterLangs,
    }
  }
  return result
}
