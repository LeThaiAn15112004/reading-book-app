import { describe, expect, it } from 'vitest'
import { acceptAudioFile, audioAcceptanceLabel } from '../../src/audio/audio-probe'

/**
 * Spec 022 T007: the container + codec acceptance moved from Desktop's `audio.adapter.ts` into core, unchanged. The cases
 * below are the strings `music-metadata` reports for real files, as Desktop accepted / refused them before the move.
 */
describe('acceptAudioFile — accepted pairs (as Desktop accepted them)', () => {
  it.each([
    ['mp3', 'MPEG', 'MPEG 1 Layer 3'],
    ['mp3', 'mpeg', 'MPEG 2.5 Layer 3'],
    ['m4a', 'M4A/mp42/isom', 'MPEG-4/AAC'],
    ['m4a', 'isom/iso2/mp41', 'MPEG-4/AAC+SBR'],
    ['m4b', 'M4B/isom', 'MPEG-4/AAC'],
    ['m4b', 'M4A/isom/iso2', 'AAC'],
    ['m4b', 'mp42/isom', 'MPEG-4/AAC'],
    ['aac', 'ADTS/MPEG-4', 'AAC LC'],
    ['wav', 'WAVE', 'PCM'],
    ['wav', 'WAVE', 'IEEE_FLOAT'],
    ['flac', 'FLAC', 'FLAC'],
    ['ogg', 'Ogg', 'Vorbis I'],
    ['ogg', 'Ogg', 'Opus'],
    ['opus', 'Ogg', 'Opus'],
  ])('%s: %s / %s', (format, container, codec) => {
    expect(acceptAudioFile({ format, container, codec })).toEqual({ ok: true, format, label: audioAcceptanceLabel(format) })
  })
})

describe('acceptAudioFile — refusals', () => {
  it('refuses AIFF with its own reason (the extension alias too is mapped to aiff by the caller)', () => {
    expect(acceptAudioFile({ format: 'aiff', container: 'AIFF', codec: 'PCM' })).toEqual({ ok: false, reason: 'aiff_not_supported', format: 'aiff' })
  })

  it('refuses a format with no rule', () => {
    expect(acceptAudioFile({ format: 'wma', container: 'ASF', codec: 'WMA' })).toEqual({ ok: false, reason: 'unknown_format', format: 'wma' })
    expect(acceptAudioFile({ format: 'toString', container: 'x', codec: 'y' })).toMatchObject({ ok: false, reason: 'unknown_format' })
  })

  it('refuses a file the parser could not read (no container or no codec — e.g. a text file renamed .mp3)', () => {
    expect(acceptAudioFile({ format: 'mp3', container: undefined, codec: undefined })).toEqual({
      ok: false,
      reason: 'unreadable',
      format: 'mp3',
      label: 'MP3',
    })
    expect(acceptAudioFile({ format: 'wav', container: 'WAVE', codec: '' })).toMatchObject({ ok: false, reason: 'unreadable' })
  })

  it.each([
    ['mp3', 'MPEG', 'MPEG 1 Layer 2'], // MP2 renamed .mp3
    ['m4a', 'M4A/isom', 'ALAC'], // Apple Lossless
    ['m4b', 'MPEG', 'MPEG 1 Layer 3'], // an MP3 renamed .m4b
    ['aac', 'M4A', 'AAC'], // AAC in MP4, not ADTS
    ['wav', 'WAVE', 'ADPCM'],
    ['flac', 'Ogg', 'FLAC'],
    ['ogg', 'Ogg', 'Speex'],
    ['opus', 'Ogg', 'Vorbis I'],
  ])('%s: %s / %s is not accepted', (format, container, codec) => {
    expect(acceptAudioFile({ format, container, codec })).toEqual({
      ok: false,
      reason: 'not_accepted',
      format,
      label: audioAcceptanceLabel(format),
      container,
      codec,
    })
  })
})

describe('audioAcceptanceLabel', () => {
  it('names each format as Desktop did', () => {
    expect(audioAcceptanceLabel('m4a')).toBe('M4A (AAC)')
    expect(audioAcceptanceLabel('ogg')).toBe('Ogg (Vorbis/Opus)')
    expect(audioAcceptanceLabel('aiff')).toBeUndefined()
  })
})
