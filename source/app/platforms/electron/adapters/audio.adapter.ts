import type { DocumentFormat, DocumentImporter, DocumentImportOptions, ImportResult } from '@core'
import { acceptAudioFile, audioAcceptanceLabel, audioFormatFromExtension } from '@core'
import { parseFile, type IAudioMetadata } from 'music-metadata'
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { buildImportResult } from './filename-fallback-importer'

const COVER_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
}

/**
 * Parse `filePath` and require that it really is `format` (container AND codec). Returns the parsed metadata;
 * throws a user-readable Error otherwise. Shared by the importer and the ZIP import preview, so both apply one rule.
 * The acceptance table itself lives in core (`acceptAudioFile`, spec 022) so the phone applies the same rule.
 */
export async function probeAudioFile(filePath: string, format: string): Promise<IAudioMetadata> {
  const label = audioAcceptanceLabel(format)
  if (!label) throw new Error(`No audio import rule for format: ${format}`)
  const parsed = await parseFile(filePath, { duration: false, includeChapters: false })
  const verdict = acceptAudioFile({ format, container: parsed.format.container, codec: parsed.format.codec })
  if (!verdict.ok) {
    if (verdict.reason === 'not_accepted') {
      throw new Error(`Not a playable ${verdict.label} file (found ${verdict.container} / ${verdict.codec}).`)
    }
    throw new Error(`Not a readable ${label} audio file.`)
  }
  return parsed
}

/**
 * Audiobook DocumentImporter (one per format). Title / artist / album / genre / embedded cover come from the
 * file's tags via `music-metadata` (best effort: a missing tag falls back to the file name, a bad cover is skipped).
 *
 * The file itself must really be that format: the parser has to find a matching container and codec.
 * `music-metadata` does NOT throw for a text file renamed to `.mp3` (it just reports no format), so
 * that check is explicit — otherwise such a file would enter the library and never play.
 * A file whose header is damaged makes the parser throw; that is reported as unreadable too.
 *
 * Duration is not stored at import time: the player learns it from the `<audio>` element and keeps it
 * in `reading_state_json.audioProgress`. The file is never rewritten, renamed or transcoded.
 */
export function createAudioAdapter(format: DocumentFormat, options: { coversDir: () => string }): DocumentImporter {
  if (!audioAcceptanceLabel(format)) throw new Error(`No audio import rule for format: ${format}`)
  return {
    canHandle(filePath: string): boolean {
      return audioFormatFromExtension(path.extname(path.basename(filePath))) === format
    },
    async import(filePath: string, importOptions?: DocumentImportOptions): Promise<ImportResult> {
      const parsed = await probeAudioFile(filePath, format)
      const { common } = parsed
      const artists = (common.artists?.length ? common.artists : common.artist ? [common.artist] : [])
        .map((a) => a.trim())
        .filter(Boolean)

      let coverPath: string | undefined
      const picture = common.picture?.[0]
      const ext = picture ? COVER_EXT_BY_MIME[picture.format.toLowerCase()] : undefined
      if (picture && ext) {
        const dest = path.join(options.coversDir(), `${randomUUID()}${ext}`)
        try {
          await fsp.writeFile(dest, picture.data)
          coverPath = dest
        } catch {
          coverPath = undefined
        }
      }

      return buildImportResult(filePath, format, {
        title: common.title,
        authorNames: artists,
        coverPath,
        description: common.album ? `Album: ${common.album}` : undefined,
        genreNames: (common.genre ?? []).slice(0, 8),
      }, importOptions?.known)
    },
  }
}
