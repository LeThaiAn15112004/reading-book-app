import { create } from 'zustand'
import {
  DEFAULT_TEXT_SEARCH_OPTIONS,
  createTextMatcher,
  orderBookSearchHits,
  parseTextSearchQuery,
  renumberBookSearchMatches,
  type TextMatcher,
  type TextSearchOptions,
} from '@core'
import {
  searchApi,
  type BookSearchMatch,
  type BookSearchOrder,
  type BookSearchResult,
} from '../../../../bridge'
import { clampPanelSize, type PanelPosition, type PanelSize } from '../floatingPanel/panelGeometry'
import { getT, type UiText } from '../../../../i18n'

/** Matches per IPC page; the total count is always exact regardless. */
const PAGE_SIZE = 200
/** Searches answered faster than this never flash the "Searching entire book…" indicator. */
const BUSY_AFTER_MS = 150
/** Spec 020-5: while the book is still being indexed, the current query is re-run at most this often. */
const INDEX_REFRESH_MS = 1000

/**
 * - idle: nothing searched (or the query has no searchable word)
 * - searching: request in flight (`busy` flips on after BUSY_AFTER_MS)
 * - indexing: the book's text is still being chunked; re-run automatically when that finishes
 * - ready / unsupported / noText / error: final (noText = the book has no extractable text, e.g. a
 *   scanned PDF)
 * - stopped (spec 020-5): the reader stopped a search answered in windows; the matches found so far stay
 */
export type BookSearchStatus =
  | 'idle'
  | 'searching'
  | 'indexing'
  | 'ready'
  | 'stopped'
  | 'unsupported'
  | 'noText'
  | 'error'

/**
 * What the search store needs from the open book's renderer — one small adapter per format
 * (built in `useReaderSearch`), so the store never talks to a renderer API directly.
 */
export type BookSearchSurface = {
  /** Paint every hit of `matcher` in the book, or clear them (null). */
  paint: (matcher: TextMatcher | null) => void
  /** Show one match (Main's chapter = EPUB spine section / PDF page). Rejects when it can't. */
  goToMatch: (match: BookSearchMatch) => Promise<void>
  /** Result-list labels by `chapterIndex` (section titles / `Page N`). */
  chapterLabels: () => string[]
}

/** Dragged panel position in px, relative to its positioning container (its `offsetParent`). */
export type SearchPanelPosition = PanelPosition

const PANEL_POSITION_STORAGE_KEY = 'reading-book.searchPanelPosition'

