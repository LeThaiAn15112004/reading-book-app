import { formatPlaybackTime, type AudioBookmark } from '@core'
import { useNoteMenuStore } from '../logic/audioNoteMenuStore'
import { useAudioPlayerStore } from '../logic/audioPlayerStore'
import { useFormat, useT } from '../../../i18n'

/** True while playback is at this note (±1.5 s). A boolean selector: the card re-renders only when it flips, not per tick. */
function useIsHere(at: number, trackId: string | undefined): boolean {
  // A track Note is "here" only while ITS track is the current one (its second is relative to that track).
  return useAudioPlayerStore(
    (s) => (trackId === undefined || s.tracks[s.trackIndex]?.id === trackId) && Math.abs(s.positionSeconds - at) < 1.5,
  )
}

/**
 * One note as a card (same look as the text reader's bookmark cards): time, text or label, chapter (single-file) or
 * "NN · track title" (multi-track), created date, ⋮. `at` is a position in the file, or inside the Note's track.
 */
export function NoteCard({ note: n, at, chapterTitle }: { note: AudioBookmark; at: number; chapterTitle: string | undefined }) {
  const t = useT()
  const format = useFormat()
  const goToNote = useAudioPlayerStore((s) => s.goToNote)
  const openFor = useNoteMenuStore((s) => s.openFor)
  const isHere = useIsHere(at, n.trackId)
  const time = formatPlaybackTime(at)
  const created = n.createdAt ? new Date(n.createdAt) : null
  return (
    <li
      data-note-card
      className={`flex items-start gap-1 rounded-lg border p-3 transition-colors ${
        isHere ? 'border-lib-accent bg-lib-accent-soft' : 'border-lib-border-soft bg-lib-surface hover:border-lib-border hover:bg-lib-surface-hover'
      }`}
    >
      <button
        type="button"
        className="focus-ring min-w-0 flex-1 cursor-pointer rounded-md border-none bg-transparent p-0 text-left"
        aria-label={t('audiobook.player.sidebar.seekToNote', { time })}
        onClick={() => goToNote(n.id)}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center rounded-full bg-lib-accent/15 px-2 py-0.5 text-xs font-bold tabular-nums text-lib-accent">
            {time}
          </span>
          {chapterTitle ? <span className="truncate text-xs font-medium text-lib-muted">{chapterTitle}</span> : null}
          {isHere ? (
            <span className="ml-auto inline-flex shrink-0 items-center rounded-full bg-lib-accent/15 px-1.5 py-0.5 text-xs font-bold tracking-wide text-lib-accent uppercase">
              {t('audiobook.player.sidebar.here')}
            </span>
          ) : null}
        </span>
        <span className={`mt-1.5 line-clamp-4 block text-sm leading-snug break-words ${n.note ? 'text-lib-text' : 'text-lib-muted italic'}`}>
          {n.note ?? t('audiobook.player.sidebar.noText')}
        </span>
        {created && !Number.isNaN(created.getTime()) ? (
          <span className="mt-1 block text-xs text-lib-faint">{format.dateTime(created)}</span>
        ) : null}
      </button>
      <button
        type="button"
        className="focus-ring inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-transparent text-base leading-none text-lib-muted hover:bg-lib-surface-hover hover:text-lib-text-strong"
        aria-label={t('audiobook.player.sidebar.noteActionsFor', { time })}
        aria-haspopup="menu"
        title={t('audiobook.player.sidebar.noteActions')}
        onClick={(e) => openFor(n.id, e.currentTarget)}
      >
        ⋮
      </button>
    </li>
  )
}
