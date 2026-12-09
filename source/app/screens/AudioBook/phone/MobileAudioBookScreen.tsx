/**
 * The phone audiobook player (spec 022 US1, `specs/022-mobile-audiobooks/contracts/phone-audiobook-ui.md`).
 *
 * Chosen by `ReaderRoute` only on the Mobile host and only for an audio book, loaded with `React.lazy`, so Electron never
 * loads this file. One column: top bar (Back + title), cover, title / author / current chapter, the shared
 * `AudioTimeline` with a Book / Chapter scope switch (only when the book has chapters), the large transport (skip back /
 * play-pause / skip forward) and a row of buttons that open bottom sheets (speed, chapters, listening options).
 *
 * It drives ONLY `audioPlayerStore` — the same store Desktop uses, playing through the native element of
 * `platforms/audioElement.native.ts` — and NEVER disposes the session on unmount (research R10): leaving the screen keeps
 * the book playing; `endAudioSession()` ends it. Waiting and errors use the one opening screen (spec 017).
 */
import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { MAX_AUDIO_BOOKMARKS, canAddAnotherNote, chapterIndexAt, formatPlaybackTime, type ProgressScope } from '@core'
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from '../../../components/audio/AudioIcons'
import { ReaderOpeningScreen } from '../../../components/reader/ReaderOpeningScreen'
import { useT, uiText } from '../../../i18n'
import { BookCover } from '../../Library/components/book'
import { MobileReaderIcon } from '../../Reader/phone/components/MobileReaderIcons'
import { AudioTimeline } from '../components/AudioTimeline'
import { useNoteMenuStore } from '../logic/audioNoteMenuStore'
import { useAudioPlayerStore } from '../logic/audioPlayerStore'
import { useListeningPrefsStore } from '../logic/listeningPrefsStore'
import { startPhoneMediaSession } from '../logic/phoneMediaSession'
import { readAudioHostState } from '../../../platforms/audioElement'
import { PhoneNoteMenuSheet, PhoneNotesSheet } from './components/PhoneNotesSheet'
import { PhoneSleepSheet } from './components/PhoneSleepSheet'
import { useSleepButtonValue } from './logic/sleepCountdown'
import { PhoneChaptersSheet, PhoneListeningOptionsSheet, PhoneSpeedSheet } from './components/PhoneAudioSheets'
import { usePhoneAudioSheetStore, type PhoneAudioSheet } from './logic/phoneAudioSheetStore'

const ROW_ICON: Record<'speed' | 'sleep' | 'chapters' | 'notes' | 'addNote' | 'options', ReactNode> = {
  speed: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4.5 17a8.5 8.5 0 1 1 15 0" />
      <path d="m12 13 4-5" />
    </svg>
  ),
  sleep: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </svg>
  ),
  chapters: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  ),
  notes: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 3h9l4 4v14H6Z" />
      <path d="M9 11h7M9 15h7" />
    </svg>
  ),
  addNote: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 3h10v18l-5-4-5 4Z" />
      <path d="M12 7v6M9 10h6" />
    </svg>
  ),
  options: (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </svg>
  ),
}

/** One button of the row under the transport: icon + text label (never an icon alone), ≥ 48 dp. */
function RowButton({
  icon,
  label,
  value,
  onClick,
  disabled = false,
}: {
  icon: ReactNode
  label: string
  value?: string
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="phone-audio-row-button focus-ring flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-lib-muted active:bg-lib-hint disabled:opacity-45"
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
      <span className="max-w-full truncate text-[12px] font-medium">{value ?? label}</span>
      {value ? <span className="sr-only">{label}</span> : null}
    </button>
  )
}

