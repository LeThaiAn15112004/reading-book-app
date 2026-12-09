/**
 * Spec 022 (T056, research R5 / FR-021): what the phone's lock screen and media notification show, and how their buttons
 * behave. While the player store holds a book, this pushes to the native session — through the `audioElement` adapter's
 * `setAudioSessionInfo` (a no-op on Desktop, which has its own media-session bridge, spec 018):
 *
 * - metadata: title, author, whether the book has a stored cover (the native side reads `covers/{id}.png` itself);
 * - chapters `[{ startSeconds, title }]` (the native side computes the current chapter with the screen off);
 * - the listener's skip lengths (notification buttons, headset next / previous);
 * - the button labels, translated here (the native side holds no text of its own).
 *
 * Pushed on load, when the chapter list changes, when the skip lengths change and when the app language changes. Titles,
 * authors and chapter names are user data and never translated. Started by the phone player screen and by the session
 * attach at phone boot (T070); `start` is idempotent and returns the same stop function while running.
 */
import { setAudioSessionInfo } from '../../../platforms/audioElement'
import type { NativeSessionInfo } from '../../../platforms/audioElement-types'
import { getT } from '../../../i18n'
import { useUiLanguageStore } from '../../../i18n/uiLanguageStore'
import { useAudioPlayerStore, type AudioPlayerState } from './audioPlayerStore'
import { useListeningPrefsStore } from './listeningPrefsStore'

/** The labels the notification buttons carry (contract host-audio-service: non-empty, ≤ 80 chars). */
export function sessionLabels(skipBackSeconds: number, skipForwardSeconds: number): NonNullable<NativeSessionInfo['labels']> {
  const t = getT()
  const clip = (s: string) => (s.length > 80 ? s.slice(0, 80) : s) || ' '
  return {
    play: clip(t('audiobook.player.phone.play')),
    pause: clip(t('audiobook.player.phone.pause')),
    skipBack: clip(t('audiobook.player.phone.skipBack', { seconds: skipBackSeconds })),
    skipForward: clip(t('audiobook.player.phone.skipForward', { seconds: skipForwardSeconds })),
  }
}

/** The whole session info for the store's current book, or `null` when it holds none. */
export function buildSessionInfo(state: Pick<AudioPlayerState, 'bookId' | 'title' | 'author' | 'coverUrl' | 'chapters' | 'chapterStatus'>): NativeSessionInfo | null {
  if (!state.bookId) return null
  const { skipBackSeconds, skipForwardSeconds } = useListeningPrefsStore.getState()
  return {
    skipBackSeconds,
    skipForwardSeconds,
    metadata: { title: state.title, ...(state.author ? { author: state.author } : {}), hasCover: !!state.coverUrl },
    chapters: state.chapterStatus === 'ok' ? state.chapters.map((c) => ({ startSeconds: c.startSeconds, title: c.title })) : [],
    labels: sessionLabels(skipBackSeconds, skipForwardSeconds),
  }
}

let stopCurrent: (() => void) | null = null

/** Start pushing (idempotent). Returns the stop function. */
export function startPhoneMediaSession(): () => void {
  if (stopCurrent) return stopCurrent
  const push = () => {
    const info = buildSessionInfo(useAudioPlayerStore.getState())
    if (info) setAudioSessionInfo(info)
  }
  push()
  const offs = [
    useAudioPlayerStore.subscribe((s, prev) => {
      if (
        s.bookId !== prev.bookId ||
        s.title !== prev.title ||
        s.author !== prev.author ||
        s.coverUrl !== prev.coverUrl ||
        s.chapters !== prev.chapters ||
        s.chapterStatus !== prev.chapterStatus ||
        // A new session (the element opened after `status` became `loading`) gets everything again.
        (s.status === 'ready' && prev.status !== 'ready')
      ) {
        push()
      }
    }),
    useListeningPrefsStore.subscribe((s, prev) => {
      if (s.skipBackSeconds !== prev.skipBackSeconds || s.skipForwardSeconds !== prev.skipForwardSeconds) push()
    }),
    useUiLanguageStore.subscribe(() => push()),
  ]
  stopCurrent = () => {
    offs.forEach((off) => off())
    stopCurrent = null
  }
  return stopCurrent
}
