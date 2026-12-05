import { localeTag } from '../i18n/language.js'
import { translate } from '../i18n/translate.js'
import type { UiLanguage } from '../i18n/types.js'

/** Reading status used by shelves + nav filters (SCR-01). */
export type LibraryReadingStatus = 'reading' | 'completed' | 'not-started'

/** SCR-01 shelf ids (same as reading status groups). */
export type ShelfId = LibraryReadingStatus

/** Library row enriched for search / filters / Continue Reading (FR-08). */
export type LibraryBook = {
  id: string
  title: string
  author: string
  fileName: string
  format: string
  isFavorite: boolean
  status: LibraryReadingStatus
  /** Renderer-safe cover URL when import extracted a cover (e.g. EPUB). */
  coverUrl?: string
  /** When set, book is eligible for Continue Reading. */
  lastReadLocation?: string
  lastReadAt?: string
  noteCount: number
  /** File size in bytes for Library MB display. */
  fileSizeBytes?: number
  /** Short blurb (OPF description / enrich). */
  description?: string
  /** Genre / subject names (from books.genres_json). */
  genres?: string[]
  /** Joined genre label for list / search display. */
  genre?: string
  /** Page or spine-section count when known. */
  pageCount?: number
  /** Cloud Sources provenance — set only for books downloaded from a linked provider. */
  sourceProvider?: 'google_drive' | 'dropbox' | 'onedrive'
  externalId?: string
  /**
   * `managed`: an app-owned copy the app may delete. `referenced`: the user's own file, registered
   * by path — never deleted by the app. Absent when the platform doesn't say.
   */
  fileStorage?: BookFileStorage
  /** Multi-chapter audiobook: number of chapter files (absent for every other book). */
  chapterCount?: number
  /** Audiobook length in seconds when known (spec 022: the phone sets it; Desktop does not). */
  durationSeconds?: number
  /** Reading progress 0–100 when known (Continue Reading / table progress). */
  progressPercent?: number
  /** ISO-8601 import time when known. */
  addedAt?: string
}

/** Who owns a book's file on disk (desktop reference-based library). */
export type BookFileStorage = 'managed' | 'referenced'

export type NavFilterId = 'favorites' | 'completed' | 'to-read' | 'reading'

/**
 * Platform book list row (IPC / store DTO). Apps map this into `LibraryBook`.
 * Keep field names aligned with desktop `BookSummaryDto`.
 */
export type BookSummaryInput = {
  id: string
  title: string
  format: string
  author?: string
  fileName?: string
  /** Renderer-safe cover URL (`rb-cover://…`); optional. */
  coverUrl?: string
  fileSizeBytes?: number
  description?: string
  genres?: string[]
  pageCount?: number
  isFavorite?: boolean
  readingStatus?: LibraryReadingStatus
  lastReadLocation?: string
  lastReadAt?: string
  /** Stored reading progress 0–100 (only while a last-read location exists). */
  progressPercent?: number
  /** ISO-8601 import time (Library "Recently added" sort). */
  addedAt?: string
  noteCount?: number
  sourceProvider?: 'google_drive' | 'dropbox' | 'onedrive'
  externalId?: string
  fileStorage?: BookFileStorage
  chapterCount?: number
  durationSeconds?: number
}

export const NAV_FILTERS: Record<
  NavFilterId,
  { title: string; empty: string; showStar: boolean }
> = {
  favorites: {
    title: 'Favorites',
    empty: 'No favorites yet. Star a book from the library to see it here.', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    showStar: true,
  },
  completed: {
    title: 'Completed',
    empty: 'No completed books yet. Mark a book completed to see it here.', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    showStar: false,
  },
  'to-read': {
    title: 'To read', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    empty: 'Nothing queued yet. Books you have not started appear here.', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    showStar: false,
  },
  reading: {
    title: 'Recent Books', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    empty: 'No recent books. Start reading to see them here.', // i18n-ignore: unused by the UI (Library texts come from the catalogue)
    showStar: false,
  },
}