/** Book / Chapter — how the timeline is read, never where the audio is. Only offered when the book has chapters. */
function ScopeSwitch() {
  const t = useT()
  const scope = useAudioPlayerStore((s) => s.scope)
  const setScope = useAudioPlayerStore((s) => s.setScope)
  const options: { value: ProgressScope; label: string }[] = [
    { value: 'book', label: t('audiobook.player.phone.bookScope') },
    { value: 'chapter', label: t('audiobook.player.phone.chapterScope') },
  ]
  return (
    <div role="radiogroup" aria-label={t('audiobook.player.phone.scope')} className="inline-flex rounded-full border border-lib-border bg-lib-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={scope === o.value}
          className={`focus-ring min-h-[44px] min-w-[72px] rounded-full px-4 text-[13px] font-semibold ${
            scope === o.value ? 'bg-lib-accent text-lib-on-accent' : 'text-lib-muted'
          }`}
          onClick={() => setScope(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Skip back / play-pause / skip forward: skip lengths are the listener's (`listeningPrefsStore`), on the buttons and in their names. */
function Transport() {
  const t = useT()
  const playing = useAudioPlayerStore((s) => s.playing)
  const toggle = useAudioPlayerStore((s) => s.toggle)
  const skipBy = useAudioPlayerStore((s) => s.skipBy)
  const back = useListeningPrefsStore((s) => s.skipBackSeconds)
  const forward = useListeningPrefsStore((s) => s.skipForwardSeconds)
  const round = 'focus-ring inline-flex items-center justify-center rounded-full text-lib-text-strong active:bg-lib-hint'
  return (
    <div className="flex items-center justify-center gap-6">
      <button type="button" className={`${round} size-16`} aria-label={t('audiobook.player.phone.skipBack', { seconds: back })} onClick={() => skipBy(-back)}>
        <SkipBackIcon seconds={back} className="size-9" />
      </button>
      <button
        type="button"
        className="focus-ring inline-flex size-20 items-center justify-center rounded-full bg-lib-accent text-lib-on-accent shadow-lg active:scale-95 motion-reduce:active:scale-100"
        aria-label={playing ? t('audiobook.player.phone.pause') : t('audiobook.player.phone.play')}
        data-phone-audio-toggle
        onClick={toggle}
      >
        {playing ? <PauseIcon className="size-8" /> : <PlayIcon className="size-8" />}
      </button>
      <button type="button" className={`${round} size-16`} aria-label={t('audiobook.player.phone.skipForward', { seconds: forward })} onClick={() => skipBy(forward)}>
        <SkipForwardIcon seconds={forward} className="size-9" />
      </button>
    </div>
  )
}

/** The open sheet (only one at a time; each registers its own Back layer through `MobileSheet`). */
function OpenSheet({ sheet }: { sheet: PhoneAudioSheet | null }) {
  if (sheet === 'chapters') return <PhoneChaptersSheet />
  if (sheet === 'speed') return <PhoneSpeedSheet />
  if (sheet === 'options') return <PhoneListeningOptionsSheet />
  if (sheet === 'sleep') return <PhoneSleepSheet />
  if (sheet === 'notes') return <PhoneNotesSheet />
  return null
}

/**
 * Spec 022 (T058, research R7): media-session notifications are exempt from the Android 13 permission, but if the app's
 * notifications are off a phone may still hide the lock-screen controls. Then — and only while a session exists — one
 * line says where to turn them on. Playback never waits for it; the app never asks for the permission.
 */
function useNotificationsOff(): boolean {
  const [off, setOff] = useState(false)
  useEffect(() => {
    let alive = true
    const check = () => {
      void readAudioHostState().then((state) => {
        if (alive) setOff(state !== null && state.bookId !== null && !state.notificationsEnabled)
      })
    }
    check()
    // The permission may be changed in Android Settings while the app is in the background.
    window.addEventListener('readmate:foreground', check)
    return () => {
      alive = false
      window.removeEventListener('readmate:foreground', check)
    }
  }, [])
  return off
}

function MobileAudioPlayer({ bookId, onBack }: { bookId: string; onBack: () => void }) {
  const t = useT()
  const title = useAudioPlayerStore((s) => s.title)
  const author = useAudioPlayerStore((s) => s.author)
  const coverUrl = useAudioPlayerStore((s) => s.coverUrl)
  const rate = useAudioPlayerStore((s) => s.playbackRate)
  const hasChapters = useAudioPlayerStore((s) => s.chapterStatus === 'ok' && s.chapters.length > 0)
  const chapterTitle = useAudioPlayerStore((s) => {
    if (s.chapterStatus !== 'ok') return null
    const i = chapterIndexAt(s.chapters, s.positionSeconds)
    return i >= 0 ? (s.chapters[i]?.title ?? null) : null
  })
  const sheet = usePhoneAudioSheetStore((s) => s.open)
  const show = usePhoneAudioSheetStore((s) => s.show)
  const sleepValue = useSleepButtonValue()
  const notificationsOff = useNotificationsOff()
  const noteCount = useAudioPlayerStore((s) => s.notes.length)
  const addNote = useAudioPlayerStore((s) => s.addNote)
  const openNoteMenu = useNoteMenuStore((s) => s.openFor)
  const [noteNotice, setNoteNotice] = useState<string | null>(null)

  // Spec 022 (T064): a Note at the current second (with its chapter, the store's own add path), then its text at once
  // or "Later". The 501st is refused here with the limit message — nothing is created, nothing lost (Desktop's
  // single-file store would silently drop it on save).
  const onAddNote = (button: HTMLElement) => {
    if (!canAddAnotherNote(noteCount)) {
      setNoteNotice(t('audiobook.player.phone.noteLimit', { max: MAX_AUDIO_BOOKMARKS }))
      return
    }
    const id = addNote()
    if (!id) return
    const position = useAudioPlayerStore.getState().notes.find((n) => n.id === id)?.positionSeconds ?? 0
    setNoteNotice(t('audiobook.player.phone.noteAdded', { time: formatPlaybackTime(position) }))
    openNoteMenu(id, button, 'edit')
  }
  useEffect(() => {
    if (!noteNotice) return
    const timer = setTimeout(() => setNoteNotice(null), 6000)
    return () => clearTimeout(timer)
  }, [noteNotice])

  return (
    <div className="phone-audio-player flex h-full min-h-0 flex-1 flex-col bg-lib-bg text-lib-text" data-phone-audio-player>
      <header className="flex min-h-[56px] shrink-0 items-center gap-1 px-1" style={{ paddingTop: 'var(--app-safe-top, 0px)' }}>
        <button
          type="button"
          className="focus-ring flex size-12 items-center justify-center rounded-full text-lib-text-strong active:bg-lib-hint"
          aria-label={t('audiobook.player.phone.back')}
          onClick={onBack}
        >
          <MobileReaderIcon name="back" />
        </button>
        <h1 className="m-0 min-w-0 flex-1 truncate pr-3 text-[15px] font-semibold text-lib-text-strong">{title}</h1>
      </header>

      <main className="flex min-h-0 flex-1 flex-col items-center gap-5 overflow-y-auto overscroll-contain px-6 pt-2 pb-4" aria-label={t('audiobook.player.phone.player')}>
        <BookCover
          bookId={bookId}
          title={title}
          coverUrl={coverUrl}
          className="phone-audio-cover aspect-square w-[60%] max-w-[320px] shrink-0 rounded-2xl shadow-xl"
          titleClassName="line-clamp-6 text-base leading-snug font-semibold text-white [text-shadow:0_2px_4px_rgba(0,0,0,0.5)]"
        />

        <div className="flex w-full flex-col items-center gap-1 text-center">
          {chapterTitle ? <p className="m-0 w-full truncate text-xs font-semibold tracking-[0.06em] text-lib-accent uppercase">{chapterTitle}</p> : null}
          <p className="m-0 line-clamp-2 text-xl leading-tight font-bold text-lib-text-strong">{title}</p>
          {author ? <p className="m-0 w-full truncate text-sm text-lib-muted">{author}</p> : null}
        </div>

        <div className="flex w-full flex-col gap-2">
          {hasChapters ? (
            <div className="flex justify-center">
              <ScopeSwitch />
            </div>
          ) : null}
          <AudioTimeline />
        </div>

        <Transport />

        {noteNotice ? (
          <p className="m-0 w-full text-center text-[13px] text-lib-muted" role="status" data-phone-audio-note-notice>
            {noteNotice}
          </p>
        ) : null}

        <nav className="grid w-full grid-cols-3 gap-1" aria-label={t('audiobook.player.phone.options')}>
          <RowButton
            icon={ROW_ICON.speed}
            label={t('audiobook.player.phone.speed')}
            value={t('audiobook.player.phone.rate', { rate: String(rate) })}
            onClick={() => show('speed')}
          />
          <RowButton icon={ROW_ICON.sleep} label={t('audiobook.player.phone.sleep')} value={sleepValue} onClick={() => show('sleep')} />
          <RowButton icon={ROW_ICON.chapters} label={t('audiobook.player.phone.chapters')} onClick={() => show('chapters')} />
          <RowButton
            icon={ROW_ICON.notes}
            label={t('audiobook.player.phone.notes')}
            value={noteCount > 0 ? `${t('audiobook.player.phone.notes')} · ${noteCount}` : undefined}
            onClick={() => show('notes')}
          />
          <RowButton icon={ROW_ICON.addNote} label={t('audiobook.player.phone.addNote')} onClick={(e) => onAddNote(e.currentTarget)} />
          <RowButton icon={ROW_ICON.options} label={t('audiobook.player.phone.options')} onClick={() => show('options')} />
        </nav>

        {notificationsOff ? (
          <p className="m-0 w-full rounded-xl border border-lib-border bg-lib-surface px-3 py-2 text-[13px] leading-snug text-lib-muted" role="note" data-phone-audio-notifications-hint>
            {t('audiobook.player.phone.notificationsOff')}
          </p>
        ) : null}
      </main>

      <OpenSheet sheet={sheet} />
      <PhoneNoteMenuSheet />
    </div>
  )
}

export default function MobileAudioBookScreen() {
  const t = useT()
  const { bookId = '' } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const status = useAudioPlayerStore((s) => s.status)
  const title = useAudioPlayerStore((s) => s.title)
  const coverUrl = useAudioPlayerStore((s) => s.coverUrl)
  const errorMessage = useAudioPlayerStore((s) => s.errorMessage)
  const load = useAudioPlayerStore((s) => s.load)
  const closeSheet = usePhoneAudioSheetStore((s) => s.close)

  useEffect(() => {
    if (!bookId) return
    // The player store IS the listening session: coming back to the book that is loaded keeps it as it is (position,
    // play state, speed); another book replaces it. Never disposed here (research R10).
    const current = useAudioPlayerStore.getState()
    if (current.bookId !== bookId || current.status === 'idle' || current.status === 'error') void load(bookId)
  }, [bookId, load])

  // Spec 022 (T056): the lock screen / notification follow the book, its chapters, the skip lengths and the app language.
  // Not stopped on unmount: the session (and so its notification) outlives the screen; `start` is idempotent.
  useEffect(() => {
    startPhoneMediaSession()
  }, [])

  // A sheet (or the Note menu) never outlives the screen (the next player opens with none).
  useEffect(
    () => () => {
      closeSheet()
      useNoteMenuStore.getState().close()
    },
    [closeSheet],
  )

  // Progress is saved by the store as it plays (every second, on pause / seek); leaving only changes the route.
  const leave = () => navigate('/library')

  if (status === 'idle' || status === 'loading' || status === 'error') {
    const isError = status === 'error'
    return (
      <div className="relative flex h-full min-h-0 flex-1 text-lib-text" data-phone-audio-player>
        <ReaderOpeningScreen
          visible
          status={isError ? 'error' : 'loading'}
          bookId={bookId}
          title={title}
          coverUrl={coverUrl}
          message={isError && errorMessage ? uiText(t, errorMessage) : null}
          onRetry={() => void load(bookId)}
          onBack={leave}
        />
      </div>
    )
  }
  return <MobileAudioPlayer bookId={bookId} onBack={leave} />
}
