import { audioFormatFromExtension } from './audio-formats.js'

/**
 * What the parser must report for a file to be accepted as `format` (spec 022 research R2: moved from Desktop's
 * `audio.adapter.ts`, behaviour-identical, so both hosts accept the same files). The extension alone proves nothing
 * (`.m4a` may hold ALAC, `.ogg` may hold Speex, a text file can be renamed `.wav`), so container AND codec are checked.
 * Real M4B files often carry an `M4A` ftyp brand, so both MP4 audio formats accept any MP4-family brand; the codec is what
 * matters. The strings are the ones `music-metadata` reports; this module never imports the parser.
 */
const ACCEPTED: Readonly<Record<string, { container: RegExp; codec: RegExp; label: string }>> = {
  mp3: { container: /^MPEG$/i, codec: /^MPEG \d(\.\d)? Layer 3$/i, label: 'MP3' },
  m4a: { container: /^(M4A|M4B|MP4|isom|mp42)/i, codec: /AAC/i, label: 'M4A (AAC)' },
  m4b: { container: /^(M4A|M4B|MP4|isom|mp42)/i, codec: /AAC/i, label: 'M4B (AAC)' },
  aac: { container: /^ADTS/i, codec: /AAC/i, label: 'AAC (ADTS)' },
  wav: { container: /^WAVE$/i, codec: /^(PCM|IEEE_FLOAT)$/i, label: 'WAV (PCM)' },
  flac: { container: /^FLAC$/i, codec: /^FLAC$/i, label: 'FLAC' },
  ogg: { container: /^Ogg$/i, codec: /^(Vorbis|Opus)/i, label: 'Ogg (Vorbis/Opus)' },
  opus: { container: /^Ogg$/i, codec: /^Opus/i, label: 'Opus' },
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

/**
 * Why a file is not accepted:
 *  - `unknown_format`     — no audio rule for that format / extension;
 *  - `aiff_not_supported` — AIFF is recognised but never imported (no player decodes it);
 *  - `unreadable`         — the parser found no container or no codec (a renamed non-audio file);
 *  - `mismatch`           — the parser found a container / codec that is not that format.
 */
export type AudioProbeRefusal = 'unknown_format' | 'aiff_not_supported' | 'unreadable' | 'mismatch'

export type AudioProbeDecision =
  | { ok: true; format: string }
  | { ok: false; reason: 'unknown_format' }
  | { ok: false; reason: 'aiff_not_supported' | 'unreadable'; format: string }
  | { ok: false; reason: 'mismatch'; format: string; found: { container: string; codec: string } }

export interface AudioProbeInput {
  /** The format key (`'mp3'`); wins over `extension` when both are given. */
  format?: string | null
  /** The file extension, with or without the dot, any case. */
  extension?: string | null
  /** What the parser reports (`music-metadata` `format.container` / `format.codec`). */
  container?: string | null
  codec?: string | null
}

/** The human label of a format's rule (`'M4B (AAC)'`), as Desktop's import messages use it; undefined without a rule. */
export function audioFormatLabel(format: string | null | undefined): string | undefined {
  return typeof format === 'string' && has(ACCEPTED, format) ? ACCEPTED[format]?.label : undefined
}

/** Accept a file as an audio format only if the parser's container AND codec match that format's rule. Pure. */
export function decideAudioFormat(input: AudioProbeInput): AudioProbeDecision {
  const format = typeof input.format === 'string' && input.format ? input.format : audioFormatFromExtension(input.extension)
  if (format === 'aiff') return { ok: false, reason: 'aiff_not_supported', format }
  if (!format || !has(ACCEPTED, format)) return { ok: false, reason: 'unknown_format' }
  const rule = ACCEPTED[format] as { container: RegExp; codec: RegExp }
  const { container, codec } = input
  if (!container || !codec) return { ok: false, reason: 'unreadable', format }
  if (!rule.container.test(container) || !rule.codec.test(codec)) {
    return { ok: false, reason: 'mismatch', format, found: { container, codec } }
  }
  return { ok: true, format }
}
