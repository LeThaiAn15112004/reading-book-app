/**
 * Audio formats the app imports, and the MIME type the app itself sends for each.
 *
 * The MIME is decided here, never taken from the renderer or from the file name. A MIME mapping or an
 * extension is NOT evidence that a format plays: `AUDIO_FORMAT_STATUS` records what has actually been
 * shown (docs/implementation_plan/audiobook_implementation_plan.md).
 *
 *  - `verified`    — played, paused, resumed and seeked in the app's Chromium with a real encoder-made file.
 *  - `pending`     — accepted and wired end to end, but not yet played with a real encoder-made file
 *                    (no format is pending today; a new one starts here).
 *  - `unsupported` — the bundled Chromium cannot decode it; recognised only so the import can say why.
 */
export type AudioPlaybackStatus = 'verified' | 'pending' | 'unsupported'

interface AudioFormatInfo {
  readonly mime: string
  readonly status: AudioPlaybackStatus
}

const AUDIO_FORMATS: Readonly<Record<string, AudioFormatInfo>> = {
  mp3: { mime: 'audio/mpeg', status: 'verified' },
  m4a: { mime: 'audio/mp4', status: 'verified' },
  m4b: { mime: 'audio/mp4', status: 'verified' },
  aac: { mime: 'audio/aac', status: 'verified' },
  wav: { mime: 'audio/wav', status: 'verified' },
  flac: { mime: 'audio/flac', status: 'verified' },
  ogg: { mime: 'audio/ogg', status: 'verified' },
  opus: { mime: 'audio/ogg', status: 'verified' },
  aiff: { mime: 'audio/aiff', status: 'unsupported' },
}

/** Extension (with or without dot, any case) → format key. `.aif` is an alias of `aiff`. */
const FORMAT_BY_EXTENSION: Readonly<Record<string, string>> = {
  mp3: 'mp3',
  m4a: 'm4a',
  m4b: 'm4b',
  aac: 'aac',
  wav: 'wav',
  flac: 'flac',
  ogg: 'ogg',
  opus: 'opus',
  aiff: 'aiff',
  aif: 'aiff',
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/** Format key for a file extension (`'.AIF'` → `'aiff'`), or undefined. Recognises unsupported ones too. */
export function audioFormatFromExtension(ext: string | null | undefined): string | undefined {
  if (typeof ext !== 'string') return undefined
  const key = ext.trim().toLowerCase().replace(/^\./, '')
  return has(FORMAT_BY_EXTENSION, key) ? FORMAT_BY_EXTENSION[key] : undefined
}

/** True for an audiobook format the app can import and stream (never `unsupported` ones). */
export function isAudioFormat(format: string | null | undefined): boolean {
  return audioPlaybackStatus(format) !== undefined && audioPlaybackStatus(format) !== 'unsupported'
}

export function audioMimeForFormat(format: string | null | undefined): string | undefined {
  return isAudioFormat(format) ? AUDIO_FORMATS[format as string]?.mime : undefined
}

export function audioPlaybackStatus(format: string | null | undefined): AudioPlaybackStatus | undefined {
  return typeof format === 'string' && has(AUDIO_FORMATS, format) ? AUDIO_FORMATS[format]?.status : undefined
}

/** Every importable audio format key, in a stable order. */
export const AUDIO_FORMAT_KEYS: readonly string[] = Object.keys(AUDIO_FORMATS).filter(
  (k) => AUDIO_FORMATS[k]?.status !== 'unsupported',
)

/**
 * Spec 022 (research R8, FR-003): the PHONE's own playback status per format, separate from Desktop's Chromium status above.
 * The phone plays through its native player (Media3 / ExoPlayer), so a format counts as `verified` there only once a real
 * encoder-made file of it has played, paused, resumed and seeked through that player on BOTH reference phones
 * (specs/022-mobile-audiobooks/quickstart.md D2). Every format starts `pending`. AIFF is not here: it is refused by the
 * acceptance table (`audio-probe.ts`).
 */
export type PhoneAudioPlaybackStatus = 'verified' | 'pending'

export const PHONE_AUDIO_PLAYBACK_STATUS: Readonly<Record<string, PhoneAudioPlaybackStatus>> = {
  mp3: 'pending',
  m4a: 'pending',
  m4b: 'pending',
  aac: 'pending',
  wav: 'pending',
  flac: 'pending',
  ogg: 'pending',
  opus: 'pending',
}

export function phoneAudioPlaybackStatus(format: string | null | undefined): PhoneAudioPlaybackStatus | undefined {
  return typeof format === 'string' && has(PHONE_AUDIO_PLAYBACK_STATUS, format) ? PHONE_AUDIO_PLAYBACK_STATUS[format] : undefined
}

/**
 * The audio formats the phone offers for import. A release build: only `verified` ones (FR-003). A development build
 * (`allowPending: true`): every phone format, so that the device verification itself can import real files.
 */
export function phoneImportableAudioFormats(options: { allowPending: boolean }): string[] {
  return Object.keys(PHONE_AUDIO_PLAYBACK_STATUS).filter(
    (k) => PHONE_AUDIO_PLAYBACK_STATUS[k] === 'verified' || (options.allowPending && PHONE_AUDIO_PLAYBACK_STATUS[k] === 'pending'),
  )
}
