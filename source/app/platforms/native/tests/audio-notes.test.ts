/**
 * Spec 026 (US4: T037): audiobook Notes on the phone — `audio.getBookmarks` / `saveBookmarks` through the phone bridge and
 * `MobileOverlayStore`, checked with the SAME Notes fixtures and runner Desktop's real store passes, plus the multi-chapter
 * rules (every Note names a chapter of THIS book, ≤ 500, refused whole otherwise, foreign entries carried over unseen).
 */
import { Book, MAX_AUDIO_BOOKMARKS, audiobookParentSha256, chapterFileName, type AudioChapterRecord } from '@core'
import { describe, expect, it } from 'vitest'
import { runAudioContract, type AudioContractHost } from '../../../../core/tests/contracts/audio-contract-runner'
import { loadAudioContractFixtures } from '../../../../core/tests/contracts/fixtures'
import { bookFilePath, bookTrackPath } from '../stores/library-store'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

async function addBook(host: FakeHost, format: string): Promise<string> {
  const id = testUuid()
  await host.ctx.library.save(
    new Book({
      id,
      title: `Audio ${format}`,
      filePath: bookFilePath(id),
      format: format as Book['format'],
      sha256: id.replaceAll('-', '').padEnd(64, '0'),
      addedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
  )
  return id
}

async function addMultiBook(host: FakeHost): Promise<{ id: string; chapters: AudioChapterRecord[] }> {
  const id = testUuid()
  const chapters = [0, 1].map((position) => {
    const cid = testUuid()
    return {
      id: cid,
      bookId: id,
      position,
      title: `Chapter ${position + 1}`,
      fileName: chapterFileName(position, cid, 'mp3'),
      sourcePath: `${position}.mp3`,
      fileFormat: 'mp3',
      sizeBytes: 1,
      sha256: (cid.replaceAll('-', '') + position).padEnd(64, '0').slice(0, 64),
      durationSeconds: 100,
    }
  })
  await host.ctx.library.persistImportedAudiobook(
    new Book({
      id,
      title: 'Multi',
      filePath: bookTrackPath(id, chapters[0]!.fileName),
      format: 'mp3' as Book['format'],
      sha256: audiobookParentSha256(chapters.map((c) => c.sha256)),
      addedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
    chapters,
  )
  return { id, chapters }
}

describe('phone audio Notes pass the Desktop contract', async () => {
  const host = await createFakeHost()
  let failNext = false
  const query = host.ctx.db.query.bind(host.ctx.db)
  host.ctx.db.query = (async (sql: string, params?: unknown[]) => {
    if (failNext && /SELECT file_format, reading_state_json/.test(sql)) {
      failNext = false
      throw new Error('SQL_FAILED')
    }
    return query(sql, params as never)
  }) as typeof host.ctx.db.query
  const contractHost: AudioContractHost = {
    addBook: (format) => addBook(host, format),
    async setReadingState(bookId, json) {
      host.sql.db.prepare('UPDATE books SET reading_state_json = ? WHERE id = ?').run(json, bookId)
    },
    async readingState(bookId) {
      return (host.sql.db.prepare('SELECT reading_state_json AS j FROM books WHERE id = ?').get(bookId) as { j: string } | undefined)?.j
    },
    saveAudioProgress: (input) => host.api.overlay.saveAudioProgress(input as never),
    getAudioProgress: (bookId) => host.api.overlay.getAudioProgress(bookId),
    getBookmarks: (bookId) => host.api.audio.getBookmarks(bookId),
    saveBookmarks: (input) => host.api.audio.saveBookmarks(input as never),
    failNextNotesRead: () => {
      failNext = true
    },
  }
  const results = await runAudioContract(contractHost, loadAudioContractFixtures())

  it('runs the Notes fixtures', () => {
    expect(results.some((r) => /Notes/i.test(r.name))).toBe(true)
  })
  for (const r of results) {
    it(r.name, () => {
      expect(r.ok, r.detail).toBe(true)
    })
  }
})

describe('Notes of a multi-chapter audiobook', () => {
  const note = (trackId: string | undefined, positionSeconds: number, id = testUuid()) => ({
    id,
    positionSeconds,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...(trackId ? { trackId } : {}),
  })

  it('every Note must name a chapter of THIS book; the list is refused whole otherwise; ≤ 500', async () => {
    const host = await createFakeHost()
    const { id, chapters } = await addMultiBook(host)
    const other = await addMultiBook(host)
    const ok = [note(chapters[0]!.id, 10), note(chapters[1]!.id, 20)]
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: ok } as never)).toEqual({ ok: true })
    expect((await host.api.audio.getBookmarks(id)).map((n) => [n.trackId, n.positionSeconds])).toEqual([
      [chapters[0]!.id, 10],
      [chapters[1]!.id, 20],
    ])
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [...ok, note(other.chapters[0]!.id, 5)] } as never)).toEqual({ ok: false })
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note(undefined, 5)] } as never)).toEqual({ ok: false })
    const tooMany = Array.from({ length: MAX_AUDIO_BOOKMARKS + 1 }, (_, i) => note(chapters[0]!.id, i))
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: tooMany } as never)).toEqual({ ok: false })
    expect(await host.api.audio.getBookmarks(id)).toHaveLength(2)
  })

  it('a single-file book refuses a Note with a trackId', async () => {
    const host = await createFakeHost()
    const id = await addBook(host, 'mp3')
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note(testUuid(), 5)] } as never)).toEqual({ ok: false })
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note(undefined, 5)] } as never)).toEqual({ ok: true })
  })
})
