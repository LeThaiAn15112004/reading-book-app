/**
 * Spec 022 (T029): the phone `audio` bridge group. `getChapters` reads the chapters the file declares through the ranged
 * details reader (never the whole file) and maps them with core `mapParsedChapters`; the player store still validates them
 * against the real duration (`normalizeChapters`: all or nothing). `getTracks` is always `[]` (no multi-track books on the
 * phone). Notes answer `NOT_AVAILABLE_ON_PLATFORM` until US3.
 */
import { mapParsedChapters } from '@core'
import type { DesktopApi } from './index'
import type { BridgeContext } from './context'
import { notAvailable } from './unavailable'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createAudioGroup(ctx: Pick<BridgeContext, 'content'>): DesktopApi['audio'] {
  return {
    async getChapters(bookId) {
      if (typeof bookId !== 'string' || !UUID.test(bookId)) return { ok: false, chapters: [] }
      try {
        // Loaded on first use: the parser stays out of the WebView's first chunk.
        const { readAudioDetails } = await import('./audio-details')
        const details = await readAudioDetails(ctx, bookId, { skipCovers: true })
        return { ok: true, chapters: mapParsedChapters(details.rawChapters) }
      } catch {
        return { ok: false, chapters: [] }
      }
    },
    getTracks: async () => ({ ok: true, tracks: [] }),
    getBookmarks: notAvailable('audio.getBookmarks') as DesktopApi['audio']['getBookmarks'],
    saveBookmarks: notAvailable('audio.saveBookmarks') as DesktopApi['audio']['saveBookmarks'],
  }
}
