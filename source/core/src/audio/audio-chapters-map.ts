/**
 * Chapters a file declares about itself, as unvalidated seconds (spec 022 research R2: moved from Desktop's
 * `electron/audio/audio-chapters.ts`, behaviour-identical, so both hosts see the same chapters). Validation against the real
 * duration (`normalizeChapters`) happens where the duration is known.
 *
 * Only what the file says is returned — no chapter tags gives `[]`, never a guess. The input is shaped like
 * `music-metadata`'s `format.chapters` (this module never imports the parser):
 *  - ID3v2 `CHAP` / `CTOC` frames: start and end already in seconds;
 *  - MP4 chapter lists (`chpl`): start in `timeScale` units and no end — converted to seconds, the end is left for the
 *    validator (= next start).
 */
export interface ParsedChapterLike {
  id?: unknown
  title?: unknown
  start: number
  end?: unknown
  timeScale?: unknown
}

export interface MappedAudioChapter {
  id: string
  title: string
  startSeconds: number
  endSeconds?: number
}

export function mapParsedChapters(chapters: readonly ParsedChapterLike[] | null | undefined): MappedAudioChapter[] {
  return (chapters ?? []).map((c, index) => {
    const scale = typeof c.timeScale === 'number' && c.timeScale > 0 ? c.timeScale : 1
    const out: MappedAudioChapter = {
      id: typeof c.id === 'string' && c.id ? c.id : `ch-${index + 1}`,
      title: typeof c.title === 'string' ? c.title : '',
      startSeconds: c.start / scale,
    }
    if (typeof c.end === 'number') out.endSeconds = c.end / scale
    return out
  })
}
