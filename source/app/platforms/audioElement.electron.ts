/**
 * Platform adapter `audioElement`, Desktop renderer (spec 022 research R9): the player store's media element is Chromium's
 * own `<audio>`, streaming from Main's `rb-audio://` protocol (HTTP Range). Exactly what the store did before the seam.
 */
import type { AudioElementLike, AudioHostState, NativeSessionInfo } from './audioElement-types'

export type { AudioElementLike } from './audioElement-types'

export function createAudioElement(): AudioElementLike {
  return new Audio()
}

/** `rb-audio://local/{bookId}` (a single-file audiobook) or `…/{bookId}/{trackId}` (one track of a multi-track one). */
export function audioSource(bookId: string, trackId?: string): string {
  const base = `rb-audio://local/${encodeURIComponent(bookId)}`
  return trackId === undefined ? base : `${base}/${encodeURIComponent(trackId)}`
}

/** What the system media controls show (title, chapters, skip lengths, labels). Desktop has its own media-session bridge (spec 018): no-op. */
export function setAudioSessionInfo(_info: NativeSessionInfo): void {}

/** Desktop plays in its own `<audio>`: there is no host player to ask. */
export function readAudioHostState(): Promise<AudioHostState | null> {
  return Promise.resolve(null)
}
