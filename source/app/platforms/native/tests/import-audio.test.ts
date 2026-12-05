/**
 * Spec 022 T025: importing an audiobook on the phone (fake host: real file / SQL services, scriptable native player).
 * copy → fingerprint → duplicate check → probe (plays; duration) → details by ranges → accepted on the PARSER's
 * container + codec (core `decideAudioFormat`) → cover → one row. Every refusal and cancel leaves no row, no copy, no cover.
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setAllowPendingAudioFormats, setAudioCoverConverter } from '../bridge/import-audio'
import { buildM4b, buildMp3, PNG_1X1 } from './audio-fixtures'
import { count, createFakeHost, type FakeHost } from './fake-host'

let host: FakeHost
beforeEach(async () => {
  setAllowPendingAudioFormats(true) // every phone format is still `pending` (device verification T078)
  setAudioCoverConverter(null)
  host = await createFakeHost()
})
afterEach(() => {
  setAllowPendingAudioFormats(true)
  setAudioCoverConverter(null)
  host.sql.db.close()
})

const nothingLeft = (h: FakeHost) => {
  expect(count(h, 'books')).toBe(0)
  expect(h.fs.list('books'), 'books/').toEqual([])
  expect(h.fs.list('covers'), 'covers/').toEqual([])
  expect(h.fs.list('staging'), 'staging/').toEqual([])
}

const row = (bookId: string) => host.sql.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as Record<string, string>

describe('audiobook import on the phone', () => {
  it('MP3: row with the parser’s format, tags, duration from the probe, PNG cover, chapters readable; steps shown', async () => {
    const bytes = buildMp3({ title: 'Dế Mèn', artist: 'Tô Hoài', album: 'Truyện', genre: 'Thiếu nhi', picture: PNG_1X1, chapters: [['c1', 'Một', 0, 60_000]] })
    host.fs.queuePick('de-men.mp3', bytes)
    host.audio.durationOfFile = () => 5025.5
    const steps: string[] = []
    host.api.import.onProgress((p) => p.step && steps.push(p.step))
    const result = await host.api.import.fromFile()
    expect(result).toEqual({ ok: true, bookId: expect.any(String) })
    const id = result.bookId!
    expect(row(id)).toMatchObject({ file_format: 'mp3', title: 'Dế Mèn', sha256: createHash('sha256').update(bytes).digest('hex'), cover_path: `covers/${id}.png` })
    expect(JSON.parse(row(id).metadata_json!)).toMatchObject({ durationSeconds: 5025.5, description: 'Album: Truyện', fileSizeBytes: bytes.length })
    expect(JSON.parse(row(id).genres_json!)).toEqual(['Thiếu nhi'])
    expect(await host.api.library.getBook(id)).toMatchObject({ author: 'Tô Hoài' })
    expect(host.fs.files.get(`covers/${id}.png`)).toEqual(PNG_1X1)
    expect(host.audio.calls).toContain(`probe ${id}`)
    expect(steps).toEqual(expect.arrayContaining(['copying', 'verifying', 'reading', 'saving']))
    expect(steps.indexOf('verifying')).toBeLessThan(steps.indexOf('reading'))
    expect((await host.api.audio.getChapters(id)).chapters).toEqual([{ id: 'c1', title: 'Một', startSeconds: 0, endSeconds: 60 }])
    expect(host.fs.list('staging')).toEqual([])
  })

  it('M4B without tags: title from the file name, no cover, unknown duration left out', async () => {
    host.fs.queuePick('Long Book.m4b', buildM4b({ mediaBytes: 64 * 1024 }))
    host.audio.durationOfFile = () => 0
    const { bookId } = await host.api.import.fromFile()
    expect(row(bookId!)).toMatchObject({ file_format: 'm4b', title: 'Long Book', cover_path: null })
    expect(JSON.parse(row(bookId!).metadata_json!).durationSeconds).toBeUndefined()
  })

  it('a JPEG cover is stored as PNG; one that does not decode or is over 4 MB → no stored cover', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    const withPicture = (n: number) => {
      const mp3 = buildMp3({ title: `T${n}`, picture: PNG_1X1, frames: 20 + n })
      // Turn the APIC into a JPEG of the same length: mime "image/png" → "image/jpg", bytes replaced.
      const at = indexOf(mp3, PNG_1X1)
      const out = mp3.slice()
      out.set(new TextEncoder().encode('image/jpg'), indexOf(mp3, new TextEncoder().encode('image/png')))
      out.set(jpeg, at)
      return out
    }
    setAudioCoverConverter(async () => PNG_1X1)
    host.fs.queuePick('a.mp3', withPicture(1))
    const a = await host.api.import.fromFile()
    expect(row(a.bookId!).cover_path).toBe(`covers/${a.bookId}.png`)

    setAudioCoverConverter(async () => null)
    host.fs.queuePick('b.mp3', withPicture(2))
    const b = await host.api.import.fromFile()
    expect(row(b.bookId!).cover_path).toBeNull()

    setAudioCoverConverter(async () => {
      const big = new Uint8Array(4 * 1024 * 1024 + 1)
      big.set(PNG_1X1.subarray(0, 8))
      return big
    })
    host.fs.queuePick('c.mp3', withPicture(3))
    const c = await host.api.import.fromFile()
    expect(row(c.bookId!).cover_path).toBeNull()
    expect(host.fs.list('covers')).toEqual([`${a.bookId}.png`])
  })

  it('the same content again is a duplicate and leaves nothing new', async () => {
    const bytes = buildMp3({ title: 'x' })
    host.fs.queuePick('x.mp3', bytes)
    const first = await host.api.import.fromFile()
    host.fs.queuePick('copy of x.mp3', bytes)
    expect(await host.api.import.fromFile()).toMatchObject({ ok: false, errorCode: 'duplicate', bookId: first.bookId })
    expect(count(host, 'books')).toBe(1)
    expect(host.fs.list('books')).toEqual([first.bookId])
  })

  it.each([
    ['a file that does not play here (NOT_PLAYABLE)', 'a.mp3', () => buildMp3({ title: 'x' }), () => (host.audio.durationOfFile = () => null), /cannot play/],
    ['a renamed non-audio file', 'notes.mp3', () => new TextEncoder().encode('plain text, not audio '.repeat(200)), () => undefined, /not a readable MP3/],
    ['an M4B that is really an MP3', 'x.m4b', () => buildMp3({ title: 'x' }), () => undefined, /not a readable M4B/],
    ['an ALAC .m4a (codec not accepted)', 'x.m4a', () => buildM4b({ sampleFormat: 'alac', mediaBytes: 1024 }), () => undefined, /not a readable M4A/],
  ])('refuses %s, leaving nothing', async (_name, fileName, bytes, setup, message) => {
    setup()
    host.fs.queuePick(fileName, bytes())
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format' })
    expect(result.errorMessage).toMatch(message)
    nothingLeft(host)
  })

  it('AIFF is never offered: refused with its own reason', async () => {
    host.fs.queuePick('song.aiff', new Uint8Array([1, 2, 3]))
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format' })
    expect(result.errorMessage).toMatch(/AIFF/)
    nothingLeft(host)
  })

  it('a release build offers no format still pending on the phone, and refuses one that arrives anyway', async () => {
    setAllowPendingAudioFormats(false)
    host.fs.queuePick('a.mp3', buildMp3({ title: 'x' }))
    const result = await host.api.import.fromFile()
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_format' })
    nothingLeft(host)
  })

  it('no space while copying: nothing is added', async () => {
    host.fs.queuePick('a.mp3', buildMp3({ title: 'x' }))
    host.fs.availableBytes = () => 10
    expect(await host.api.import.fromFile()).toMatchObject({ ok: false, errorCode: 'save_failed' })
    nothingLeft(host)
  })

  it('a cancel during the probe removes the copy; Saving cannot be cancelled', async () => {
    host.fs.queuePick('a.mp3', buildMp3({ title: 'x' }))
    host.audio.onProbe = () => {
      void host.api.import.cancel()
    }
    expect(await host.api.import.fromFile()).toMatchObject({ ok: false, errorCode: 'cancelled' })
    nothingLeft(host)

    host.audio.onProbe = null
    host.fs.queuePick('b.mp3', buildMp3({ title: 'y' }))
    let refusedWhileSaving: unknown = null
    host.api.import.onProgress((p) => {
      if (p.step === 'saving') void host.api.import.cancel().then((r) => (refusedWhileSaving = r))
    })
    expect(await host.api.import.fromFile()).toMatchObject({ ok: true })
    await host.settle()
    expect(refusedWhileSaving).toEqual({ ok: false })
  })

  it('a cancel during the details reading removes the copy', async () => {
    host.fs.queuePick('a.m4b', buildM4b({ mediaBytes: 4 * 1024 * 1024 }))
    host.api.import.onProgress((p) => {
      if (p.step === 'reading') void host.api.import.cancel()
    })
    expect(await host.api.import.fromFile()).toMatchObject({ ok: false, errorCode: 'cancelled' })
    nothingLeft(host)
  })
})

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer
    return i
  }
  throw new Error('not found')
}
