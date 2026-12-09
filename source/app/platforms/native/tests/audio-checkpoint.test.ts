/**
 * Spec 022 T049: the native progress checkpoint brought into SQLite (`bridge/audio-checkpoint.ts`, research R3) — on the
 * real phone overlay store (core `audioProgressPatch` + `updateAudioProgress`) behind the fake host's scriptable native
 * player. The boot call sits in `startMobileBridge` (before the API — and so the Library's first list — is handed out).
 */
import { Book } from '@core'
import { describe, expect, it } from 'vitest'
import { bookFilePath } from '../stores/library-store'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'

async function addAudioBook(host: FakeHost, format = 'm4b'): Promise<string> {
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

function entry(bookId: string, positionSeconds: number, updatedAt: string, extra: Partial<{ durationSeconds: number | null; playbackRate: number }> = {}) {
  return { bookId, positionSeconds, durationSeconds: 'durationSeconds' in extra ? (extra.durationSeconds ?? null) : 7200, playbackRate: extra.playbackRate ?? 1.25, updatedAt }
}

function stored(host: FakeHost, bookId: string): Record<string, unknown> | undefined {
  const row = host.sql.db.prepare('SELECT reading_state_json AS j FROM books WHERE id = ?').get(bookId) as { j: string } | undefined
  return row ? (JSON.parse(row.j) as { audioProgress?: Record<string, unknown> }).audioProgress : undefined
}

describe('audio checkpoint reconciliation (spec 022 T049)', () => {
  it('saves an entry newer than the stored progress, with its own stamp, and acknowledges it', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 100, playbackRate: 1 })
    const storedAt = stored(host, id)?.updatedAt as string
    const later = new Date(Date.parse(storedAt) + 60_000).toISOString()
    host.audio.checkpoints.set(id, entry(id, 4312.4, later))

    await host.ctx.audioCheckpoints?.reconcile()

    expect(stored(host, id)).toMatchObject({ positionSeconds: 4312.4, playbackRate: 1.25, durationSeconds: 7200, updatedAt: later })
    expect(host.audio.checkpoints.has(id)).toBe(false)
    expect(host.audio.calls).toContain(`ack ${id}`)
  })

  it('an entry not newer than the stored progress is not saved, but is acknowledged', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    await host.api.overlay.saveAudioProgress({ bookId: id, positionSeconds: 900, playbackRate: 1 })
    const storedAt = stored(host, id)?.updatedAt as string
    host.audio.checkpoints.set(id, entry(id, 10, new Date(Date.parse(storedAt) - 5_000).toISOString()))

    await host.ctx.audioCheckpoints?.reconcile()

    expect(stored(host, id)).toMatchObject({ positionSeconds: 900 })
    expect(host.audio.checkpoints.has(id)).toBe(false)
  })

  it('a book without stored progress takes the entry', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    host.audio.checkpoints.set(id, entry(id, 61, '2026-12-01T10:00:00.000Z', { durationSeconds: null }))
    await host.ctx.audioCheckpoints?.reconcile()
    expect(stored(host, id)).toMatchObject({ positionSeconds: 61, updatedAt: '2026-12-01T10:00:00.000Z' })
    expect(stored(host, id)).not.toHaveProperty('durationSeconds')
  })

  it('acknowledges and drops an entry of a book that no longer exists (nothing written)', async () => {
    const host = await createFakeHost()
    const gone = testUuid()
    host.audio.checkpoints.set(gone, entry(gone, 50, '2026-12-01T10:00:00.000Z'))
    await host.ctx.audioCheckpoints?.reconcile()
    expect(host.audio.checkpoints.has(gone)).toBe(false)
    expect(stored(host, gone)).toBeUndefined()
  })

  it('a newer native write made after the take survives the acknowledgement of the older entry', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    host.audio.checkpoints.set(id, entry(id, 10, '2026-12-01T10:00:00.000Z'))
    const ack = host.audio.ackCheckpoint.bind(host.audio)
    host.audio.ackCheckpoint = async (bookId, updatedAt) => {
      // The native player writes again between the take and the acknowledgement.
      host.audio.checkpoints.set(id, entry(id, 20, '2026-12-01T10:00:05.000Z'))
      await ack(bookId, updatedAt)
    }
    await host.ctx.audioCheckpoints?.reconcile()
    expect(host.audio.checkpoints.get(id)?.positionSeconds).toBe(20)
    host.audio.ackCheckpoint = ack
    await host.ctx.audioCheckpoints?.reconcile()
    expect(stored(host, id)).toMatchObject({ positionSeconds: 20 })
    expect(host.audio.checkpoints.has(id)).toBe(false)
  })

  it('never runs twice at the same time: concurrent calls share one run (plus one follow-up)', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    host.audio.checkpoints.set(id, entry(id, 30, '2026-12-01T10:00:00.000Z'))
    let takes = 0
    let inFlight = 0
    let maxInFlight = 0
    const take = host.audio.takeCheckpoints.bind(host.audio)
    host.audio.takeCheckpoints = async () => {
      takes++
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 10))
      inFlight--
      return take()
    }
    const reconciler = host.ctx.audioCheckpoints!
    await Promise.all([reconciler.reconcile(), reconciler.reconcile(), reconciler.reconcile()])
    expect(maxInFlight).toBe(1)
    expect(takes).toBe(2)
    expect(stored(host, id)).toMatchObject({ positionSeconds: 30 })
  })

  it('runs on a lifecycle foreground event', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    host.audio.checkpoints.set(id, entry(id, 77, '2026-12-01T10:00:00.000Z'))
    host.emit('lifecycle', { state: 'background' })
    await host.settle()
    await host.settle()
    expect(stored(host, id)).toBeUndefined()
    host.emit('lifecycle', { state: 'active' })
    for (let i = 0; i < 10 && stored(host, id) === undefined; i++) await host.settle()
    expect(stored(host, id)).toMatchObject({ positionSeconds: 77 })
  })

  it('runs before the player reads a book’s progress (overlay.getAudioProgress)', async () => {
    const host = await createFakeHost()
    const id = await addAudioBook(host)
    host.audio.checkpoints.set(id, entry(id, 1234.5, '2026-12-01T10:00:00.000Z'))
    const progress = await host.api.overlay.getAudioProgress(id)
    expect(progress).toMatchObject({ positionSeconds: 1234.5, playbackRate: 1.25 })
  })
})
