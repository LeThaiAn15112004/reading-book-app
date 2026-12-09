/**
 * Platform adapter `audioElement`, Mobile WebView (spec 022 research R9): the phone plays audiobooks in a native Media3
 * player owned by the host, so the store's element is a `NativeAudioElement` that forwards to it over the host-services
 * channel. The source is an opaque token, never a URL that loads bytes; the phone has no multi-track books.
 */
import type { AudioElementLike, AudioHostState, NativeSessionInfo } from './audioElement-types'
import { NativeAudioElement, nativeAudioSource, readNativeAudioState, setNativeSessionInfo } from './native/bridge/native-audio-element'

export type { AudioElementLike } from './audioElement-types'

export function createAudioElement(): AudioElementLike {
  return new NativeAudioElement()
}

/** `readmate-audio:{bookId}`; a `trackId` throws (multi-track audiobooks are Desktop only). */
export function audioSource(bookId: string, trackId?: string): string {
  if (trackId !== undefined) throw new Error('Multi-track audiobooks are not available on the phone')
  return nativeAudioSource(bookId)
}

/** What the lock screen / notification shows and how its buttons behave; sent to the native session (`audio.setSessionInfo`). */
export function setAudioSessionInfo(info: NativeSessionInfo): void {
  setNativeSessionInfo(info)
}

/** The native player's running session and notification permission (`audio.state`); `null` when it cannot be read. */
export function readAudioHostState(): Promise<AudioHostState | null> {
  return readNativeAudioState()
}
