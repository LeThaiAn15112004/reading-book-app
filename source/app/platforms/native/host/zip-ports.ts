/**
 * The real ports of the `zip.*` service (spec 026): the `ReadmateZipExtract` Expo module (Android) and the audio player's
 * `probeFile`. Looked up on use like the audio player, so a binary without them (Expo Go, iOS, a build made before the
 * module) leaves the service unavailable instead of failing at load. No rule lives here.
 */
import type { ZipExtractPort, ZipProbePort } from './zip-service'

type ZipExtractModule = NonNullable<typeof import('../modules/zip-extract').default>
type AudioPlayerModule = NonNullable<typeof import('../modules/audio-player').default>

export function createNativeZipPorts(): { extract: ZipExtractPort | null; probe: ZipProbePort | null } {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- looked up on use, not at module load
  const zip = (require('../modules/zip-extract').default as ZipExtractModule | null) ?? null
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- looked up on use, not at module load
  const audio = (require('../modules/audio-player').default as AudioPlayerModule | null) ?? null
  return {
    extract: zip ? { extractEntry: (options) => zip.extractEntry(options), cancel: (cancelId) => zip.cancel(cancelId) } : null,
    probe: audio && typeof audio.probeFile === 'function' ? { probeFile: (rel) => audio.probeFile(rel) } : null,
  }
}
