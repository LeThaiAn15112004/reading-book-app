import { describe, expect, it } from 'vitest'
import {
  AUDIO_FORMAT_KEYS,
  PHONE_AUDIO_PLAYBACK_STATUS,
  audioFormatFromExtension,
  audioMimeForFormat,
  audioPlaybackStatus,
  isAudioFormat,
  phoneAudioPlaybackStatus,
  phoneImportableAudioFormats,
} from '../../src/audio/audio-formats'
import { DocumentFormat, isDocumentFormat } from '../../src/domain/book/document-format'

describe('audioFormatFromExtension', () => {
  it.each([
    ['.mp3', 'mp3'],
    ['M4A', 'm4a'],
    ['.M4B', 'm4b'],
    ['aac', 'aac'],
    ['.WAV', 'wav'],
    ['.flac', 'flac'],
    ['.ogg', 'ogg'],
    ['.opus', 'opus'],
    ['.aiff', 'aiff'],
    ['.aif', 'aiff'],
    ['  .AIF ', 'aiff'],
  ])('%s → %s', (ext, format) => {
    expect(audioFormatFromExtension(ext)).toBe(format)
  })

  it.each(['.zip', '.mp4', '.wma', '', '.mp3.exe', '.toString', '.__proto__'])('%j is not an audio extension', (ext) => {
    expect(audioFormatFromExtension(ext)).toBeUndefined()
  })

  it('tolerates non-strings', () => {
    expect(audioFormatFromExtension(undefined)).toBeUndefined()
    expect(audioFormatFromExtension(null)).toBeUndefined()
  })
})

describe('MIME and playback status', () => {
  it('owns one MIME per importable format', () => {
    expect(audioMimeForFormat('mp3')).toBe('audio/mpeg')
    expect(audioMimeForFormat('m4a')).toBe('audio/mp4')
    expect(audioMimeForFormat('m4b')).toBe('audio/mp4')
    expect(audioMimeForFormat('aac')).toBe('audio/aac')
    expect(audioMimeForFormat('wav')).toBe('audio/wav')
    expect(audioMimeForFormat('flac')).toBe('audio/flac')
    expect(audioMimeForFormat('ogg')).toBe('audio/ogg')
    expect(audioMimeForFormat('opus')).toBe('audio/ogg')
  })

  it('does not serve AIFF or unknown formats', () => {
    expect(isAudioFormat('aiff')).toBe(false)
    expect(audioMimeForFormat('aiff')).toBeUndefined()
    expect(audioMimeForFormat('epub')).toBeUndefined()
    expect(audioMimeForFormat('constructor')).toBeUndefined()
    expect(audioMimeForFormat(null)).toBeUndefined()
  })

  it('records every importable format as verified; AIFF as unsupported', () => {
    for (const f of ['mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'opus']) expect(audioPlaybackStatus(f)).toBe('verified')
    expect(audioPlaybackStatus('aiff')).toBe('unsupported')
    expect(audioPlaybackStatus('pdf')).toBeUndefined()
  })

  it('every importable audio key is a DocumentFormat; AIFF is not one', () => {
    expect([...AUDIO_FORMAT_KEYS].sort()).toEqual(['aac', 'flac', 'm4a', 'm4b', 'mp3', 'ogg', 'opus', 'wav'])
    for (const k of AUDIO_FORMAT_KEYS) expect(isDocumentFormat(k)).toBe(true)
    expect(isDocumentFormat('aiff')).toBe(false)
    expect(DocumentFormat.Opus).toBe('opus')
  })
})

describe('phone playback status (spec 022, research R8)', () => {
  it('covers exactly the importable formats; AIFF is not on the phone list', () => {
    expect(Object.keys(PHONE_AUDIO_PLAYBACK_STATUS).sort()).toEqual([...AUDIO_FORMAT_KEYS].sort())
    expect(phoneAudioPlaybackStatus('aiff')).toBeUndefined()
    expect(phoneAudioPlaybackStatus('epub')).toBeUndefined()
    expect(phoneAudioPlaybackStatus('constructor')).toBeUndefined()
  })

  it('every format starts pending (until the device verification flips it)', () => {
    for (const f of AUDIO_FORMAT_KEYS) expect(phoneAudioPlaybackStatus(f)).toBe('pending')
  })

  it('a release build offers only verified formats: none yet', () => {
    expect(phoneImportableAudioFormats({ allowPending: false })).toEqual([])
  })

  it('a development build offers every phone format, never AIFF', () => {
    const dev = phoneImportableAudioFormats({ allowPending: true })
    expect([...dev].sort()).toEqual([...AUDIO_FORMAT_KEYS].sort())
    expect(dev).not.toContain('aiff')
  })
})