/** Remembers where the user last dragged the panel, same as `useSidebarPanelResize`'s width. */
function readStoredPanelPosition(): SearchPanelPosition | null {
  try {
    const raw = localStorage.getItem(PANEL_POSITION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SearchPanelPosition> | null
    if (typeof parsed?.top === 'number' && typeof parsed.left === 'number') {
      return { top: parsed.top, left: parsed.left }
    }
    return null
  } catch {
    return null
  }
}

function writeStoredPanelPosition(position: SearchPanelPosition | null): void {
  try {
    if (position) localStorage.setItem(PANEL_POSITION_STORAGE_KEY, JSON.stringify(position))
    else localStorage.removeItem(PANEL_POSITION_STORAGE_KEY)
  } catch {
    /* ignore quota / private mode */
  }
}

/** User-resized panel size in px. Null = default CSS size (`w-[min(360px,...)]`, content-height). */
export type SearchPanelSize = PanelSize

const PANEL_SIZE_STORAGE_KEY = 'reading-book.searchPanelSize'

function readStoredPanelSize(): SearchPanelSize | null {
  try {
    const raw = localStorage.getItem(PANEL_SIZE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SearchPanelSize> | null
    if (typeof parsed?.width === 'number' && typeof parsed.height === 'number') {
      return clampPanelSize({ width: parsed.width, height: parsed.height })
    }
    return null
  } catch {
    return null
  }
}

function writeStoredPanelSize(size: SearchPanelSize | null): void {
  try {
    if (size) localStorage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(size))
    else localStorage.removeItem(PANEL_SIZE_STORAGE_KEY)
  } catch {
    /* ignore quota / private mode */
  }
}

/** Values `useReaderSearch` syncs in from ReaderScreen — read via `get()`, never rendered. */
type BookSearchContext = {
  bookId: string | undefined
  /** Renderer adapter; null while no searchable surface is mounted (paint / jump are skipped). */
  surface: BookSearchSurface | null
  /** Live text of the search box; `submit()` searches it. */
  inputQuery: string
  /** Results can arrive while the panel is closed (indexing retry) — don't jump/paint then. */
  panelOpen: boolean
}

const emptyContext: BookSearchContext = {
  bookId: undefined,
  surface: null,
  inputQuery: '',
  panelOpen: false,
}

/** Spec 020-5: parts of the book that could not be searched, by unit. */
export type SearchSkippedParts = { count: number; unit: 'page' | 'section' }
export type SearchIndexProgress = { partsDone: number; partsTotal: number | null }

type BookSearchState = BookSearchContext & {
  /** Query of the results shown (the input's live text lives in AppTitleContext). */
  query: string
  options: TextSearchOptions
  order: BookSearchOrder
  status: BookSearchStatus
  /** A search has been running long enough to show the loading indicator. */
  busy: boolean
  totalMatches: number
  /** Words in the book — denominator of "word 1,250 of 98,400". */
  totalWords: number
  /** Loaded page(s) of matches, in `order`. */
  matches: BookSearchMatch[]
  hasMore: boolean
  loadingMore: boolean
  /** Index into `matches` of the current hit; -1 before the first jump. */
  activeIndex: number
  errorMessage: UiText | null
  /**
   * Spec 020-5: the book's index is still being written (the results come from the parts done) — its progress; null
   * when the index is complete.
   */
  indexProgress: SearchIndexProgress | null
  /** Spec 020-5 (R11): the index waits for memory (phone); the parts not written are not searched yet. */
  indexPaused: boolean
  /** Spec 020-5: parts that could not be searched. */
  notSearched: SearchSkippedParts | null
  /** Spec 020-5: a request (or the next window of a scan) is running for the current query; `stop()` ends it. */
  searching: boolean
  /** Section labels by real spine index, snapshotted per result set (TOC walk is not free). */
  chapterLabels: string[]
  /** Where the user dragged the floating panel to — null = default CSS-anchored corner. Not a
   *  per-book value (a layout preference, like sidebar width), so `resetForNewBook` leaves it. */
  panelPosition: SearchPanelPosition | null
  /** True while the header drag handle is being dragged — drives the grabbing cursor. */
  panelDragging: boolean
  /** User-resized panel size — null = default CSS size. Not per-book, like `panelPosition`. */
  panelSize: SearchPanelSize | null
  /** True while the resize handle is being dragged — drives the resize cursor. */
  panelResizing: boolean

  setContext: (patch: Partial<BookSearchContext>) => void
  /** Enter in the search box: a new query searches; the same query again steps to the next hit. */
  submit: () => void
  /** `refresh`: re-run the current query without clearing the results or jumping (index progress). */
  search: (rawQuery: string, opts?: { refresh?: boolean }) => Promise<void>
  /** Spec 020-5: no further window or re-run for the current query; the matches found so far stay. */
  stop: () => void
  setOptions: (patch: Partial<TextSearchOptions>) => void
  setOrder: (order: BookSearchOrder) => void
  loadMore: () => Promise<void>
  goTo: (index: number) => void
  next: () => Promise<void>
  previous: () => void
  /**
   * `bookIndex:status` for a book — resumes a search parked in `indexing`; spec 020-5: while the results come from a
   * partly written index, re-runs the query on each `progress` (at most once a second) and once when it is done.
   */
  handleIndexStatus: (
    bookId: string,
    state: 'indexing' | 'done' | 'error',
    progress?: SearchIndexProgress,
    paused?: 'memoryLow',
  ) => void
  /** Panel open/close: paint or hide the hits in the book, results are kept. */
  setPanelOpen: (open: boolean) => void
  /** Persists to localStorage; `null` drops back to the default corner anchor. */
  setPanelPosition: (position: SearchPanelPosition | null) => void
  setPanelDragging: (dragging: boolean) => void
  /** Persists to localStorage; `null` drops back to the default CSS-driven size. */
  setPanelSize: (size: SearchPanelSize | null) => void
  setPanelResizing: (resizing: boolean) => void
  resetForNewBook: () => void
}

/** Monotonic id of the latest search; responses for older ones are dropped. */
let requestSeq = 0
let busyTimer: ReturnType<typeof setTimeout> | null = null
/** Jumps run one at a time; while one runs only the LATEST request is kept (rapid next/next). */
let jumpInFlight = false
let pendingJump: BookSearchMatch | null = null
/** Spec 020-5: the re-run of the current query while the index is written (throttled). */
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let lastRefreshAt = 0
/** A re-run asked for while a search was still running: done when it ends. */
let refreshWanted = false
/** Matches of a windowed scan, in reading order (the list may show them by relevance). */
let scannedMatches: BookSearchMatch[] = []

function clearRefreshTimer(): void {
  if (refreshTimer !== null) clearTimeout(refreshTimer)
  refreshTimer = null
  refreshWanted = false
}

function clearBusyTimer(): void {
  if (busyTimer === null) return
  clearTimeout(busyTimer)
  busyTimer = null
}

function errorMessageOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : getT()('reader.tools.search.failed')
}

