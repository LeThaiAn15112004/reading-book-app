/**
 * Chapters a file declares about itself, as unvalidated seconds. Validation against the real duration (`normalizeChapters`)
 * happens where the duration is known (the player store).
 *
 * Moved unchanged from Desktop's `platforms/electron/audio/audio-chapters.ts` (spec 022, research R2) so that Desktop and
 * the phone see the same chapters. Pure: the caller runs `music-metadata` (`includeChapters: true`) and passes
 * `format.chapters` in. Only what the file says is returned — no chapter tags gives `[]`, never a guess:
 *  - ID3v2 `CHAP` / `CTOC` frames: start and end already in seconds (no time scale);
 *  - MP4 chapter lists (`chpl`): start in `timeScale` units and no end — converted to seconds, the end is left for the
 *    validator (= next start).
 */

/** The subset of `music-metadata`'s `IChapter` this mapping reads (kept loose: parser output is not trusted). */
export interface ParsedChapterLike {
  id?: unknown
  title?: unknown
  start: number
  end?: unknown
  timeScale?: unknown
}

export interface MappedChapter {
  id: string
  title: string
  startSeconds: number
  endSeconds?: number
}

export function mapParsedChapters(chapters: readonly ParsedChapterLike[] | null | undefined): MappedChapter[] {
  return (chapters ?? []).map((c, index) => {
    const scale = typeof c.timeScale === 'number' && c.timeScale > 0 ? c.timeScale : 1
    const out: MappedChapter = {
      id: typeof c.id === 'string' && c.id ? c.id : `ch-${index + 1}`,
      title: typeof c.title === 'string' ? c.title : '',
      startSeconds: c.start / scale,
    }
    if (typeof c.end === 'number') out.endSeconds = c.end / scale
    return out
  })
}
