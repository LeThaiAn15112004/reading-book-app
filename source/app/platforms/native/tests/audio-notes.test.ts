/**
 * Spec 022 T060: audiobook Notes on the phone — `audio.getBookmarks` / `saveBookmarks` through the phone bridge and
 * `MobileOverlayStore` (core `readAudioBookmarks` / `planAudioBookmarksSave` with `owned = null` / `patchAudioBookmarks`),
 * checked with the SAME single-file Notes fixtures and runner Desktop's real store passes. A failed read is an error,
 * never an empty list.
 */
import { Book, MAX_AUDIO_BOOKMARKS } from '@core'
import { describe, expect, it } from 'vitest'
import { runAudioContract, type AudioContractHost } from '../../../../core/tests/contracts/audio-contract-runner'
import { loadAudioContractFixtures } from '../../../../core/tests/contracts/fixtures'
import { bookFilePath } from '../stores/library-store'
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

/** The next SQL read fails like a driver error. */
function failNextRead(host: FakeHost): void {
  const db = host.ctx.db
  const query = db.query.bind(db)
  db.query = (async () => {
    db.query = query
    throw new Error('disk I/O error')
  }) as typeof db.query
}

function contractHost(host: FakeHost): AudioContractHost {
  return {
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
    failNextNotesRead: () => failNextRead(host),
  }
}

describe('phone audiobook Notes pass the Desktop contract', async () => {
  const host = await createFakeHost()
  const fixtures = loadAudioContractFixtures().filter((f) => f.steps.some((step) => step.op.includes('Notes')))
  const results = await runAudioContract(contractHost(host), fixtures)

  it('runs the Notes fixtures', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(1)
    expect(results.length).toBeGreaterThan(3)
  })

  for (const r of results) {
    it(r.name, () => {
      expect(r.detail ?? '').toBe('')
      expect(r.ok).toBe(true)
    })
  }
})

describe('phone audiobook Notes', () => {
  const note = (id: string, positionSeconds: number, extra: Record<string, unknown> = {}) => ({
    id,
    positionSeconds,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...extra,
  })

  it('save → read keeps the order and the text, and leaves the listening progress alone', async () => {
    const host = await createFakeHost()
    const id = await addBook(host, 'mp3')
    await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 42, playbackRate: 1.5 })
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note('a', 10), note('b', 20, { note: 'Quote here' })] as never })).toEqual({ ok: true })
    const list = await host.api.audio.getBookmarks(id)
    expect(list.map((n) => n.id)).toEqual(['a', 'b'])
    expect(list[1]).toMatchObject({ note: 'Quote here', positionSeconds: 20 })
    expect(await host.api.overlay.getAudioProgress(id)).toMatchObject({ positionSeconds: 42, playbackRate: 1.5 })
  })

  it('a Note with a trackId refuses the whole save (no multi-track books on the phone)', async () => {
    const host = await createFakeHost()
    const id = await addBook(host, 'm4b')
    await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note('a', 10)] as never })
    expect(await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note('a', 10), note('b', 20, { trackId: 't1' })] as never })).toEqual({ ok: false })
    expect((await host.api.audio.getBookmarks(id)).map((n) => n.id)).toEqual(['a'])
  })

  it(`at most ${MAX_AUDIO_BOOKMARKS} Notes are kept (Desktop's single-file rule)`, async () => {
    const host = await createFakeHost()
    const id = await addBook(host, 'mp3')
    const many = Array.from({ length: MAX_AUDIO_BOOKMARKS + 1 }, (_, i) => note(`n${i}`, i))
    await host.api.audio.saveBookmarks({ bookId: id, bookmarks: many as never })
    expect(await host.api.audio.getBookmarks(id)).toHaveLength(MAX_AUDIO_BOOKMARKS)
  })

  it('a text book is refused; a failed read rejects instead of answering an empty list', async () => {
    const host = await createFakeHost()
    const text = await addBook(host, 'epub')
    expect(await host.api.audio.saveBookmarks({ bookId: text, bookmarks: [note('a', 1)] as never })).toEqual({ ok: false })
    expect(await host.api.audio.getBookmarks(text)).toEqual([])
    const id = await addBook(host, 'mp3')
    await host.api.audio.saveBookmarks({ bookId: id, bookmarks: [note('a', 1)] as never })
    failNextRead(host)
    await expect(host.api.audio.getBookmarks(id)).rejects.toThrow()
    expect(await host.api.audio.getBookmarks(id)).toHaveLength(1)
  })
})