const emptyResults: Pick<
  BookSearchState,
  | 'status'
  | 'busy'
  | 'totalMatches'
  | 'totalWords'
  | 'matches'
  | 'hasMore'
  | 'loadingMore'
  | 'activeIndex'
  | 'errorMessage'
  | 'indexProgress'
  | 'indexPaused'
  | 'notSearched'
  | 'searching'
> = {
  status: 'idle',
  busy: false,
  totalMatches: 0,
  totalWords: 0,
  matches: [],
  hasMore: false,
  loadingMore: false,
  activeIndex: -1,
  errorMessage: null,
  indexProgress: null,
  indexPaused: false,
  notSearched: null,
  searching: false,
}

/**
 * In-book full-text search for the open book (FTS5 in Main, see electron/search). Owns the UI
 * state of the search panel and the side effects around it: the IPC round-trips, the delayed
 * loading indicator, painting hits and jumping through the format's `BookSearchSurface` threaded
 * in via `setContext`. One Reader route is mounted at a time, so one shared store is safe
 * (`resetForNewBook` on every book switch), same as `useHighlightsStore`.
 */
export const useBookSearchStore = create<BookSearchState>()((set, get) => {
  /** Paint every hit of the current query in the book, or clear them. */
  const paintHits = (): void => {
    const { surface, panelOpen, status, query, options } = get()
    if (!surface) return
    const parsed = panelOpen && (status === 'ready' || status === 'stopped') ? parseTextSearchQuery(query, options) : null
    surface.paint(parsed ? createTextMatcher(parsed) : null)
  }

  const drainJumps = async (): Promise<void> => {
    if (jumpInFlight) return
    jumpInFlight = true
    try {
      while (pendingJump) {
        const match = pendingJump
        pendingJump = null
        const surface = get().surface
        if (!surface) break
        try {
          await surface.goToMatch(match)
        } catch {
          // A failed jump leaves the reader where it was; the next click just tries again.
        }
      }
    } finally {
      jumpInFlight = false
    }
  }

  const request = (offset: number, scanFrom?: number): Promise<BookSearchResult> => {
    const { bookId, query, options, order } = get()
    return searchApi
      .searchBook({ bookId: bookId ?? '', query, ...options, order, offset, limit: PAGE_SIZE, ...(scanFrom === undefined ? {} : { scanFrom }) })
      .catch((err: unknown): BookSearchResult => ({ state: 'error', message: errorMessageOf(err) }))
  }

  /** The list of a windowed scan: in reading order, or by relevance (stable). */
  const windowedFields = () => ({
    totalMatches: scannedMatches.length,
    matches: get().order === 'relevance' ? [...orderBookSearchHits(scannedMatches, 'relevance')] : scannedMatches,
    hasMore: false,
  })

  /** Spec 020-5: re-run the current query (index progress), at most once per INDEX_REFRESH_MS, never two at once. */
  const scheduleRefresh = (): void => {
    if (refreshTimer !== null) return
    const wait = Math.max(0, INDEX_REFRESH_MS - (Date.now() - lastRefreshAt))
    refreshTimer = setTimeout(() => {
      refreshTimer = null
      const { status, query } = get()
      if (status !== 'ready' || !query) return
      if (get().searching) {
        refreshWanted = true
        return
      }
      lastRefreshAt = Date.now()
      void get().search(query, { refresh: true })
    }, wait)
  }

  return {
    ...emptyContext,
    ...emptyResults,
    query: '',
    options: { ...DEFAULT_TEXT_SEARCH_OPTIONS },
    order: 'position',
    chapterLabels: [],
    panelPosition: readStoredPanelPosition(),
    panelDragging: false,
    panelSize: readStoredPanelSize(),
    panelResizing: false,

    setContext: (patch) => set(patch),

    submit: () => {
      const { inputQuery, query, status, totalMatches } = get()
      if (inputQuery.trim() === query && (status === 'ready' || status === 'stopped') && totalMatches > 0) {
        void get().next()
        return
      }
      void get().search(inputQuery)
    },

    search: async (rawQuery, opts) => {
      const refresh = opts?.refresh === true
      const seq = ++requestSeq
      clearBusyTimer()
      if (!refresh) clearRefreshTimer()
      const query = rawQuery.trim()
      const { bookId, options } = get()
      if (!bookId || !parseTextSearchQuery(query, options)) {
        set({ ...emptyResults, query })
        paintHits()
        return
      }

      if (refresh) set({ searching: true })
      else {
        scannedMatches = []
        set({ ...emptyResults, query, status: 'searching', searching: true })
        busyTimer = setTimeout(() => {
          busyTimer = null
          if (seq === requestSeq) set({ busy: true })
        }, BUSY_AFTER_MS)
      }

      const result = await request(0)
      if (seq !== requestSeq) return
      clearBusyTimer()

      switch (result.state) {
        case 'indexing':
          // Keep the indicator up: handleIndexStatus re-runs this search when chunking is done.
          set({ status: 'indexing', busy: true, searching: false })
          break
        case 'unsupported':
          set({ status: 'unsupported', busy: false, searching: false })
          break
        case 'noText':
          set({ status: 'noText', busy: false, searching: false })
          break
        case 'error':
          set({ status: 'error', busy: false, searching: false, errorMessage: result.message })
          break
        case 'ok': {
          const keepActive = refresh ? get().activeIndex : -1
          const indexFields = {
            indexProgress: result.index ? { partsDone: result.index.partsDone, partsTotal: result.index.partsTotal } : null,
            indexPaused: result.index?.state === 'paused',
            notSearched: result.notSearched ?? null,
          }
          if (result.scan) {
            // Spec 020-5: a scan answered in windows — every match of the window; numbered here across windows.
            scannedMatches = renumberBookSearchMatches(result.matches.map((m) => ({ ...m })))
            set({
              status: 'ready',
              busy: false,
              totalWords: result.totalWords,
              ...windowedFields(),
              ...indexFields,
              activeIndex: Math.min(keepActive, scannedMatches.length - 1),
              chapterLabels: get().surface?.chapterLabels() ?? [],
            })
          } else {
            set({
              status: 'ready',
              busy: false,
              searching: false,
              totalMatches: result.totalMatches,
              totalWords: result.totalWords,
              matches: result.matches,
              hasMore: result.hasMore,
              ...indexFields,
              activeIndex: Math.min(keepActive, result.matches.length - 1),
              chapterLabels: get().surface?.chapterLabels() ?? [],
            })
          }
          break
        }
      }
      paintHits()
      // Instant jump: land on the first result right away so reading can start without a click.
      if (!refresh && result.state === 'ok' && result.matches.length > 0 && get().panelOpen) get().goTo(0)

      if (result.state === 'ok' && result.scan) {
        let next = result.scan.next
        while (next !== null) {
          const more = await request(0, next)
          if (seq !== requestSeq) return // stopped, or another search started
          if (more.state !== 'ok' || !more.scan) break
          scannedMatches = renumberBookSearchMatches([...scannedMatches, ...more.matches].map((m) => ({ ...m })))
          set(windowedFields())
          next = more.scan.next
          paintHits()
        }
        set({ searching: false })
      }
      if (seq === requestSeq && refreshWanted) {
        refreshWanted = false
        scheduleRefresh()
      }
    },

    stop: () => {
      if (!get().searching) return
      ++requestSeq
      clearBusyTimer()
      clearRefreshTimer()
      set((state) => ({
        searching: false,
        busy: false,
        status: state.status === 'searching' || state.status === 'ready' ? 'stopped' : state.status,
      }))
      paintHits()
    },

    setOptions: (patch) => {
      set((state) => ({ options: { ...state.options, ...patch } }))
      if (get().query) void get().search(get().query)
    },

    setOrder: (order) => {
      if (order === get().order) return
      set({ order })
      if (get().query) void get().search(get().query)
    },

    loadMore: async () => {
      const { status, hasMore, loadingMore, matches } = get()
      if ((status !== 'ready' && status !== 'stopped') || !hasMore || loadingMore) return
      const seq = requestSeq
      set({ loadingMore: true })
      const result = await request(matches.length)
      if (seq !== requestSeq) return
      if (result.state === 'ok') {
        set((state) => ({
          matches: [...state.matches, ...result.matches],
          hasMore: result.hasMore,
          loadingMore: false,
        }))
      } else {
        set({ loadingMore: false })
      }
    },

    goTo: (index) => {
      const match = get().matches[index]
      if (!match) return
      set({ activeIndex: index })
      if (!get().surface) return
      pendingJump = match
      void drainJumps()
    },

    next: async () => {
      const { activeIndex, matches, hasMore } = get()
      if (matches.length === 0) return
      if (activeIndex + 1 < matches.length) {
        get().goTo(activeIndex + 1)
        return
      }
      if (hasMore) {
        await get().loadMore()
        if (get().matches.length > activeIndex + 1) get().goTo(activeIndex + 1)
        return
      }
      get().goTo(0) // past the last occurrence: wrap to the first, like Foxit
    },

    previous: () => {
      const { activeIndex, matches, hasMore } = get()
      if (matches.length === 0) return
      if (activeIndex > 0) get().goTo(activeIndex - 1)
      // Wrap to the last occurrence only when it is loaded — never to "last of this page".
      else if (!hasMore) get().goTo(matches.length - 1)
    },

    handleIndexStatus: (bookId, state, progress, paused) => {
      if (bookId !== get().bookId) return
      const { status, indexProgress } = get()
      if (status === 'indexing') {
        if (state === 'done') {
          void get().search(get().query)
        } else if (state === 'error') {
          set({ status: 'error', busy: false, errorMessage: { key: 'reader.tools.search.prepareFailed' } })
        }
        return
      }
      // Spec 020-5: results from a partly written index follow its progress.
      if (status !== 'ready' || indexProgress === null) return
      if (state === 'indexing') {
        if (progress) set({ indexProgress: progress, indexPaused: paused === 'memoryLow' })
        else if (paused !== undefined || get().indexPaused) set({ indexPaused: paused === 'memoryLow' })
        scheduleRefresh()
      } else if (state === 'done') {
        lastRefreshAt = 0
        scheduleRefresh()
      }
    },

    setPanelOpen: (open) => {
      if (open === get().panelOpen) return
      set({ panelOpen: open })
      paintHits()
    },

    setPanelPosition: (position) => {
      set({ panelPosition: position })
      writeStoredPanelPosition(position)
    },

    setPanelDragging: (dragging) => set({ panelDragging: dragging }),

    setPanelSize: (size) => {
      set({ panelSize: size })
      writeStoredPanelSize(size)
    },

    setPanelResizing: (resizing) => set({ panelResizing: resizing }),

    resetForNewBook: () => {
      ++requestSeq
      clearBusyTimer()
      clearRefreshTimer()
      scannedMatches = []
      pendingJump = null
      set({ ...emptyResults, query: '', chapterLabels: [] })
    },
  }
})
