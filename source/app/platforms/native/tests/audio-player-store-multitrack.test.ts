/**
 * Spec 026 (US1, T009 / T020 automated part): the REAL shared `audioPlayerStore` playing a multi-chapter audiobook through
 * `NativeAudioElement` → bridge → host RPC → `audio` service → the fake native player: chapter 0 opens by its file name,
 * the end of a chapter advances to the next one, and the system's "next" (notification / lock screen) switches chapter.
 * The library / overlay / audio API the store reads are stand-ins (as in `audio-player-store-native.test.ts`); the chapter
 * rows and files are real in the fake host, because the element resolves `trackId` → file name there.
 */
import { Book, audiobookParentSha256, chapterFileName, type AudioChapterRecord } from '@core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { endAudioSession, useAudioPlayerStore } from '../../../screens/AudioBook/logic/audioPlayerStore'
import { resetNativeAudioForTests } from '../bridge/native-audio-element'
import { bookTrackPath } from '../stores/library-store'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

const stub = vi.hoisted(() => ({
  tracks: [] as { id: string; title: string; durationSeconds: number | null }[],
  saves: [] as Record<string, unknown>[],
}))

vi.mock('../../api', () => ({
  api: {
    library: {
      getBook: async (id: string) => ({ id, title: 'Zipped book', author: 'Someone', format: 'mp3' }),
      openBookContent: async () => ({ ok: true, data: new ArrayBuffer(0) }),
      markAsReading: async () => ({ ok: true }),
    },
    overlay: {
      getAudioProgress: async () => null,
      saveAudioProgress: async (input: Record<string, unknown>) => {
        stub.saves.push(structuredClone(input))
        return { ok: true }
      },
    },
    audio: {
      getTracks: async () => ({ ok: true, tracks: stub.tracks }),
      getChapters: async () => ({ ok: true, chapters: [] }),
      getBookmarks: async () => [],
      saveBookmarks: async () => ({ ok: true }),
    },
  },
}))

const store = () => useAudioPlayerStore.getState()

async function until(check: () => boolean, host: FakeHost, tries = 60) {
  for (let i = 0; i < tries && !check(); i++) await host.settle()
  expect(check()).toBe(true)
}

describe('audioPlayerStore on a multi-chapter audiobook (phone)', () => {
  let host: FakeHost
  let bookId: string
  let chapters: AudioChapterRecord[]

  beforeEach(async () => {
    resetNativeAudioForTests()
    stub.saves.length = 0
    host = await createFakeHost()
    host.audio.durationOfFile = () => 120
    bookId = testUuid()
    chapters = [0, 1, 2].map((position) => {
      const id = testUuid()
      return {
        id,
        bookId,
        position,
        title: `Chapter ${position + 1}`,
        fileName: chapterFileName(position, id, 'mp3'),
        sourcePath: `${position + 1}.mp3`,
        fileFormat: 'mp3',
        sizeBytes: 1,
        sha256: String(position + 1).padStart(64, 'a'),
        durationSeconds: 120,
      }
    })
    await host.ctx.library.persistImportedAudiobook(
      new Book({
        id: bookId,
        title: 'Zipped book',
        filePath: bookTrackPath(bookId, chapters[0]!.fileName),
        format: 'mp3' as Book['format'],
        sha256: audiobookParentSha256(chapters.map((c) => c.sha256)),
        addedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
      chapters,
    )
    for (const c of chapters) host.fs.files.set(bookTrackPath(bookId, c.fileName), new Uint8Array([1]))
    stub.tracks = chapters.map((c) => ({ id: c.id, title: c.title, durationSeconds: c.durationSeconds }))
  })
  afterEach(async () => {
    await endAudioSession()
  })

  it('opens chapter 1 by file name, advances at its end, and follows the system "next"', async () => {
    await store().load(bookId)
    await until(() => store().status === 'ready' && !store().switching, host)
    expect(store().trackIndex).toBe(0)
    expect(host.audio.calls).toContain(`open ${bookId} ${chapters[0]!.fileName}`)
    await until(() => host.audio.session?.info.trackNav?.hasNext === true, host)
    expect(host.audio.session?.info.trackNav).toEqual({ hasPrevious: false, hasNext: true })

    store().play()
    await until(() => store().playing, host)
    host.audio.finish()
    await until(() => store().trackIndex === 1 && host.audio.session?.trackFile === chapters[1]!.fileName, host)
    await until(() => host.audio.session?.info.trackNav?.hasPrevious === true, host)

    // Spec 026 (device run): the chapter switch reuses the native session — no `close` between the two opens.
    const calls = host.audio.calls
    const between = calls.slice(calls.indexOf(`open ${bookId} ${chapters[0]!.fileName}`), calls.indexOf(`open ${bookId} ${chapters[1]!.fileName}`))
    expect(between).not.toContain('close')

    expect(host.audio.pressTrack('next')).toBe(true)
    await until(() => store().trackIndex === 2 && host.audio.session?.trackFile === chapters[2]!.fileName, host)
    await until(() => host.audio.session?.info.trackNav !== undefined, host)
    expect(host.audio.session?.info.trackNav).toEqual({ hasPrevious: true, hasNext: false })
    // Progress is saved with the chapter (Desktop's rule; the phone store refuses a multi-chapter save without it).
    // (chapter 3's own save comes on the store's save timer, later.)
    expect(stub.saves.some((s) => s.trackId === chapters[0]!.id && s.positionSeconds === 120)).toBe(true)
    expect(stub.saves.some((s) => s.trackId === chapters[1]!.id)).toBe(true)
    expect(stub.saves.every((s) => typeof s.trackId === 'string')).toBe(true)
  })

  it('leaving the book still closes the native session (deferred, DEFERRED_CLOSE_MS)', async () => {
    await store().load(bookId)
    await until(() => store().status === 'ready' && !store().switching, host)
    expect(host.audio.session).not.toBeNull()
    await endAudioSession()
    await new Promise((resolve) => setTimeout(resolve, 450))
    await until(() => host.audio.session === null, host)
    expect(host.audio.calls.filter((c) => c === 'close')).toHaveLength(1)
  })
})
