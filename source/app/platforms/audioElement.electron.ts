/**
 * Platform adapter `audioElement`, Desktop renderer (spec 022, research R9). Exactly what the player store did before:
 * a real `<audio>` element streaming from the Main-owned `rb-audio://` protocol (HTTP Range) — the file never crosses
 * IPC or enters JS memory.
 */
import type { AudioElementLike } from './audioElement-types'

export type { AudioElementLike, AudioSessionEndReason, AudioSessionInfo, NativeSleepOption } from './audioElement-types'

export function createAudioElement(): AudioElementLike {
  return new Audio()
}

/** `rb-audio://local/{bookId}` (a single-file audiobook) or `…/{bookId}/{trackId}` (one track of a multi-track one). */
export function audioSource(bookId: string, trackId?: string): string {
  const base = `rb-audio://local/${encodeURIComponent(bookId)}`
  return trackId === undefined ? base : `${base}/${encodeURIComponent(trackId)}`
}
