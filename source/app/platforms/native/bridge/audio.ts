/**
 * Spec 022 (T029): the phone `audio` bridge group. `getChapters` reads the chapters the file declares through the ranged
 * details reader (never the whole file) and maps them with core `mapParsedChapters`; the player store still validates them
 * against the real duration (`normalizeChapters`: all or nothing). Spec 026: `getTracks` lists the chapter files of a
 * multi-chapter audiobook in playback order (`[]` for a single-file one), whose `getChapters` is `[]` (as Desktop: the
 * chapters ARE the tracks). Notes (spec 026 US4) follow Desktop's `SqliteAudioStore` rules.
 */
import { mapParsedChapters } from '@core'
import type { DesktopApi } from './index'
import type { BridgeContext } from './context'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createAudioGroup(ctx: Pick<BridgeContext, 'content' | 'library' | 'overlay' | 'writes'>): DesktopApi['audio'] {
  return {
    async getChapters(bookId) {
      if (typeof bookId !== 'string' || !UUID.test(bookId)) return { ok: false, chapters: [] }
      try {
        // A multi-chapter audiobook has no `books/{id}/file` to read chapters from.
        if (await ctx.library.hasAudioChapters(bookId.toLowerCase())) return { ok: true, chapters: [] }
        // Loaded on first use: the parser stays out of the WebView's first chunk.
        const { readAudioDetails } = await import('./audio-details')
        const details = await readAudioDetails(ctx, bookId, { skipCovers: true })
        return { ok: true, chapters: mapParsedChapters(details.rawChapters) }
      } catch {
        return { ok: false, chapters: [] }
      }
    },
    async getTracks(bookId) {
      if (typeof bookId !== 'string' || !UUID.test(bookId)) return { ok: false, tracks: [] }
      try {
        const chapters = await ctx.library.listAudioChapters(bookId.toLowerCase())
        return { ok: true, tracks: chapters.map((c) => ({ id: c.id, title: c.title, durationSeconds: c.durationSeconds })) }
      } catch {
        return { ok: false, tracks: [] }
      }
    },
    // Spec 026 (US4): Desktop's `audio:getBookmarks` / `saveBookmarks` on the phone store (single-file and multi-chapter).
    async getBookmarks(bookId) {
      if (typeof bookId !== 'string' || !bookId.trim()) return []
      return ctx.overlay.getAudioBookmarks(bookId.trim())
    },
    saveBookmarks: (input) =>
      ctx.writes.run(async () => {
        if (!input || typeof input !== 'object') return { ok: false }
        const { bookId, bookmarks } = input as { bookId?: unknown; bookmarks?: unknown }
        if (typeof bookId !== 'string' || !bookId.trim() || !Array.isArray(bookmarks)) return { ok: false }
        try {
          // The RAW array goes to the store, which sanitizes it itself (a multi-chapter list above the cap is refused whole).
          return { ok: await ctx.overlay.saveAudioBookmarks(bookId.trim(), bookmarks) }
        } catch {
          return { ok: false }
        }
      }),
  }
}
