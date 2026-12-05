/**
 * Spec 022 T027: the phone `audio` bridge group and the ranged details reader (research R2) — only the requested ranges
 * are read (an MP3's ID3 header; an M4B's `moov` at the END, never the whole file), chapters mapped through core
 * `mapParsedChapters`, `[]` without marks; `getTracks` → `[]`; what the phone does not have still answers
 * `NOT_AVAILABLE_ON_PLATFORM`.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { readAudioDetails } from '../bridge/audio-details'
import { bookFile as bookFilePath } from '../host/file-service'
import { buildM4b, buildMp3, PNG_1X1 } from './audio-fixtures'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

/** An in-memory `readRange` that counts what it serves. */
function countingReader(file: Uint8Array) {
  const reads: { offset: number; length: number }[] = []
  return {
    reads,
    served: () => reads.reduce((n, r) => n + r.length, 0),
    content: {
      readRange: async (_bookId: string, offset: number, length: number) => {
        if (offset + length > file.length) throw new Error('past the end')
        reads.push({ offset, length })
        return { data: file.slice(offset, offset + length), sizeBytes: file.length }
      },
    },
  }
}

describe('readAudioDetails (ranged)', () => {
  it('MP3: tags, picture, CHAP chapters from the ID3 header only', async () => {
    const file = buildMp3({
      title: 'A Book',
      artist: ' Narrator ',
      album: 'Series',
      genre: 'Audiobook',
      picture: PNG_1X1,
      chapters: [
        ['c1', 'Opening', 0, 600_000],
        ['c2', 'Second', 600_000, 1_200_000],
      ],
      frames: 30_000, // ~12.5 MB of frames after the tag
    })
    const reader = countingReader(file)
    const details = await readAudioDetails(reader, 'b')
    expect(details).toMatchObject({ container: 'MPEG', title: 'A Book', artists: ['Narrator'], album: 'Series', genres: ['Audiobook'] })
    expect(details.codec).toMatch(/Layer 3/)
    expect(details.picture?.format).toBe('image/png')
    expect(details.rawChapters.map((c) => c.title)).toEqual(['Opening', 'Second'])
    expect(reader.served()).toBeLessThan(file.length / 10)
  })

  it('M4B: the moov after a large mdat is reached by seeking, the mdat is never read', async () => {
    const file = buildM4b({ title: 'Long', artist: 'Someone', chapters: [['One', 0], ['Two', 1800]], mediaBytes: 16 * 1024 * 1024 })
    const reader = countingReader(file)
    const details = await readAudioDetails(reader, 'b')
    expect(details.container).toMatch(/^M4B/)
    expect(details.codec).toMatch(/AAC/)
    expect(details).toMatchObject({ title: 'Long', artists: ['Someone'] })
    expect(details.rawChapters.map((c) => c.title)).toEqual(['One', 'Two'])
    expect(reader.served()).toBeLessThan(1024 * 1024)
    expect(reader.reads.some((r) => r.offset > file.length - 64 * 1024)).toBe(true)
  })

  it('a file without marks has no chapters', async () => {
    const details = await readAudioDetails(countingReader(buildMp3({ title: 'x' })), 'b')
    expect(details.rawChapters).toEqual([])
  })

  it('a renamed non-audio file has no container / codec (the caller refuses it)', async () => {
    const reader = countingReader(new TextEncoder().encode('just some text, not audio at all '.repeat(100)))
    const details = await readAudioDetails(reader, 'b').catch(() => null)
    expect(details === null || !details.container || !details.codec).toBe(true)
  })

  it('a cancel stops the reading', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(readAudioDetails(countingReader(buildMp3()), 'b', { signal: controller.signal })).rejects.toBeTruthy()
  })
})

describe('phone audio bridge group', () => {
  let host: FakeHost
  beforeEach(async () => {
    host = await createFakeHost()
  })

  it('getChapters maps the file’s chapters to seconds; none → []', async () => {
    const withMarks = testUuid()
    host.fs.files.set(bookFilePath(withMarks), buildMp3({ chapters: [['a', 'Opening', 0, 61_500], ['b', 'Next', 61_500, 125_000]] }))
    expect(await host.api.audio.getChapters(withMarks)).toEqual({
      ok: true,
      chapters: [
        { id: 'a', title: 'Opening', startSeconds: 0, endSeconds: 61.5 },
        { id: 'b', title: 'Next', startSeconds: 61.5, endSeconds: 125 },
      ],
    })
    const m4b = testUuid()
    host.fs.files.set(bookFilePath(m4b), buildM4b({ chapters: [['One', 0], ['Two', 90.5]], mediaBytes: 64 * 1024 }))
    const mapped = await host.api.audio.getChapters(m4b)
    expect(mapped.ok).toBe(true)
    expect(mapped.chapters.map((c) => [c.title, c.startSeconds])).toEqual([
      ['One', 0],
      ['Two', 90.5],
    ])
    const plain = testUuid()
    host.fs.files.set(bookFilePath(plain), buildMp3({ title: 'x' }))
    expect(await host.api.audio.getChapters(plain)).toEqual({ ok: true, chapters: [] })
  })

  it('getChapters of a missing or unreadable file is { ok: false, chapters: [] }, never a guess', async () => {
    expect(await host.api.audio.getChapters(testUuid())).toEqual({ ok: false, chapters: [] })
    expect(await host.api.audio.getChapters('not-a-uuid')).toEqual({ ok: false, chapters: [] })
  })

  it('getTracks is [] (no multi-track books on the phone)', async () => {
    expect(await host.api.audio.getTracks(testUuid())).toEqual({ ok: true, tracks: [] })
  })

  it('what the phone does not have still answers NOT_AVAILABLE_ON_PLATFORM', async () => {
    await expect(host.api.library.removeAudiobook(testUuid())).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
    await expect(host.api.zipImport.cancelImport()).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
    await expect(host.api.transcription.start({} as never)).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
    await expect(host.api.miniPlayer.open()).rejects.toMatchObject({ code: 'NOT_AVAILABLE_ON_PLATFORM' })
  })
})
