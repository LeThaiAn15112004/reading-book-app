import { interstitialDecision, type BreakContext } from '@core'
import { ads } from '../../platforms/ads'
import { useAudioPlayerStore } from '../../screens/AudioBook/logic/audioPlayerStore'
import { useReaderOpeningStore } from '../reader/readerOpeningStore'
import { lastSessionFlush } from '../reader/useReadingSessionAutosave'
import { localDay, onAdsLocationChange, routeOf, useAdsStore, wasAdBookRemoved } from './adsStore'
import { useBackCloseStore } from './backCloseStore'
import { currentAdsEntitlement } from './premiumStore'

/**
 * Spec 023 US3 (`contracts/ad-placement-ui.md` "Natural break", research R11): finds the one moment an interstitial may
 * show — the reader leaving a book (or the audiobook player) the Back way, for the Library, after enough foreground
 * time in it — and asks the core rule. Phone only: started by `adsStore.start()`.
 *
 * Never on launch or on return from the background: it acts ONLY on a route change away from `/reader/`. It never
 * shows before the reading position is saved: it awaits the Reader's save (at most 3 s; past that the break is skipped).
 * Nothing about the book reaches the host: `showInterstitial()` takes no argument.
 */

/** The longest wait for the Reader's save before giving up on the break (never show early). */
export const SAVE_WAIT_MS = 3_000

type Session = {
  bookId: string
  /** The first page was drawn (or the player became ready): before it, leaving is a failed opening. */
  firstPageReached: boolean
  /** Foreground ms counted since the first page. */
  foregroundMs: number
  /** When counting resumed (foreground + first page), or null while paused. */
  resumedAt: number | null
  removed: boolean
}

let session: Session | null = null
let started = false

function readerBookOf(route: string): string | null {
  const m = /^\/reader\/([^/?#]+)/.exec(route)
  return m ? decodeURIComponent(m[1]!) : null
}

function inForeground(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible'
}

function pause(s: Session) {
  if (s.resumedAt !== null) {
    s.foregroundMs += Math.max(0, Date.now() - s.resumedAt)
    s.resumedAt = null
  }
}

function resume(s: Session) {
  if (s.firstPageReached && s.resumedAt === null && inForeground()) s.resumedAt = Date.now()
}

function markFirstPage(s: Session) {
  if (s.firstPageReached) return
  s.firstPageReached = true
  resume(s)
}

function beginSession(bookId: string) {
  session = { bookId, firstPageReached: false, foregroundMs: 0, resumedAt: null, removed: false }
  const opening = useReaderOpeningStore.getState().current
  if (opening?.bookId === bookId && opening.outcome === 'opened') markFirstPage(session)
  const audio = useAudioPlayerStore.getState()
  if (audio.bookId === bookId && audio.status === 'ready') markFirstPage(session)
}

const nextFrame = () =>
  new Promise<void>((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 16)))

async function savedWithin(ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms)
  })
  try {
    return await Promise.race([lastSessionFlush().then(() => true as const), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function readAloudSpeaking(): boolean {
  const synth = (globalThis as { speechSynthesis?: { speaking?: boolean } }).speechSynthesis
  return synth?.speaking === true
}

async function onLeave(left: Session, to: string) {
  pause(left)
  if (wasAdBookRemoved(left.bookId)) left.removed = true
  const leftBy: BreakContext['leftBy'] = left.removed ? 'removed' : !left.firstPageReached ? 'failed' : 'back'
  const destination: BreakContext['destination'] = to === '/library' || to.startsWith('/library/') ? 'top-level' : 'other'
  // The Reader saves when it unmounts, after this synchronous route change: let React commit first, then await it.
  await nextFrame()
  await nextFrame()
  if (!(await savedWithin(SAVE_WAIT_MS))) return
  // Moved on meanwhile (another book, More…): no longer the moment.
  if (routeOf(window.location.href) !== to) return

  const store = useAdsStore.getState()
  if (!store.status?.available.interstitial) return
  const now = Date.now()
  const decision = interstitialDecision(store.record, store.policy, now, localDay(now), currentAdsEntitlement(), store.consent.canRequestAds, {
    foregroundMsInBook: left.foregroundMs,
    leftBy,
    destination,
    audioPlaying: useAudioPlayerStore.getState().playing,
    readAloudSpeaking: readAloudSpeaking(),
    layerOpen: useBackCloseStore.getState().stack.length > 0,
  })
  if (!decision.show) return
  const result = await ads.showInterstitial()
  if (result.shown) useAdsStore.getState().noteInterstitialShown()
}

/** Called once by `adsStore.start()` on the phone. */
export function startAdBreakTracker(): void {
  if (started || typeof window === 'undefined') return
  started = true

  const initial = readerBookOf(routeOf(window.location.href))
  if (initial) beginSession(initial)

  onAdsLocationChange((from, to) => {
    const fromBook = readerBookOf(from)
    const toBook = readerBookOf(to)
    if (fromBook && session && session.bookId === fromBook && toBook !== fromBook) {
      const left = session
      session = null
      void onLeave(left, to)
    }
    if (toBook && session?.bookId !== toBook) beginSession(toBook)
  })

  // The first page drawn starts the count (spec 017 opening outcome).
  useReaderOpeningStore.subscribe((state) => {
    const o = state.current
    if (session && o && o.bookId === session.bookId && o.outcome === 'opened') markFirstPage(session)
  })
  // The phone audiobook player (spec 022): the count starts once the player is ready.
  useAudioPlayerStore.subscribe((state) => {
    if (session && state.bookId === session.bookId && state.status === 'ready') markFirstPage(session)
  })

  // Foreground time only: paused while the app is hidden / in the background.
  const onVisibility = (visible: boolean) => {
    if (!session) return
    if (visible) resume(session)
    else pause(session)
  }
  document.addEventListener('visibilitychange', () => onVisibility(document.visibilityState === 'visible'))
  window.addEventListener('readmate:foreground', (event) => {
    const active = (event as CustomEvent<{ active?: unknown }>).detail?.active
    if (typeof active === 'boolean') onVisibility(active)
  })
}
