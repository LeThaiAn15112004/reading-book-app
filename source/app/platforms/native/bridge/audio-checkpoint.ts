/**
 * Spec 022 (T057, research R3): the native player's progress checkpoint, brought into SQLite. While the WebView does not
 * run (screen off, app killed) the native service writes `{documents}/audio-checkpoint.json` (one entry per book); here
 * each entry is saved through the SAME overlay store and core rules as a foreground save (`audioProgressPatch`), but only
 * when it is newer than the stored `audioProgress.updatedAt`, then acknowledged with its own `updatedAt` (a newer native
 * write is kept for the next run). An entry of a book that no longer exists (or is not an audiobook) is acknowledged and
 * dropped.
 *
 * Runs at boot before the Library's first list, on every host `lifecycle` foreground event, and before the player reads a
 * book's progress (`overlay.getAudioProgress`). Never twice at the same time: a call while one runs waits for it and then
 * runs once more (so a checkpoint written in between is not missed).
 */
import type { BridgeContext } from './context'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One entry of the checkpoint file (data-model "Playback checkpoint"). */
export interface AudioCheckpointEntryDto {
  bookId: string
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  updatedAt: string
}

export interface AudioCheckpointReconciler {
  /** Take, save and acknowledge the checkpoints. Resolves when done; never rejects. */
  reconcile(): Promise<void>
}

function validEntry(raw: unknown): AudioCheckpointEntryDto | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  if (typeof e.bookId !== 'string' || typeof e.updatedAt !== 'string' || !e.updatedAt) return null
  if (typeof e.positionSeconds !== 'number' || !Number.isFinite(e.positionSeconds) || e.positionSeconds < 0) return null
  if (typeof e.playbackRate !== 'number' || !Number.isFinite(e.playbackRate) || e.playbackRate <= 0) return null
  const duration = typeof e.durationSeconds === 'number' && Number.isFinite(e.durationSeconds) && e.durationSeconds > 0 ? e.durationSeconds : null
  return { bookId: e.bookId, positionSeconds: e.positionSeconds, durationSeconds: duration, playbackRate: e.playbackRate, updatedAt: e.updatedAt }
}

/** Strictly newer by time; an unreadable stored stamp counts as older. */
function isNewer(candidate: string, stored: string | undefined): boolean {
  const c = Date.parse(candidate)
  if (!Number.isFinite(c)) return false
  if (!stored) return true
  const s = Date.parse(stored)
  return !Number.isFinite(s) || c > s
}

export function createAudioCheckpointReconciler(ctx: Pick<BridgeContext, 'client' | 'overlay' | 'writes'>): AudioCheckpointReconciler {
  let running: Promise<void> | null = null
  let again = false

  async function runOnce(): Promise<void> {
    let entries: unknown[]
    try {
      const taken = await ctx.client.call<{ entries?: unknown[] }>('audio', 'takeCheckpoints', {})
      entries = Array.isArray(taken?.entries) ? taken.entries : []
    } catch {
      return // no native player (Expo Go, iOS): nothing to bring in
    }
    for (const raw of entries) {
      const entry = validEntry(raw)
      const rawId = (raw as { bookId?: unknown } | null)?.bookId
      const rawStamp = (raw as { updatedAt?: unknown } | null)?.updatedAt
      if (!entry) {
        // A malformed entry is still acknowledged when it can be named, so it does not come back forever.
        if (typeof rawId === 'string' && UUID.test(rawId) && typeof rawStamp === 'string' && rawStamp) await ack(rawId, rawStamp)
        continue
      }
      if (!UUID.test(entry.bookId)) continue
      try {
        await ctx.writes.run(async () => {
          // `getAudioProgress` answers undefined both for a missing book and for a book without progress; the save is
          // restricted to audio rows in SQL, so a missing book simply changes nothing.
          const stored = await ctx.overlay.getAudioProgress(entry.bookId)
          if (stored && !isNewer(entry.updatedAt, stored.updatedAt)) return
          await ctx.overlay.saveAudioProgress(
            entry.bookId,
            {
              positionSeconds: entry.positionSeconds,
              playbackRate: entry.playbackRate,
              ...(entry.durationSeconds !== null ? { durationSeconds: entry.durationSeconds } : {}),
            },
            entry.updatedAt,
          )
        })
      } catch (error) {
        // Not acknowledged: the entry stays and is tried again next time.
        console.warn('[bridge] audio checkpoint could not be saved', error)
        continue
      }
      await ack(entry.bookId, entry.updatedAt)
    }
  }

  async function ack(bookId: string, updatedAt: string): Promise<void> {
    try {
      await ctx.client.call('audio', 'ackCheckpoint', { bookId, updatedAt })
    } catch {
      // Kept natively; the next run sees it again (an older entry is skipped then acknowledged).
    }
  }

  function reconcile(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      try {
        do {
          again = false
          await runOnce()
        } while (again)
      } finally {
        running = null
      }
    })()
    return running
  }

  return { reconcile }
}
