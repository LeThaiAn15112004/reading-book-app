import { mapParsedChapters } from '@core'
import { parseFile } from 'music-metadata'

/**
 * Chapters a file declares about itself, as unvalidated seconds. Validation against the real duration
 * (`normalizeChapters` in the SDK) happens in the renderer, where the duration is known.
 *
 * Only what the file actually says is returned — an MP3 with no chapter tags gives `[]`, never a
 * guess. Sources, as read by `music-metadata` (checked in docs/implementation_plan/audiobook_implementation_plan.md):
 *  - ID3v2 `CHAP` / `CTOC` frames: start and end already in seconds;
 *  - MP4 chapter lists (`chpl`, relevant to M4B once that format is supported): start in `timeScale`
 *    units and no end — converted to seconds, the end is left for the validator (= next start).
 */
export async function readAudioChapters(
  filePath: string,
): Promise<Array<{ id: string; title: string; startSeconds: number; endSeconds?: number }>> {
  const parsed = await parseFile(filePath, { includeChapters: true, duration: false })
  // The mapping lives in core (spec 022: shared with the phone, behaviour-identical).
  return mapParsedChapters(parsed.format.chapters)
}
