/**
 * Which audio files the app accepts, judged by what the parser (`music-metadata`) reports for the file's CONTAINER and
 * CODEC — never by the extension alone (`.m4a` may hold ALAC, `.ogg` may hold Speex, a text file can be renamed `.wav`).
 *
 * Moved unchanged from Desktop's `platforms/electron/adapters/audio.adapter.ts` (spec 022, research R2) so that Desktop
 * and the phone accept exactly the same files. Pure: the caller runs the parser and passes its two strings in.
 * Real M4B files often carry an `M4A` ftyp brand, so both MP4 audio formats accept any MP4-family brand; the codec is
 * what matters.
 */

interface AcceptanceRule {
  readonly container: RegExp
  readonly codec: RegExp
  readonly label: string
}

const ACCEPTED: Readonly<Record<string, AcceptanceRule>> = {
  mp3: { container: /^MPEG$/i, codec: /^MPEG \d(\.\d)? Layer 3$/i, label: 'MP3' },
  m4a: { container: /^(M4A|M4B|MP4|isom|mp42)/i, codec: /AAC/i, label: 'M4A (AAC)' },
  m4b: { container: /^(M4A|M4B|MP4|isom|mp42)/i, codec: /AAC/i, label: 'M4B (AAC)' },
  aac: { container: /^ADTS/i, codec: /AAC/i, label: 'AAC (ADTS)' },
  wav: { container: /^WAVE$/i, codec: /^(PCM|IEEE_FLOAT)$/i, label: 'WAV (PCM)' },
  flac: { container: /^FLAC$/i, codec: /^FLAC$/i, label: 'FLAC' },
  ogg: { container: /^Ogg$/i, codec: /^(Vorbis|Opus)/i, label: 'Ogg (Vorbis/Opus)' },
  opus: { container: /^Ogg$/i, codec: /^Opus/i, label: 'Opus' },
}

export type AudioRefusalReason =
  /** AIFF / `.aif`: recognised, but neither host can decode it (no transcoding). */
  | 'aiff_not_supported'
  /** No acceptance rule for this format key. */
  | 'unknown_format'
  /** The parser found no container or no codec (damaged header, or not audio at all). */
  | 'unreadable'
  /** A container / codec this format does not accept (e.g. ALAC in `.m4a`). */
  | 'not_accepted'

export type AudioAcceptance =
  | { ok: true; format: string; label: string }
  | { ok: false; reason: 'aiff_not_supported' | 'unknown_format'; format: string }
  | { ok: false; reason: 'unreadable'; format: string; label: string }
  | { ok: false; reason: 'not_accepted'; format: string; label: string; container: string; codec: string }

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/** The format's display name (`'M4A (AAC)'`), or undefined for a format with no rule. */
export function audioAcceptanceLabel(format: string): string | undefined {
  return has(ACCEPTED, format) ? ACCEPTED[format]?.label : undefined
}

/**
 * Whether a file of `format` whose parser reported `container` / `codec` is accepted. `format` is the key the extension
 * mapped to (`audioFormatFromExtension`).
 */
export function acceptAudioFile(input: {
  format: string
  container: string | null | undefined
  codec: string | null | undefined
}): AudioAcceptance {
  const { format, container, codec } = input
  if (format === 'aiff') return { ok: false, reason: 'aiff_not_supported', format }
  const rule = has(ACCEPTED, format) ? ACCEPTED[format] : undefined
  if (!rule) return { ok: false, reason: 'unknown_format', format }
  if (!container || !codec) return { ok: false, reason: 'unreadable', format, label: rule.label }
  if (!rule.container.test(container) || !rule.codec.test(codec)) {
    return { ok: false, reason: 'not_accepted', format, label: rule.label, container, codec }
  }
  return { ok: true, format, label: rule.label }
}
