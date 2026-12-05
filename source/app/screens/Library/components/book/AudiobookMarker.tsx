import { formatPlaybackTime, isAudioFormat, type LibraryBook } from '@core'
import { useT } from '../../../../i18n'
import { isMobileHost } from '../../../../platforms/host'

function HeadphonesIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 18v-6a9 9 0 0 1 18 0v6" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3v5ZM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3v5Z"
      />
    </svg>
  )
}

/**
 * Spec 022 (T037): the phone Library's audiobook marker — headphones icon + the text "Audiobook" and, when the import
 * probe gave one, the length (`formatPlaybackTime`). Never colour only. Renders nothing on Desktop (its Library is
 * unchanged) and for every other format.
 */
export function AudiobookMarker({ book, className = '' }: { book: Partial<Pick<LibraryBook, 'format' | 'durationSeconds'>>; className?: string }) {
  const t = useT()
  if (!isMobileHost() || !book.format || !isAudioFormat(book.format)) return null
  const duration = book.durationSeconds != null ? formatPlaybackTime(book.durationSeconds) : null
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-1 text-[11px] font-medium text-lib-muted ${className}`}
      aria-label={duration ? t('library.card.audiobookAria', { duration }) : t('library.card.audiobook')}
    >
      <HeadphonesIcon className="size-3.5 shrink-0" />
      <span className="truncate tabular-nums" aria-hidden>
        {duration ? t('library.card.audiobookWithDuration', { duration }) : t('library.card.audiobook')}
      </span>
    </span>
  )
}
