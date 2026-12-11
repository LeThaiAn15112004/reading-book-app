/**
 * Spec 027 (FR-002, FR-021; contracts/phone-platform-availability.md): an iPhone build where audiobooks are not switched
 * on offers none — audio files and ZIPs are refused at the pick, before anything is copied, with the iPhone reason; the
 * `audio` and `zipImport` groups answer NOT_AVAILABLE_ON_PLATFORM; the host adapter reports both features unavailable.
 * An iPhone development build and Android keep the spec 022 / 026 behaviour.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { isFeatureAvailable } from '@app/platforms/host'
import { setAllowPendingAudioFormats } from '../bridge/import-audio'
import { buildMp3 } from './audio-fixtures'
import { count, createFakeHost, type FakeHost } from './fake-host'

let host: FakeHost | null = null
afterEach(() => {
  setAllowPendingAudioFormats(true)
  host?.sql.db.close()
  host = null
})

const nothingCopied = (h: FakeHost) => {
  expect(count(h, 'books')).toBe(0)
  expect(h.fs.list('books'), 'books/').toEqual([])
  expect(h.fs.list('staging'), 'staging/').toEqual([])
  expect(h.requests).not.toContain('files.stage')
}

describe('iPhone release build without audiobooks', () => {
  it('reports audiobooks and the ZIP import unavailable', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: false })
    expect(isFeatureAvailable('audiobooks')).toBe(false)
    expect(isFeatureAvailable('audiobookZipImport')).toBe(false)
    expect(isFeatureAvailable('cloudSources')).toBe(false) // the rest of the table is unchanged
  })

  it('refuses an MP3 at the pick with the iPhone reason; nothing is copied', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: false })
    host.fs.queuePick('book.mp3', buildMp3({ title: 'T' }))
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format', errorMessage: 'Audiobooks are not available on iPhone yet. Nothing was added.' })
    nothingCopied(host)
    expect(host.audio.calls.filter((c) => c.startsWith('probe'))).toEqual([])
  })

  it('refuses a ZIP at the pick with the same reason', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: false })
    host.fs.queuePick('Book.zip', new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]))
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format', errorMessage: 'Audiobooks are not available on iPhone yet. Nothing was added.' })
    nothingCopied(host)
  })

  it('still imports text books', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: false })
    host.fs.queuePick('notes.txt', 'Hello')
    expect(await host.api.import.fromFile()).toEqual({ ok: true, bookId: expect.any(String) })
  })

  it('answers NOT_AVAILABLE_ON_PLATFORM from the audio and zipImport groups', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: false })
    await expect(host.api.audio.getTracks('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
    await expect(host.api.zipImport.inspectPicked()).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
  })
})

describe('iPhone development build', () => {
  it('imports an MP3 as on Android (the native probe decides it plays)', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: true })
    expect(isFeatureAvailable('audiobooks')).toBe(true)
    host.fs.queuePick('book.mp3', buildMp3({ title: 'T' }))
    host.audio.durationOfFile = () => 12
    expect(await host.api.import.fromFile()).toEqual({ ok: true, bookId: expect.any(String) })
  })

  it('refuses Ogg / Opus even in a development build (unsupported on iPhone), after the probe, leaving nothing', async () => {
    host = await createFakeHost({ platform: 'ios', developmentBuild: true })
    expect(host.api.import).toBeDefined()
    const { phoneAudioImportFormats } = await import('../bridge/import-audio')
    expect(phoneAudioImportFormats()).not.toContain('ogg')
    expect(phoneAudioImportFormats()).not.toContain('opus')
    host.fs.queuePick('book.ogg', new Uint8Array([0x4f, 0x67, 0x67, 0x53]))
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format' })
    expect(count(host, 'books')).toBe(0)
  })
})

describe('Android', () => {
  it('is unchanged: audiobooks available in a release build too', async () => {
    host = await createFakeHost({ platform: 'android', developmentBuild: false })
    expect(isFeatureAvailable('audiobooks')).toBe(true)
    expect(isFeatureAvailable('audiobookZipImport')).toBe(true)
  })
})
