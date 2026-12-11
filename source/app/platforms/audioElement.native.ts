/**
 * Platform adapter `audioElement`, Mobile WebView (spec 022 research R9): the phone plays audiobooks in a native Media3
 * player owned by the host, so the store's element is a `NativeAudioElement` that forwards to it over the host-services
 * channel. The source is an opaque token, never a URL that loads bytes (spec 026: with a chapter id for one chapter of a
 * multi-chapter audiobook).
 */
import type { AudioElementLike, NativeSessionInfo } from './audioElement-types'
import { NativeAudioElement, nativeAudioSource, setNativeSessionInfo } from './native/bridge/native-audio-element'

export type { AudioElementLike } from './audioElement-types'

export function createAudioElement(): AudioElementLike {
  return new NativeAudioElement()
}

/** `readmate-audio:{bookId}`, or `readmate-audio:{bookId}/{trackId}` for one chapter of a multi-chapter audiobook (spec 026). */
export function audioSource(bookId: string, trackId?: string): string {
  return nativeAudioSource(bookId, trackId)
}

/** What the lock screen / notification shows and how its buttons behave; sent to the native session (`audio.setSessionInfo`). */
export function setAudioSessionInfo(info: NativeSessionInfo): void {
  setNativeSessionInfo(info)
}
