/**
 * Spec 022 (T070, research R11): the native listening session outlives a WebView reload (renderer death, host reload).
 * At phone boot this asks the native player (`audio.state`) whether it still holds a book; if so the player store loads
 * that book, and its `NativeAudioElement` ATTACHES to the running session (same session id, no restart, no gap — the
 * store's restore seek is ignored while the element adopts it). The lock-screen info push starts too, so the
 * "Now playing" bar and the system controls show the book again. A no-op without a session (and on Desktop, where
 * `readAudioHostState()` answers `null`).
 */
import { readAudioHostState } from '../../../../platforms/audioElement'
import { useAudioPlayerStore } from '../../logic/audioPlayerStore'
import { startPhoneMediaSession } from '../../logic/phoneMediaSession'

/** True when a running native session was adopted (or the store already holds it). */
export async function attachNativeSession(): Promise<boolean> {
  const state = await readAudioHostState()
  if (!state?.bookId) return false
  const store = useAudioPlayerStore.getState()
  if (store.bookId === state.bookId && (store.status === 'ready' || store.status === 'loading')) return true
  startPhoneMediaSession()
  await store.load(state.bookId)
  return useAudioPlayerStore.getState().bookId === state.bookId
}