/** Map store/IPC summary → Library UI model. */
export function mapBookSummary(dto: BookSummaryInput): LibraryBook {
  const fileName =
    dto.fileName?.trim() ||
    (dto.title ? `${dto.title}.${dto.format}` : `${dto.id}.${dto.format}`)
  const lastReadLocation = dto.lastReadLocation?.trim() || undefined
  const status: LibraryReadingStatus =
    dto.readingStatus ?? (lastReadLocation ? 'reading' : 'not-started')

  const coverUrl = dto.coverUrl?.trim() || undefined
  const description = dto.description?.trim() || undefined
  const genres = [
    ...new Set(
      (dto.genres ?? [])
        .map((g) => g.trim())
        .filter((g) => g.length > 0),
    ),
  ]
  const genre = genres.length > 0 ? genres.join(', ') : undefined
  const pageCount =
    dto.pageCount != null && dto.pageCount > 0
      ? Math.floor(dto.pageCount)
      : undefined
  const fileSizeBytes =
    dto.fileSizeBytes != null && dto.fileSizeBytes >= 0
      ? dto.fileSizeBytes
      : undefined

  return {
    id: dto.id,
    title: dto.title,
    author: dto.author?.trim() || '—',
    fileName,
    format: dto.format,
    isFavorite: dto.isFavorite ?? false,
    status,
    coverUrl,
    lastReadLocation,
    lastReadAt: dto.lastReadAt,
    noteCount: dto.noteCount ?? 0,
    fileSizeBytes,
    description,
    genres: genres.length > 0 ? genres : undefined,
    genre,
    pageCount,
    sourceProvider: dto.sourceProvider,
    externalId: dto.externalId,
    fileStorage: dto.fileStorage,
    chapterCount: dto.chapterCount,
    durationSeconds:
      dto.durationSeconds != null && Number.isFinite(dto.durationSeconds) && dto.durationSeconds > 0
        ? dto.durationSeconds
        : undefined,
    progressPercent:
      dto.progressPercent != null && Number.isFinite(dto.progressPercent)
        ? Math.min(100, Math.max(0, dto.progressPercent))
        : undefined,
    addedAt: dto.addedAt,
  }
}

/** Most recently updated book that has a last-read location (FR-08 / T1.7). */
export function pickContinueReading(books: LibraryBook[]): LibraryBook | null {
  const withLast = books.filter(
    (book) => book.status === 'reading' && Boolean(book.lastReadLocation),
  )
  if (withLast.length === 0) return null
  return withLast.reduce((best, b) => {
    const a = best.lastReadAt ?? ''
    const c = b.lastReadAt ?? ''
    return c > a ? b : best
  })
}

/** Local search: title / author / filename (+ format, matching mockup). */
export function matchesSearch(book: LibraryBook, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return (
    book.title.toLowerCase().includes(q) ||
    book.author.toLowerCase().includes(q) ||
    book.fileName.toLowerCase().includes(q) ||
    book.format.toLowerCase().includes(q) ||
    (book.genre?.toLowerCase().includes(q) ?? false) ||
    (book.genres?.some((g) => g.toLowerCase().includes(q)) ?? false) ||
    (book.description?.toLowerCase().includes(q) ?? false)
  )
}

export function filterByNav(
  books: LibraryBook[],
  filter: NavFilterId,
): LibraryBook[] {
  switch (filter) {
    case 'favorites':
      return books.filter((b) => b.isFavorite)
    case 'completed':
      return books.filter((b) => b.status === 'completed')
    case 'to-read':
      return books.filter((b) => b.status === 'not-started')
    case 'reading':
      return books.filter((b) => b.status === 'reading')
  }
}

/** Books belonging to a SCR-01 shelf (status === shelf id). */
export function filterByShelf(
  books: LibraryBook[],
  shelfId: ShelfId,
): LibraryBook[] {
  return books.filter((b) => b.status === shelfId)
}

const relativeFormats = new Map<UiLanguage, Intl.RelativeTimeFormat>()

/** "5 minutes ago" / "5 phút trước" in the interface language (spec 012: `Intl.RelativeTimeFormat`). */
export function formatRelativeLastRead(iso?: string, lang: UiLanguage = 'en'): string | undefined {
  if (!iso) return undefined
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return undefined
  const diffMs = Date.now() - then
  if (diffMs < 60_000) return translate(lang, 'library.relative.justNow')
  let rtf = relativeFormats.get(lang)
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(localeTag(lang), { numeric: 'always' })
    relativeFormats.set(lang, rtf)
  }
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 60) return rtf.format(-mins, 'minute')
  const hours = Math.floor(mins / 60)
  if (hours < 48) return rtf.format(-hours, 'hour')
  const days = Math.floor(hours / 24)
  return rtf.format(-days, 'day')
}

/** Human-readable file size for Library cards (G1-N7). */
export function formatFileSizeMb(bytes?: number): string | undefined {
  if (bytes == null || bytes < 0 || !Number.isFinite(bytes)) return undefined
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
  const mb = kb / 1024
  if (mb < 10) return `${mb.toFixed(1)} MB`
  return `${Math.round(mb)} MB`
}
