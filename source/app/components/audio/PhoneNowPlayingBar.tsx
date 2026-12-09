/**
 * Spec 022 (T069, FR-017): the phone's "Now playing" bar — cover, title, play / pause. Mounted once by `App.tsx`, on the
 * Mobile host only (lazy, so Desktop never loads it), in the page flow directly above the tab bar: the content area
 * shrinks by its height, so nothing is ever covered; the development-only ad slot stays inside the content area,
 * above it, with this bar's top border between them. There is never an ad in it.
 *
 * Shown only while the player store holds a session (loading or ready) AND the route is the Library (incl.
 * Collections) or More; never on `/reader/*` (text reader or audiobook player). Tapping outside the button opens the
 * player at the current position (the player keeps the session it finds). It keeps no state of its own.
 */
import { useLocation, useNavigate } from 'react-router-dom'
import { PauseIcon, PlayIcon } from './AudioIcons'
import { useT } from '../../i18n'
import { BookCover } from '../../screens/Library/components/book'
import { useAudioPlayerStore } from '../../screens/AudioBook/logic/audioPlayerStore'

/** The routes the bar belongs to (contract phone-audiobook-ui: Library, Collections, More). */
function isNowPlayingRoute(pathname: string): boolean {
  return pathname === '/library' || pathname.startsWith('/library/') || pathname === '/settings' || pathname.startsWith('/settings/')
}

export default function PhoneNowPlayingBar() {
  const t = useT()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const bookId = useAudioPlayerStore((s) => s.bookId)
  const status = useAudioPlayerStore((s) => s.status)
  const title = useAudioPlayerStore((s) => s.title)
  const coverUrl = useAudioPlayerStore((s) => s.coverUrl)
  const playing = useAudioPlayerStore((s) => s.playing)
  const toggle = useAudioPlayerStore((s) => s.toggle)

  if (!bookId || (status !== 'ready' && status !== 'loading') || !isNowPlayingRoute(pathname)) return null

  return (
    <div
      className="phone-now-playing flex min-h-[64px] shrink-0 items-center gap-1 border-t border-lib-border bg-lib-surface-strong pr-1 pl-2"
      role="region"
      aria-label={t('audiobook.player.phone.nowPlaying')}
      data-phone-now-playing
    >
      <button
        type="button"
        className="focus-ring flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-xl px-1 text-left active:bg-lib-hint"
        aria-label={t('audiobook.player.phone.nowPlayingOpen', { title })}
        onClick={() => navigate(`/reader/${bookId}`)}
      >
        <BookCover bookId={bookId} title={title} coverUrl={coverUrl} compact className="size-11 shrink-0 rounded-lg" titleClassName="sr-only" />
        <span className="flex min-w-0 flex-col">
          <span className="text-[11px] font-semibold tracking-[0.06em] text-lib-accent uppercase" aria-hidden>
            {t('audiobook.player.phone.nowPlaying')}
          </span>
          <span className="truncate text-[14px] font-semibold text-lib-text-strong" aria-hidden>
            {title}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="focus-ring flex size-12 shrink-0 items-center justify-center rounded-full text-lib-text-strong active:bg-lib-hint disabled:opacity-45"
        aria-label={playing ? t('audiobook.player.phone.nowPlayingPause', { title }) : t('audiobook.player.phone.nowPlayingPlay', { title })}
        disabled={status !== 'ready'}
        onClick={toggle}
        data-phone-now-playing-toggle
      >
        {playing ? <PauseIcon className="size-7" /> : <PlayIcon className="size-7" />}
      </button>
    </div>
  )
}
