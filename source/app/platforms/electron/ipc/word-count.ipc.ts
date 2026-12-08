import { waitUntilOpened } from '../perf/reader-opening-gate'
import { ipcMain } from 'electron'
import { getWordCountStats } from '../wordcount/word-count-service'
import type { WordCountRangeDto, WordCountStatsDto } from './api-types'
import { WordCountChannels } from './channels'
import { tMain } from '../i18n/main-translate'

export function registerWordCountIpc(): void {
  ipcMain.handle(
    WordCountChannels.getStats,
    async (_event, bookId: unknown, range?: unknown): Promise<WordCountStatsDto> => {
      // Spec 016 (FR-015): word count waits for the opening book's first page (≤ 10 s).
      await waitUntilOpened()
      if (typeof bookId !== 'string' || !bookId.trim()) {
        return { state: 'error', message: tMain('main.messages.common.invalidBookId') }
      }
      try {
        // Spec 020-5: the optional "this chapter" range is re-validated by the service (a bad one is ignored).
        return await getWordCountStats(bookId, range && typeof range === 'object' ? (range as WordCountRangeDto) : undefined)
      } catch (err) {
        return {
          state: 'error',
          message: err instanceof Error ? err.message : tMain('main.messages.wordCount.failed'),
        }
      }
    },
  )
}
