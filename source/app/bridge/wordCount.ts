/** Typed wrappers for wordCount:* IPC via api. */

import { api } from '../platforms/api'
export type WordCountStats = Awaited<ReturnType<typeof api.wordCount.getStats>>
export type WordCountStatsOk = Extract<WordCountStats, { state: 'ok' }>

export type WordCountRange = NonNullable<Parameters<typeof api.wordCount.getStats>[1]>

export const wordCountApi = {
  /** Spec 020-5: `range` adds "this chapter" (words and words per language of that `chapterIndex` range). */
  getStats: (bookId: string, range?: WordCountRange) => api.wordCount.getStats(bookId, range),
}
