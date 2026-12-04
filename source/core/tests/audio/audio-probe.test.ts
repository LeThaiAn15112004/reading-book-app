import { describe, expect, it } from 'vitest'
import { AUDIO_FORMAT_KEYS } from '../../src/audio/audio-formats'
import { audioFormatLabel, decideAudioFormat } from '../../src/audio/audio-probe'

/**
 * The container + codec acceptance table, moved from Desktop's `audio.adapter.ts` (spec 022 T007/T009). Every case below is
 * what the adapter accepted / refused before the move, with the strings `music-metadata` reports.
 */
const ACCEPTED_CASES: Array<[format: string, container: string, codec: string]> = [
  ['mp3', 'MPEG', 'MPEG 1 Layer 3'],
  ['mp3', 'mpeg', 'MPEG 2.5 Layer 3'],
  ['mp3', 'MPEG', 'MPEG 2 Layer 3'],
  ['m4a', 'M4A/isom/iso2', 'AAC'],
  ['m4a', 'isom/iso2/mp41', 'MPEG-4/AAC'],
  ['m4a', 'mp42/isom', 'AAC'],
  ['m4b', 'M4B/isom', 'AAC'],
  ['m4b', 'M4A/mp42/isom', 'MPEG-4/AAC'],
  ['m4b', 'MP4', 'AAC'],
  ['aac', 'ADTS/MPEG-4', 'AAC'],
  ['aac', 'ADTS/MPEG-2', 'AAC LC'],
  ['wav', 'WAVE', 'PCM'],
  ['wav', 'wave', 'IEEE_FLOAT'],
  ['flac', 'FLAC', 'FLAC'],
  ['ogg', 'Ogg', 'Vorbis I'],
  ['ogg', 'Ogg', 'Opus'],
  ['opus', 'Ogg', 'Opus'],
]

const REFUSED_CASES: Array<[format: string, container: string, codec: string]> = [
  ['mp3', 'MPEG', 'MPEG 1 Layer 2'],
  ['mp3', 'WAVE', 'PCM'],
  ['m4a', 'M4A/isom', 'ALAC'],
  ['m4b', 'qt', 'AAC'],
  ['aac', 'MPEG', 'AAC'],
  ['wav', 'WAVE', 'ADPCM'],
  ['flac', 'Ogg', 'FLAC'],
  ['ogg', 'Ogg', 'Speex'],
  ['opus', 'Ogg', 'Vorbis I'],
  ['opus', 'Matroska', 'Opus'],
]

describe('decideAudioFormat', () => {
  it.each(ACCEPTED_CASES)('%s: %s / %s is accepted', (format, container, codec) => {
    expect(decideAudioFormat({ format, container, codec })).toEqual({ ok: true, format })
  })

  it.each(REFUSED_CASES)('%s: %s / %s is refused as a mismatch', (format, container, codec) => {
    expect(decideAudioFormat({ format, container, codec })).toEqual({
      ok: false,
      reason: 'mismatch',
      format,
      found: { container, codec },
    })
  })

  it('a file the parser reads no container or codec from is unreadable (a renamed text file)', () => {
    expect(decideAudioFormat({ format: 'mp3', container: undefined, codec: undefined })).toEqual({ ok: false, reason: 'unreadable', format: 'mp3' })
    expect(decideAudioFormat({ format: 'wav', container: 'WAVE', codec: '' })).toEqual({ ok: false, reason: 'unreadable', format: 'wav' })
    expect(decideAudioFormat({ format: 'flac', container: null, codec: 'FLAC' })).toEqual({ ok: false, reason: 'unreadable', format: 'flac' })
  })

  it('AIFF has its own reason, whatever the parser found', () => {
    expect(decideAudioFormat({ format: 'aiff', container: 'AIFF', codec: 'PCM' })).toEqual({ ok: false, reason: 'aiff_not_supported', format: 'aiff' })
    expect(decideAudioFormat({ extension: '.AIF', container: 'AIFF', codec: 'PCM' })).toEqual({ ok: false, reason: 'aiff_not_supported', format: 'aiff' })
  })

  it('an extension resolves to its format (any case, with or without the dot)', () => {
    expect(decideAudioFormat({ extension: '.MP3', container: 'MPEG', codec: 'MPEG 1 Layer 3' })).toEqual({ ok: true, format: 'mp3' })
    expect(decideAudioFormat({ extension: 'm4b', container: 'M4A/isom', codec: 'AAC' })).toEqual({ ok: true, format: 'm4b' })
  })

  it('an extension / format with no rule is refused as unknown', () => {
    expect(decideAudioFormat({ extension: '.wma', container: 'ASF', codec: 'WMA' })).toEqual({ ok: false, reason: 'unknown_format' })
    expect(decideAudioFormat({ format: 'epub', container: 'ZIP', codec: 'x' })).toEqual({ ok: false, reason: 'unknown_format' })
    expect(decideAudioFormat({ format: '__proto__', container: 'MPEG', codec: 'MPEG 1 Layer 3' })).toEqual({ ok: false, reason: 'unknown_format' })
    expect(decideAudioFormat({ container: 'MPEG', codec: 'MPEG 1 Layer 3' })).toEqual({ ok: false, reason: 'unknown_format' })
  })

  it('the format wins over the extension when both are given', () => {
    expect(decideAudioFormat({ format: 'mp3', extension: '.wav', container: 'MPEG', codec: 'MPEG 1 Layer 3' })).toEqual({ ok: true, format: 'mp3' })
  })

  it('every importable format has a rule and a label', () => {
    for (const f of AUDIO_FORMAT_KEYS) {
      expect(audioFormatLabel(f)).toBeTruthy()
      expect(decideAudioFormat({ format: f, container: '', codec: '' })).toMatchObject({ reason: 'unreadable' })
    }
    expect(audioFormatLabel('aiff')).toBeUndefined()
  })

  it('labels match the adapter messages', () => {
    expect(audioFormatLabel('mp3')).toBe('MP3')
    expect(audioFormatLabel('m4a')).toBe('M4A (AAC)')
    expect(audioFormatLabel('m4b')).toBe('M4B (AAC)')
    expect(audioFormatLabel('aac')).toBe('AAC (ADTS)')
    expect(audioFormatLabel('wav')).toBe('WAV (PCM)')
    expect(audioFormatLabel('flac')).toBe('FLAC')
    expect(audioFormatLabel('ogg')).toBe('Ogg (Vorbis/Opus)')
    expect(audioFormatLabel('opus')).toBe('Opus')
  })
})
