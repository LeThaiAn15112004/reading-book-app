import { mapParsedChapters, type MappedChapter } from '@core'
import { parseFile } from 'music-metadata'

/**
 * Chapters a file declares about itself, as unvalidated seconds. Validation against the real duration
 * (`normalizeChapters` in the SDK) happens in the renderer, where the duration is known.
 *
 * Only what the file actually says is returned — an MP3 with no chapter tags gives `[]`, never a guess.
 * The mapping (ID3 `CHAP` / `CTOC` in seconds; MP4 `chpl` in `timeScale` units, end left to the validator) lives in
 * core (`mapParsedChapters`, spec 022) so the phone reads the same chapters.
 */
export async function readAudioChapters(filePath: string): Promise<MappedChapter[]> {
  const parsed = await parseFile(filePath, { includeChapters: true, duration: false })
  return mapParsedChapters(parsed.format.chapters)
}
