import { describe, expect, it } from 'vitest'
import {
  AUDIO_FORMAT_KEYS,
  audioFormatFromExtension,
  audioMimeForFormat,
  audioPlaybackStatus,
  isAudioFormat,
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

describe('phone playback status (spec 022 R8, spec 027 R6: per platform)', () => {
  it('Android: every phone format starts pending (unchanged); AIFF is not in the table', async () => {
    const { PHONE_AUDIO_PLAYBACK_STATUS, phoneAudioPlaybackStatus } = await import('../../src/audio/audio-formats')
    expect(Object.keys(PHONE_AUDIO_PLAYBACK_STATUS.android).sort()).toEqual([...AUDIO_FORMAT_KEYS].sort())
    for (const f of AUDIO_FORMAT_KEYS) expect(phoneAudioPlaybackStatus(f, 'android')).toBe('pending')
    expect(phoneAudioPlaybackStatus('aiff', 'android')).toBeUndefined()
    expect(phoneAudioPlaybackStatus('toString', 'android')).toBeUndefined()
    expect(phoneAudioPlaybackStatus(null, 'android')).toBeUndefined()
  })

  it('iOS: every format key is present; OGG and Opus are unsupported, the others pending', async () => {
    const { PHONE_AUDIO_PLAYBACK_STATUS, phoneAudioPlaybackStatus } = await import('../../src/audio/audio-formats')
    expect(Object.keys(PHONE_AUDIO_PLAYBACK_STATUS.ios).sort()).toEqual([...AUDIO_FORMAT_KEYS].sort())
    expect(phoneAudioPlaybackStatus('ogg', 'ios')).toBe('unsupported')
    expect(phoneAudioPlaybackStatus('opus', 'ios')).toBe('unsupported')
    for (const f of ['mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac']) expect(phoneAudioPlaybackStatus(f, 'ios')).toBe('pending')
    expect(phoneAudioPlaybackStatus('aiff', 'ios')).toBeUndefined()
    expect(phoneAudioPlaybackStatus('toString', 'ios')).toBeUndefined()
    expect(phoneAudioPlaybackStatus(undefined, 'ios')).toBeUndefined()
  })

  it('a release build offers no pending format; a development build offers pending ones, never unsupported or AIFF', async () => {
    const { phoneImportableAudioFormats } = await import('../../src/audio/audio-formats')
    for (const platform of ['android', 'ios'] as const) {
      expect(phoneImportableAudioFormats({ allowPending: false, platform })).toEqual([])
      expect(phoneImportableAudioFormats({ allowPending: true, platform })).not.toContain('aiff')
    }
    expect([...phoneImportableAudioFormats({ allowPending: true, platform: 'android' })].sort()).toEqual([...AUDIO_FORMAT_KEYS].sort())
    const ios = phoneImportableAudioFormats({ allowPending: true, platform: 'ios' })
    expect(ios).not.toContain('ogg')
    expect(ios).not.toContain('opus')
    expect([...ios].sort()).toEqual(['aac', 'flac', 'm4a', 'm4b', 'mp3', 'wav'])
  })

  it('the Desktop status is not touched', () => {
    for (const f of AUDIO_FORMAT_KEYS) expect(audioPlaybackStatus(f)).toBe('verified')
  })
})
