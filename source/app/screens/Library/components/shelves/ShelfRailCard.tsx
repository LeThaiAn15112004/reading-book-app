import type { LibraryBook } from '@core'
import { useT } from '../../../../i18n'
import { BookCover, BookMenuButton, type BookMenuPoint } from '../book'
import { withLongPress } from '../../../../platforms/longPress'
import { SelectionMark } from '../book/LibraryIcons'
import { AudiobookMarker } from '../book/AudiobookMarker'
import type { BookSelection } from '../browse/bookSelection'

const PROVIDER_LABEL: Record<'google_drive' | 'dropbox' | 'onedrive', string> = {
  google_drive: 'Google Drive',
  dropbox: 'Dropbox',
  onedrive: 'OneDrive',
}

function CloudBadgeIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.25 15a4.5 4.5 0 0 0 4.5 4.5H18a3.75 3.75 0 0 0 1.332-7.257 3 3 0 0 0-3.758-3.848 5.25 5.25 0 0 0-10.233 2.33A4.502 4.502 0 0 0 2.25 15Z"
      />
    </svg>
  )
}

/** The fields the card reads — a full `LibraryBook` or a lighter shelf item both fit. */
export type ShelfRailCardBook = Pick<LibraryBook, 'id' | 'title'> &
  Partial<
    Pick<
      LibraryBook,
      | 'author'
      | 'coverUrl'
      | 'isFavorite'
      | 'status'
      | 'progressPercent'
      | 'lastReadLocation'
      | 'format'
      | 'sourceProvider'
      | 'durationSeconds'
    >
  >

export type ShelfRailCardProps = {
  book: ShelfRailCardBook
  onOpen: (bookId: string) => void
  onBookMenu: (bookId: string, point: BookMenuPoint) => void
  /** Width classes; default fixed 132px (collection grid). Library grid passes `w-full`. */
  className?: string
  /** Phone select mode (Library grid only): long press picks, tap toggles while selecting. */
  selection?: BookSelection
}

/** One cover card — Library grid cell and collection grid. */
export function ShelfRailCard({
  book,
  onOpen,
  onBookMenu,
  className = 'w-[132px] shrink-0',
  selection,
}: ShelfRailCardProps) {
  const t = useT()
  const selecting = selection?.active ?? false
  const selected = selection?.isSelected(book.id) ?? false
  const progress =
    book.status === 'reading' && book.progressPercent != null
      ? Math.round(book.progressPercent)
      : undefined
  const lastReadLine =
    progress === undefined && book.status === 'reading' && book.lastReadLocation
      ? t('library.progress.lastAt', { location: book.lastReadLocation.trim() })
      : undefined

  return (
    <div
      role="listitem"
      className={`group relative flex min-w-0 flex-col gap-2 ${className}`}
      {...withLongPress((event) => {
        event.preventDefault()
        if (selection) selection.onPress(book.id)
        else onBookMenu(book.id, { x: event.clientX, y: event.clientY })
      })}
    >
      <button
        type="button"
        className="relative flex cursor-pointer flex-col gap-2 border-none bg-transparent p-0 rounded-md text-left font-[inherit] text-inherit focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lib-accent"
        onClick={() => (selecting ? selection!.onToggle(book.id) : onOpen(book.id))}
        aria-label={
          selecting ? t('library.selection.selectBook', { title: book.title }) : t('library.card.openAria', { title: book.title })
        }
        aria-pressed={selecting ? selected : undefined}
      >
        {selecting ? <SelectionMark selected={selected} className="absolute top-2 left-2 z-[1]" /> : null}
        <BookCover
          bookId={book.id}
          title={book.title}
          coverUrl={book.coverUrl}
          isFavorite={book.isFavorite}
          className={`aspect-[2/3] h-auto w-full rounded-md shadow-[0_10px_28px_rgba(0,0,0,0.35)]${selected ? ' outline-2 outline-offset-2 outline-lib-accent' : ''} transition-[border-color,transform] motion-safe:group-hover:-translate-y-0.5 group-hover:border-lib-accent-ring motion-safe:group-focus-visible:-translate-y-0.5 group-focus-visible:border-lib-accent-ring`}
        />
        <div className="min-w-0 px-0.5">
          <p className="m-0 truncate text-[13px] font-semibold text-lib-text-strong">
            {book.title}
          </p>
          <p className="m-0 truncate text-[12px] text-lib-faint">{book.author}</p>
          {/* Spec 022: phone only (renders nothing on Desktop). */}
          <AudiobookMarker book={book} className="mt-0.5 max-w-full" />
          {lastReadLine && book.lastReadLocation ? (
            <p className="m-0 truncate text-[11px] text-lib-muted" aria-label={lastReadLine}>
              {t('library.progress.lastAtPrefix')}
              <strong className="font-semibold text-lib-text-strong">{book.lastReadLocation}</strong>
            </p>
          ) : null}
          {progress !== undefined ? (
            <div
              className="mt-1.5 flex items-center gap-1.5"
              role="progressbar"
              aria-label={t('library.continue.percentRead', { percent: progress })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-lib-chip">
                <span className="block h-full rounded-full bg-lib-accent" style={{ width: `${progress}%` }} />
              </span>
              <span className="text-[11px] text-lib-faint tabular-nums">{progress}%</span>
            </div>
          ) : null}
        </div>
      </button>
      <div className="mt-auto flex min-h-9 items-center justify-between gap-2 px-0.5">
        <span className="inline-flex items-center gap-1 rounded bg-lib-chip px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-lib-muted uppercase">
          {book.format}
          {book.sourceProvider ? (
            <span title={t('library.card.syncedFrom', { provider: PROVIDER_LABEL[book.sourceProvider] })}>
              <CloudBadgeIcon className="size-2.5" />
            </span>
          ) : null}
        </span>
        <BookMenuButton
          title={book.title}
          className={`book-card-menu shrink-0${selecting ? ' invisible' : ''}`}
          onOpen={(point) => onBookMenu(book.id, point)}
        />
      </div>
    </div>
  )
}
