/**
 * Platform adapter `audioElement`, Mobile WebView (spec 022, research R9): the audio is played by the native player in
 * the React Native host (background playback, lock-screen and headset controls), driven through `NativeAudioElement`.
 * The source is an opaque token naming the book; no URL that loads bytes, no path.
 */
import type { AudioElementLike } from './audioElement-types'
import { audioHostClient } from './native/bridge/audio-host'
import { NATIVE_AUDIO_SCHEME, NativeAudioElement } from './native/bridge/native-audio-element'

export type { AudioElementLike, AudioSessionEndReason, AudioSessionInfo, NativeSleepOption } from './audioElement-types'

export function createAudioElement(): AudioElementLike {
  return new NativeAudioElement(audioHostClient())
}

/** `readmate-audio:{bookId}`. The phone has no multi-track audiobooks: a `trackId` is a programming error. */
export function audioSource(bookId: string, trackId?: string): string {
  if (trackId !== undefined) throw new Error('Multi-track audiobooks are not available on the phone')
  return `${NATIVE_AUDIO_SCHEME}${bookId}`
}
