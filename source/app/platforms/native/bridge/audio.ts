/**
 * Spec 022 (T029): the phone `audio` bridge group. `getChapters` reads the chapters the file declares through the ranged
 * details reader (never the whole file) and maps them with core `mapParsedChapters`; the player store still validates them
 * against the real duration (`normalizeChapters`: all or nothing). `getTracks` is always `[]` (no multi-track books on the
 * phone). Notes (US3) are Desktop's single-file Notes on the phone overlay store: same storage, same core rules; a failed
 * read rejects (never an empty list), a save goes through the one write queue.
 */
import { mapParsedChapters } from '@core'
import type { DesktopApi } from './index'
import type { BridgeContext } from './context'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createAudioGroup(ctx: Pick<BridgeContext, 'content' | 'overlay' | 'writes'>): DesktopApi['audio'] {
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
    // Desktop's `audio:getBookmarks`: an invalid id reads as `[]`; a store failure rejects.
    async getBookmarks(bookId) {
      if (typeof bookId !== 'string' || !bookId.trim()) return []
      return ctx.overlay.getAudioBookmarks(bookId.trim())
    },
    // Desktop's `audio:saveBookmarks`: the RAW array goes to the store, which sanitizes and decides.
    saveBookmarks: (input) =>
      ctx.writes.run(async () => {
        if (!input || typeof input !== 'object') return { ok: false }
        const { bookId, bookmarks } = input as { bookId?: unknown; bookmarks?: unknown }
        if (typeof bookId !== 'string' || !bookId.trim() || !Array.isArray(bookmarks)) return { ok: false }
        try {
          return { ok: await ctx.overlay.saveAudioBookmarks(bookId.trim(), bookmarks) }
        } catch {
          return { ok: false }
        }
      }),
  }
}
