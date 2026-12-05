/**
 * Spec 022 T026: listening progress on the phone — `overlay.saveAudioProgress` / `getAudioProgress` through the phone
 * bridge and `MobileOverlayStore` (core `audioProgressPatch` + `updateAudioProgress`, restricted to audio rows), checked
 * with the SAME audio progress fixtures and runner Desktop's real stores pass (`spike:contract:fixtures`).
 */
import { Book } from '@core'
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
  }
}

describe('phone audio progress passes the Desktop contract', async () => {
  const host = await createFakeHost()
  // Notes steps (also in the not-audio fixture) run in the Notes test of US3 (`audio-notes.test.ts`).
  const NOTES_OPS = new Set(['saveNotes', 'saveGeneratedNotes', 'getNotes', 'getNotesCount', 'getNotesFirstLastIds', 'failedNotesRead'])
  const fixtures = loadAudioContractFixtures()
    .filter((f) => f.kind.startsWith('audio-progress'))
    .map((f) => ({ ...f, steps: f.steps.filter((step) => !NOTES_OPS.has(step.op)) }))
  const results = await runAudioContract(contractHost(host), fixtures)

  it('runs every progress fixture', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(2)
    expect(results.length).toBeGreaterThan(5)
  })

  for (const r of results) {
    it(r.name, () => {
      expect(r.detail ?? '').toBe('')
      expect(r.ok).toBe(true)
    })
  }
})

describe('phone audio progress', () => {
  it('keeps the rest of the reading state and is refused for a missing book', async () => {
    const host = await createFakeHost()
    const id = await addBook(host, 'm4b')
    host.sql.db.prepare('UPDATE books SET reading_state_json = ? WHERE id = ?').run(JSON.stringify({ translationSourceLang: 'fr' }), id)
    expect(await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 90, durationSeconds: 900, playbackRate: 1.5, scope: 'book' })).toEqual({ ok: true })
    const state = JSON.parse((host.sql.db.prepare('SELECT reading_state_json AS j FROM books WHERE id = ?').get(id) as { j: string }).j)
    expect(state).toMatchObject({ translationSourceLang: 'fr', percent: 10, audioProgress: { positionSeconds: 90, playbackRate: 1.5 } })
    expect(await host.api.overlay.saveAudioProgress({ bookId: testUuid(), positionSeconds: 1, playbackRate: 1 })).toEqual({ ok: false })
    expect(await host.api.overlay.getAudioProgress(testUuid())).toBeNull()
  })
})
