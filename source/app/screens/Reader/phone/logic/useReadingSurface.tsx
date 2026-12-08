/**
 * Builds the phone reader's ONE `ReadingSurface` for the open book (spec 019, FR-020 – FR-023, research R9) and the
 * page element that renders it. This is the only place in `screens/Reader/phone/**` that branches on the book's
 * format (SC-009): marks and their store, place / progress, jumping, opening a mark, the selection, the Contents,
 * the Appearance sections and the renderer element.
 *
 * It runs the SAME core hooks as Desktop's `ReaderScreen` (`useReaderCore`, `useReaderAnnotations`, `useReaderTxt`,
 * `usePdfSelectionMenu`, `useReaderZoomControls`) and the same renderers; nothing is copied. Renderer props the phone
 * does not use (editing, undo / redo, translation, insert point, keyboard shortcuts) are left out (FR-022).
 *
 * Live values the renderers report (Markdown headings, the pending Markdown / TXT selection, the text percentage) are
 * kept in `phoneReaderChromeStore.live`, not in React state.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useParams } from 'react-router-dom'
import { chapterRangeFor } from '@core'
import {
  CfiLocation,
  INSERT_MARK_COLOR,
  PHONE_TXT_EDIT_MAX_CHARS,
  canRedoTxt,
  canUndoTxt,
  applyStyle,
  PageRectLocation,
  autoMarkStep,
  insertShapeFor,
  isLineMarkKind,
  isMarkTool,
  isShapeStyleKind,
  isTextMarkKind,
  mdInsertContextAtEnd,
  pdfInsertPointAtSelectionEnd,
  placeFor,
  shapeColorHex,
  shapeOpacityOf,
  type InteractionTool,
  type ReaderHighlightBase,
  type TextMarkKind,
  type TypewriterTextStyle,
  type ToolAvailability,
  type ZoomEdge,
} from '@core'
import { useAppTitle, useGlobalReadingPrefs, useOpenReading } from '../../../../components/chrome'
import {
  EpubRenderer,
  type EpubPagePointerEvent,
  type EpubRendererApi,
  type EpubTocItem,
} from '../../../../components/reader/renderers/epub'
import { PdfRenderer, type PdfRendererApi, type PdfShapeMark } from '../../../../components/reader/renderers/pdf'
import { PdfTypewriterEditor } from '../../../../components/reader/renderers/pdf/PdfTypewriterEditor'
import type { PdfTypewriterMark } from '../../../../components/reader/renderers/pdf/PdfTypewriterLayer'
import { fitTypewriterBox } from '../../../../components/reader/renderers/pdf/typewriterBox'
import { areTypewriterFontsReady, loadTypewriterFonts } from '../../../../components/reader/renderers/pdf/typewriterFonts'
import { TxtRenderer, type TxtRendererApi, type TxtSelectionInfo } from '../../../../components/reader/renderers/txt'
import type { ReadAloudSurfaceApi } from '../../../../components/reader/renderers/readAloud'
import { MdRenderer, type MdRendererApi } from '../../../../components/reader/renderers/md'
import { leaveBookOpening } from '../../../../hooks/reader/readerOpeningStore'
import { useFormat, useT } from '../../../../i18n'
import { ReaderZoomViewport } from '../../components/chrome/ReaderZoomViewport'
import { useHighlightsStore } from '../../logic/highlights/highlightsStore'
import { usePdfHighlightsStore } from '../../logic/pdfHighlights/pdfHighlightsStore'
import { useMdHighlightsStore } from '../../logic/mdHighlights/mdHighlightsStore'
import { useTxtDocumentStore } from '../../logic/txtDocument/txtDocumentStore'
import { usePdfSelectionMenu } from '../../logic/hooks/usePdfSelectionMenu'
import { useReaderPdfInk } from '../../logic/hooks/useReaderPdfInk'
import { usePdfInkPrefsStore } from '../../logic/pdfInk/pdfInkPrefsStore'
import { usePdfShapePrefsStore } from '../../logic/pdfShapes/pdfShapePrefsStore'
// Importing the router also starts its store subscriptions (the ONE PDF undo history, spec 020-3).
import { pdfCanRedo, pdfCanUndo, pdfRedo, pdfUndo } from '../../logic/pdfInk/pdfUndoRouter'
import { usePdfSelectionMenuStore } from '../../logic/pdfSelection/pdfSelectionMenuStore'
import { usePdfTypewriterPrefsStore } from '../../logic/pdfTypewriter/pdfTypewriterPrefsStore'
import { useTypewriterEditorStore } from '../../logic/pdfTypewriter/typewriterEditorStore'
import { useReaderTxt } from '../../logic/hooks/useReaderTxt'
import { useReaderZoomControls } from '../../logic/hooks/useReaderZoomControls'
import { MD_HEADING_HREF, mdInitialPointFor, mdSourceFor, mdTocFromHeadings, txtInitialOffsetFor } from '../../logic/reader-core/derivations'
import { readingStyleFor } from '../../logic/reader-core/reading-style'
import { useOpeningPositionNote } from '../../logic/reader-core/useOpeningPositionNote'
import { useReaderAnnotations } from '../../logic/reader-core/useReaderAnnotations'
import { useReaderCore } from '../../logic/reader-core/useReaderCore'
import { useTxtOpeningReport } from '../../logic/reader-core/useTxtOpeningReport'
import { currentChapterName, formatPlaceDetail, pdfContentsEntries } from '../../logic/readerPlace'
import { useReaderSearch } from '../../logic/hooks/useReaderSearch'
import { useBookSearchStore } from '../../logic/search/bookSearchStore'
import { useTranslationStore } from '../../logic/translation/translationStore'
import { MobileTypewriterDraft } from '../components/MobileTypewriterDraft'
import { usePhoneReaderChromeStore } from './phoneReaderChromeStore'
import { usePhoneReadAloudStore } from './phoneReadAloudStore'
import { TYPEWRITER_INPUT_MODE } from './typewriterInputMode'
import {
  type ActiveMark,
  type MarkKind,
  type PendingTextMark,
  type ReadingSurface,
  type SurfaceDrawing,
  type SurfaceFormat,
  type SurfaceSelection,
  type SurfaceTools,
  type SurfaceTxtEdit,
  type SurfaceReadAloud,
  type SurfaceSearch,
  type SurfaceWordCountRange,
  type SurfaceTypewriter,
  type SurfaceView,
} from './readingSurface'
import { SELECTION_STABLE_MS, isHostFingerDown, onHostFingerLift, useLiveSelection } from '../components/useLiveSelection'

/** The phone has no Hand tool: the page scrolls and selects natively. */
const TOOL: InteractionTool = 'select'
const NO_TOC: readonly EpubTocItem[] = []
const NO_MARKS: readonly ReaderHighlightBase[] = []
/** Spec 020-1: every tool shipped so far can always run; later sub-features report their own availability here. */
const ALL_TOOLS_READY: SurfaceTools = { availability: {} }
/**
 * Spec 020-6 (research R10): a move the reader made restarts Read Aloud once the page has settled there (the next EPUB
 * location change). A move that lands nowhere new (a turn at the last page) is forgotten after this long, so a later
 * page turn of the read-aloud cursor itself is never taken for the reader's.
 */
const READ_ALOUD_NAV_SETTLE_MS = 2000
/** Scroll view: a scroll that rests this long with the spoken sentence off screen is a move by the reader. */
const READ_ALOUD_SCROLL_REST_MS = 600

/** What the page tells the phone chrome (wired by the screen to the gestures and the chrome store). */
export interface SurfacePageEvents {
  /** A tap on blank page (not a mark, a link or a selection), as the renderer saw it. */
  onBlankTap: () => void
  /** A scrolling book moved. */
  onScrolled: () => void
  /** Page view EPUB: the frames' pointer stream (swipes). */
  onEpubPointer: (event: EpubPagePointerEvent) => void
  /** A store asked to hide (true) or show (false) the bars. */
  onChromeHidden: (hidden: boolean) => void
  /**
   * Spec 020-2 FR-011c: Replace / Insert is the active tool and a new selection is finished — ask for its text (the
   * input bar). The pending mark already holds the selection.
   */
  onTextMarkRequest: (pending: PendingTextMark) => void
}

export interface SurfaceOpening {
  /** The renderer can mount (the book's bytes / text are ready). */
  mountable: boolean
  /** The one opening screen is shown (spec 017). */
  visible: boolean
  status: 'loading' | 'error'
  message: string | null
  title: string
  coverUrl: string | null | undefined
  opening: ReturnType<typeof useReaderCore>['book']['opening']
  retry: () => void
  fromBeginning: () => void
}

export interface UseReadingSurfaceResult {
  bookId: string | undefined
  title: string
  surface: ReadingSurface | null
  page: ReactNode
  opening: SurfaceOpening
  /** Leave the book (position flushed, opening stopped). */
  leave: () => void
  /** The reading style (font, size, spacing) the page uses. */
  readingStyle: ReturnType<typeof readingStyleFor>
  /** The renderer under the selection is markable and nothing is over it: watch for selections. */
  selectionWatch: boolean
  /** Per-book reading prefs + their setter, for the Appearance sheet. */
  prefs: ReturnType<typeof useReaderCore>['book']['prefs']
  setPrefs: (patch: Partial<ReturnType<typeof useReaderCore>['book']['prefs']>) => void
}

function formatOf(bookFormat: string | null | undefined): SurfaceFormat | null {
  return bookFormat === 'epub' || bookFormat === 'pdf' || bookFormat === 'md' || bookFormat === 'txt' ? bookFormat : null
}

/** Ids present after `create` that were not before (the one new mark). */
function newMarkId(before: readonly { id: string }[], after: readonly { id: string }[]): string | null {
  const known = new Set(before.map((h) => h.id))
  return after.find((h) => !known.has(h.id))?.id ?? null
}

/** Height / width of a displayed PDF page (0-based index; 0 when the page is not on screen). */
function pdfPageHeightRatio(pageIndex: number): number {
  const box = document.querySelector<HTMLElement>(`[data-page-number="${pageIndex + 1}"]`)?.getBoundingClientRect()
  return box && box.width > 0 ? box.height / box.width : 0
}

/** A PDF row the Notes list opens as a selection on its page (spec 020-3 shapes, spec 020-4 Typewriter notes). */
const selectsOnPage = (kind: ReaderHighlightBase['styleKind']) => isShapeStyleKind(kind) || kind === 'typewriter'

/** Width / height of a displayed PDF page box (0 when the page is not on screen). */
function pdfPageAspect(page: number): number {
  const box = document.querySelector<HTMLElement>(`[data-page-number="${page}"]`)?.getBoundingClientRect()
  return box && box.width > 0 && box.height > 0 ? box.width / box.height : 0
}

export function useReadingSurface({
  events,
  surfaceRef,
  layersOpen,
}: {
  events: SurfacePageEvents
  /** The element around the page (selection watch, the EPUB frames). */
  surfaceRef: RefObject<HTMLDivElement | null>
  /** A layer is over the page (no selection watch while it is). */
  layersOpen: boolean
}): UseReadingSurfaceResult {
  const t = useT()
  const { bookId } = useParams<{ bookId: string }>()
  const { setDocumentSubtitle } = useAppTitle()
  const { ensureTab, updateBookTitle } = useOpenReading()
  const { prefs: globalPrefs } = useGlobalReadingPrefs()
  const globalPrefsRef = useRef(globalPrefs)
  globalPrefsRef.current = globalPrefs
  const eventsRef = useRef(events)
  eventsRef.current = events

  const epubApiRef = useRef<EpubRendererApi | null>(null)
  const pdfApiRef = useRef<PdfRendererApi | null>(null)
  const txtApiRef = useRef<TxtRendererApi | null>(null)
  const mdApiRef = useRef<MdRendererApi | null>(null)
  const activeToolRef = useRef<InteractionTool>(TOOL)

  const live = usePhoneReaderChromeStore((s) => s.live)
  const setLive = usePhoneReaderChromeStore((s) => s.setLive)
  const showToast = usePhoneReaderChromeStore((s) => s.showToast)
  const closeLayer = usePhoneReaderChromeStore((s) => s.closeLayer)
  const setToast = useCallback((message: string | null) => showToast(message), [showToast])
  const setChromeHidden = useCallback((hidden: boolean) => eventsRef.current.onChromeHidden(hidden), [])
  // A jump from a panel (Contents, a bookmark) closes the panels above the page.
  const closeFloating = useCallback(() => {
    closeLayer('toc')
    closeLayer('marks')
  }, [closeLayer])

  const { book, session, nav, isPdfSurface, isTxtSurface, isMdSurface } = useReaderCore({
    bookId,
    ensureTab,
    updateBookTitle,
    setDocumentSubtitle,
    globalPrefsRef,
    epubApiRef,
    pdfApiRef,
    txtApiRef,
    mdApiRef,
    closeFloating,
  })
  const format = formatOf(book.bookFormat)

  const txt = useReaderTxt({ bookId, active: isTxtSurface, txtApiRef, setToast, setChromeHidden })
  const zoom = useReaderZoomControls({ bookId, activeToolRef })

  const mdSource = useMemo(() => mdSourceFor(isMdSurface, book.bookBytes), [isMdSurface, book.bookBytes])
  const mdToc = useMemo<EpubTocItem[]>(() => mdTocFromHeadings(live.mdHeadings), [live.mdHeadings])

  const txtReady = isTxtSurface && txt.loadStatus === 'ready'
  const txtLoadFailed = isTxtSurface && txt.loadStatus === 'error'
  const isTxtLoading = isTxtSurface && !txtLoadFailed && (!txtReady || book.sessionLoadStatus === 'loading')
  const txtInitialOffset = useMemo(
    () => txtInitialOffsetFor(book.resumeLocation, txt.getTextLength()),
    // Read once when the renderer mounts, like Desktop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.resumeLocation, txtReady],
  )
  useTxtOpeningReport({
    isTxtSurface,
    txtReady,
    sessionReady: book.sessionLoadStatus === 'ready',
    txtLoadFailed,
    txtErrorCode: txt.errorCode,
    resumeLocation: book.resumeLocation,
    textLength: txt.getTextLength,
  })
  const mdInitialPoint = useMemo(
    () => mdInitialPointFor(book.resumeLocation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.resumeLocation, isMdSurface],
  )

  // ── Place ────────────────────────────────────────────────────────────────────────────────────────────────────
  const pdfPageCurrent = nav.pdfNav?.pageCurrent ?? 0
  const pdfPageTotal = nav.pdfNav?.pageTotal ?? 0
  const epubSpineHrefs = useMemo(
    () => (book.isEpubSurface ? (epubApiRef.current?.getSpineHrefs() ?? []) : []),
    // Spine hrefs are fixed for the book's lifetime; read once its contents are known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.isEpubSurface, nav.epubToc],
  )
  const chapterName = currentChapterName({
    format,
    epubToc: nav.epubToc,
    epubSpineHrefs,
    epubSpineIndex: nav.epubNav ? nav.epubNav.spineIndex : null,
    pdfToc: nav.pdfToc,
    pdfPage: pdfPageCurrent,
    mdHeadings: live.mdHeadings,
    mdActiveHeading: live.mdActiveHeading,
  })
  const view: SurfaceView = format === 'epub' || format === 'pdf' ? (book.prefs.viewMode === 'scroll' ? 'scroll' : 'page') : 'scroll'
  const progress =
    format === 'epub'
      ? (nav.epubNav?.progress ?? 0)
      : format === 'pdf'
        ? pdfPageTotal > 0
          ? pdfPageCurrent / pdfPageTotal
          : 0
        : live.textPercent / 100
  const place = placeFor(format ?? 'txt', view, {
    name: format === 'txt' ? book.bookTitle || null : chapterName,
    progress,
    sectionPage: nav.epubNav?.sectionPage,
    sectionPageTotal: nav.epubNav && nav.epubNav.pageCountReady !== false ? nav.epubNav.sectionPageTotal : 0,
    page: pdfPageCurrent,
    pageTotal: pdfPageTotal,
  })
  const placeDetail = formatPlaceDetail(place.detail, t)
  // New bookmarks: the book's own chapter name, else the place (FR-019).
  const chapterLabel = place.name ?? placeDetail

  // ── Read Aloud (spec 020-6: EPUB, PDF, TXT, Markdown) ───────────────────────────────────────────────────────────────────────
  // The session lives in `phoneReadAloudStore`; the surface hands it the open book and reports the Tools row.
  const readAloudStatus = usePhoneReadAloudStore((s) => s.status)
  const readAloudRate = usePhoneReadAloudStore((s) => s.rate)
  const readAloudEngineState = usePhoneReadAloudStore((s) => s.engineState)
  /**
   * The chapter line of a read-aloud section (research R16 – R19): EPUB the book's chapter name for a REAL spine index
   * (`getSpineHrefs` puts a synthetic cover at 0); PDF the contents entry of the page, else "Page n"; Markdown the
   * heading before the piece; TXT none.
   */
  const chapterTitleForRef = useRef<(section: number) => string | null>(() => null)
  chapterTitleForRef.current = (section) => {
    if (format === 'pdf') {
      const name = currentChapterName({
        format: 'pdf',
        epubToc: [],
        epubSpineHrefs: [],
        epubSpineIndex: null,
        pdfToc: nav.pdfToc,
        pdfPage: section + 1,
        mdHeadings: [],
        mdActiveHeading: null,
      })
      return name ?? t('reader.logic.page', { page: section + 1 })
    }
    if (format === 'md') return mdApiRef.current?.readAloudSectionHeading(section) ?? null
    if (format !== 'epub') return null
    const coverShift = epubSpineHrefs[0] === '' ? 1 : 0
    return currentChapterName({
      format: 'epub',
      epubToc: nav.epubToc,
      epubSpineHrefs,
      epubSpineIndex: section + coverShift,
      pdfToc: [],
      pdfPage: 0,
      mdHeadings: [],
      mdActiveHeading: null,
    })
  }
  /** The mounted renderer's read-aloud api (contract `renderers/readAloud.ts`). */
  const readAloudApiRef = useRef<() => ReadAloudSurfaceApi | null>(() => null)
  readAloudApiRef.current = () =>
    format === 'epub'
      ? epubApiRef.current
      : format === 'pdf'
        ? pdfApiRef.current
        : format === 'txt'
          ? txtApiRef.current
          : format === 'md'
            ? mdApiRef.current
            : null
  const isReadAloudFormat = format === 'epub' || format === 'pdf' || format === 'txt' || format === 'md'
  const isReadAloud = isReadAloudFormat && Boolean(bookId)
  useEffect(() => {
    const readAloud = usePhoneReadAloudStore.getState()
    if (!isReadAloud || !bookId) {
      readAloud.setContext(null)
      return
    }
    readAloud.setContext({
      bookId,
      title: book.bookTitle,
      author: book.author,
      hasCover: Boolean(book.coverUrl),
      readAloudApi: () => readAloudApiRef.current(),
      chapterTitleFor: (spineIndex) => chapterTitleForRef.current(spineIndex),
      toast: (text) => setToast(text),
    })
  }, [isReadAloud, bookId, book.bookTitle, book.author, book.coverUrl, setToast])
  // Leaving the reader (or the screen unmounting) ends reading aloud.
  useEffect(() => () => usePhoneReadAloudStore.getState().setContext(null), [])
  // The Tools panel asks once per opening whether the phone can speak (it also warms the engine up, SC-008).
  const toolsPanelOpen = usePhoneReaderChromeStore((s) => s.layers.includes('tools'))
  useEffect(() => {
    if (toolsPanelOpen && isReadAloud) void usePhoneReadAloudStore.getState().checkEngine()
  }, [toolsPanelOpen, isReadAloud])
  const speechAvailability = useMemo<ToolAvailability | undefined>(() => {
    if (readAloudEngineState === 'missing') return { status: 'unavailable', reasonKey: 'reader.phone.readAloud.unavailable' }
    if (readAloudEngineState !== 'noEngine') return undefined
    return {
      status: 'unavailable',
      reasonKey: 'reader.phone.readAloud.noEngine',
      fix: {
        labelKey: 'reader.phone.readAloud.noVoice.settings',
        run: async () => {
          const readAloud = usePhoneReadAloudStore.getState()
          await readAloud.openVoiceSettings()
          return (await readAloud.checkEngine()) === 'ready'
        },
      },
    }
  }, [readAloudEngineState])
  /**
   * Spec 020-9 (FR-021b): Edit runs once the text is loaded and short enough for the phone; else the reason, no fix.
   */
  const fmt = useFormat()
  const editAvailability = useMemo<ToolAvailability | undefined>(() => {
    if (format !== 'txt') return undefined
    if (txt.loadStatus !== 'ready') return { status: 'unavailable', reasonKey: 'reader.phone.edit.notReady' }
    if (!txt.editable) {
      return { status: 'unavailable', reasonKey: 'reader.phone.edit.tooLong', reasonParams: { limit: fmt.number(PHONE_TXT_EDIT_MAX_CHARS) } }
    }
    return undefined
  }, [format, txt.loadStatus, txt.editable, fmt])
  const tools = useMemo<SurfaceTools>(() => {
    if (!speechAvailability && !editAvailability) return ALL_TOOLS_READY
    const availability: SurfaceTools['availability'] = {}
    if (isReadAloudFormat && speechAvailability) availability.speech = speechAvailability
    if (editAvailability) availability.edit = editAvailability
    return { availability }
  }, [isReadAloudFormat, speechAvailability, editAvailability])
  /**
   * The reader's own moves (spec 020-6 scenario 3, research R10): a turn (swipe, edge tap, Previous / Next), the slider,
   * contents, a bookmark or a mark. Each one marks a move; the next location change — the page settled at the new place
   * — restarts Read Aloud from its first visible sentence (reading earlier would find the old place). The page turns of
   * `setReadAloudCursor` go through the renderer, never through these, so they never count.
   */
  const readAloudNavAtRef = useRef<number | null>(null)
  const readAloudScrollTimerRef = useRef<number | null>(null)
  const noteReaderMove = useCallback(() => {
    if (usePhoneReadAloudStore.getState().status === 'idle') return
    readAloudNavAtRef.current = performance.now()
  }, [])
  /** Every format: the place settled (EPUB location, PDF page, TXT / Markdown scroll). */
  const onReadAloudLocationSettled = useCallback(() => {
    const movedAt = readAloudNavAtRef.current
    readAloudNavAtRef.current = null
    if (movedAt !== null && performance.now() - movedAt <= READ_ALOUD_NAV_SETTLE_MS) {
      usePhoneReadAloudStore.getState().userNavigated()
      return
    }
    // Scroll view: the page moved by itself or under the finger; once it rests, a spoken sentence off screen means the
    // reader scrolled away from it (the cursor's own follow leaves it on screen).
    if (view !== 'scroll' || usePhoneReadAloudStore.getState().status === 'idle') return
    if (readAloudScrollTimerRef.current !== null) window.clearTimeout(readAloudScrollTimerRef.current)
    readAloudScrollTimerRef.current = window.setTimeout(() => {
      readAloudScrollTimerRef.current = null
      if (readAloudApiRef.current()?.isReadAloudCursorVisible() === false) usePhoneReadAloudStore.getState().userNavigated()
    }, READ_ALOUD_SCROLL_REST_MS)
  }, [view])
  useEffect(
    () => () => {
      if (readAloudScrollTimerRef.current !== null) window.clearTimeout(readAloudScrollTimerRef.current)
    },
    [],
  )
  /** Wraps a navigation of the surface so it counts as the reader's move. */
  const asReaderMove = useCallback(
    <A extends unknown[], R>(go: (...args: A) => R) =>
      (...args: A): R => {
        noteReaderMove()
        return go(...args)
      },
    [noteReaderMove],
  )

  // ── Search (spec 020-5) ──────────────────────────────────────────────────────────────────────────────────────
  // The computer's search store through the format's surface; hits stay painted from the sheet's opening until Clear.
  const searchLayerOpen = usePhoneReaderChromeStore((s) => s.layers.includes('search'))
  const [searchActive, setSearchActive] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchRequestId, setSearchRequestId] = useState(0)
  useEffect(() => {
    setSearchActive(false)
    setSearchQuery('')
  }, [bookId])
  useEffect(() => {
    if (searchLayerOpen) setSearchActive(true)
  }, [searchLayerOpen])
  useReaderSearch({
    bookId,
    isEpubSurface: book.isEpubSurface,
    epubApiRef,
    isPdfSurface,
    pdfApiRef,
    isTxtSurface,
    txtApiRef,
    isMdSurface,
    mdApiRef,
    searchOpen: searchActive,
    readerSearchQuery: searchQuery,
    readerSearchRequestId: searchRequestId,
  })
  const search = useMemo<SurfaceSearch>(
    () => ({
      active: searchActive,
      submit: (query) => {
        setSearchActive(true)
        setSearchQuery(query)
        setSearchRequestId((n) => n + 1)
      },
      clear: () => {
        setSearchActive(false)
        setSearchQuery('')
        void useBookSearchStore.getState().search('')
      },
    }),
    [searchActive],
  )

  // ── Word count: "this chapter" (spec 020-5, R12) ──────────────────────────────────────────────────────────────
  const pdfOutlineStarts = useMemo(() => pdfContentsEntries(nav.pdfToc).map((entry) => entry.order), [nav.pdfToc])
  const wordCountRange = useMemo<SurfaceWordCountRange | null>(
    () =>
      chapterRangeFor({
        format,
        epubSpineIndex: nav.epubNav ? nav.epubNav.spineIndex : null,
        pdfPage: pdfPageCurrent > 0 ? pdfPageCurrent - 1 : null,
        pdfPageCount: pdfPageTotal,
        pdfOutlineStarts,
        mdActiveHeading: live.mdActiveHeading,
        label: chapterName ?? (format === 'pdf' && pdfPageCurrent > 0 ? t('reader.logic.page', { page: pdfPageCurrent }) : ''),
      }),
    [format, nav.epubNav, pdfPageCurrent, pdfPageTotal, pdfOutlineStarts, live.mdActiveHeading, chapterName, t],
  )

  const readAloud = useMemo<SurfaceReadAloud | undefined>(() => {
    if (!isReadAloud) return undefined
    const store = usePhoneReadAloudStore.getState
    return {
      status: readAloudStatus,
      rate: readAloudRate,
      start: () => void store().start(),
      stop: () => store().stop(),
      togglePlayPause: () => store().togglePlayPause(),
      cycleRate: () => store().cycleRate(),
    }
  }, [isReadAloud, readAloudStatus, readAloudRate])

  // ── Marks ────────────────────────────────────────────────────────────────────────────────────────────────────
  const { bookmarks, highlights, pdfHighlights, mdHighlights } = useReaderAnnotations({
    bookId,
    isEpubSurface: book.isEpubSurface,
    isPdfSurface,
    isMdSurface,
    epubApiRef,
    pdfApiRef,
    mdApiRef,
    epubNav: nav.epubNav ?? null,
    pdfPage: pdfPageCurrent,
    chapterIndex: nav.chapterIndex,
    chapterLabel,
    goChapter: nav.goChapter,
    zoom: zoom.viewZoom,
    setToast,
    setChromeHidden,
    activeAnnotationTool: null,
  })
  const pdfSelectionMenu = usePdfSelectionMenu({
    bookId,
    isPdfSurface,
    getScrollRoot: () => zoom.zoomViewportRef.current?.getElement() ?? null,
    zoom: zoom.viewZoom,
  })
  // ── PDF drawing (spec 020-3): the computer's Ink store, pen settings and undo history ──────────────────────────
  const pdfInk = useReaderPdfInk({ bookId, isPdfSurface, setToast })
  const inkStyle = usePdfInkPrefsStore((s) => s.tool)
  const inkStyles = usePdfInkPrefsStore((s) => s.styles)
  const inkPen = useMemo(() => ({ penStyle: inkStyle, ...inkStyles[inkStyle] }), [inkStyle, inkStyles])
  const eraserMode = usePhoneReaderChromeStore((s) => s.eraserMode)
  const activeToolForPdf = usePhoneReaderChromeStore((s) => s.activeTool)
  /** The renderer's tool: a Draw tool takes the one-finger touch; otherwise the phone's normal reading (select). */
  const pdfInteractionTool: InteractionTool =
    activeToolForPdf === 'pen'
      ? 'pen'
      : activeToolForPdf === 'eraser'
        ? 'eraser'
        : activeToolForPdf === 'shape'
          ? 'shape'
          : activeToolForPdf === 'typewriter'
            ? 'typewriter'
            : TOOL
  const selectedStroke = useMemo(() => pdfInk.strokes.find((m) => m.id === pdfInk.selectedId) ?? null, [pdfInk.strokes, pdfInk.selectedId])

  /** PDF: text markup is painted as annotations; shapes and Typewriter notes by their own layers; attachments not on the phone. */
  const pdfTextHighlights = useMemo(
    () => pdfHighlights.highlights.filter((h) => !isShapeStyleKind(h.styleKind) && h.styleKind !== 'typewriter' && h.styleKind !== 'attachment'),
    [pdfHighlights.highlights],
  )
  // Spec 020-3: shapes are rows of the same list / history / table, painted and selected by their own layer — built
  // exactly as the computer's ReaderScreen builds them. The focused row is the selected shape.
  const pdfShapes = useMemo(
    () =>
      pdfHighlights.highlights.flatMap((h): PdfShapeMark[] => {
        const rect = h.rects[0]
        if (!isShapeStyleKind(h.styleKind) || !h.shape || !rect) return []
        return [{ id: h.id, kind: h.styleKind, pageIndex: h.page - 1, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, shape: h.shape, colorHex: h.colorHex }]
      }),
    [pdfHighlights.highlights],
  )
  const selectedShape = pdfShapes.find((s) => s.id === pdfHighlights.focusedHighlightId) ?? null
  const shapeKind = usePdfShapePrefsStore((s) => s.kind)
  const shapeColorPref = usePdfShapePrefsStore((s) => s.colorHex)
  const shapeWidth = usePdfShapePrefsStore((s) => s.width)
  const shapeOpacity = usePdfShapePrefsStore((s) => s.opacity)
  const shapePen = useMemo(() => ({ kind: shapeKind, colorHex: shapeColorPref, width: shapeWidth, opacity: shapeOpacity }), [shapeKind, shapeColorPref, shapeWidth, shapeOpacity])
  /** The Notes list of a PDF: text marks, shapes and Typewriter notes (freehand strokes are not listed, as on the computer). */
  const pdfListedMarks = useMemo(() => pdfHighlights.highlights.filter((h) => h.styleKind !== 'attachment'), [pdfHighlights.highlights])

  // ── Typewriter (spec 020-4): the computer's notes, editing session, prefs and history — as its ReaderScreen wires them,
  // without the right sidebar (the phone has its format row, "Aa" / Properties sheets and the tool's options).
  const pdfTypewriters = useMemo(
    () =>
      pdfHighlights.highlights.flatMap((h): PdfTypewriterMark[] => {
        const box = h.rects[0]
        if (h.styleKind !== 'typewriter' || !h.typewriter || h.note === undefined || !box) return []
        return [{ id: h.id, pageIndex: h.page - 1, box: { x: box.x, y: box.y, width: box.width, height: box.height }, doc: h.typewriter, text: h.note }]
      }),
    [pdfHighlights.highlights],
  )
  const typewriterSession = useTypewriterEditorStore((s) => s.session)
  const typewriterStore = useTypewriterEditorStore
  const selectedTypewriter = pdfTypewriters.find((m) => m.id === pdfHighlights.focusedHighlightId) ?? null
  const pdfTypewritersRef = useRef(pdfTypewriters)
  pdfTypewritersRef.current = pdfTypewriters
  /** Save the note being typed (blank text is discarded); a text that cannot fit the page keeps the session open. */
  const commitTypewriter = () => {
    const s = typewriterStore.getState().session
    if (!s) return
    if (s.text.trim().length === 0) {
      typewriterStore.getState().end()
      // Clearing all the text of a saved note removes the note (one undo step restores it).
      if (s.editingId) pdfHighlights.deleteHighlight(s.editingId)
      return
    }
    // The layout needs the fonts: the first note of a run may be typed in the field before they finished loading.
    if (!areTypewriterFontsReady()) {
      void loadTypewriterFonts().then(() => commitTypewriterRef.current(), () => setToast(t('reader.pdf.toast.doesNotFit')))
      return
    }
    const box = fitTypewriterBox(s.doc, s.text, s.box, s.heightRatio)
    if (!box) {
      setToast(t('reader.pdf.toast.doesNotFit'))
      return
    }
    typewriterStore.getState().end()
    if (s.editingId) {
      const before = pdfTypewritersRef.current.find((m) => m.id === s.editingId)
      const unchanged = before && before.text === s.text && JSON.stringify(before.doc) === JSON.stringify(s.doc) && JSON.stringify(before.box) === JSON.stringify(box)
      if (!unchanged) pdfHighlights.updateTypewriter(s.editingId, { box, text: s.text, doc: s.doc })
      return
    }
    pdfHighlights.createTypewriter({ pageIndex: s.pageIndex, box, text: s.text, doc: s.doc })
  }
  const commitTypewriterRef = useRef(commitTypewriter)
  commitTypewriterRef.current = commitTypewriter
  /** Move / resize release: the box grows to the text; one that cannot fit the page is refused (the note stays). */
  const moveTypewriter = (id: string, box: { x: number; y: number; width: number; height: number }, heightRatio: number) => {
    const mark = pdfTypewritersRef.current.find((m) => m.id === id)
    if (!mark) return
    const fit = fitTypewriterBox(mark.doc, mark.text, box, heightRatio)
    if (!fit) {
      setToast(t('reader.pdf.toast.doesNotFit'))
      return
    }
    pdfHighlights.updateTypewriter(id, { box: fit, text: mark.text, doc: mark.doc })
  }
  /**
   * Open a saved note for typing (an open edit of another note is committed first). Unlike the computer the note is
   * deselected: on the phone its selection panel would sit over the format row.
   */
  const editTypewriter = (id: string, heightRatio: number) => {
    const mark = pdfTypewritersRef.current.find((m) => m.id === id)
    if (!mark || heightRatio <= 0) return
    const open = typewriterStore.getState().session
    if (open?.editingId === id) return
    if (open) commitTypewriterRef.current()
    if (usePdfHighlightsStore.getState().focusedHighlightId === id) pdfHighlights.focusHighlight(null)
    typewriterStore.getState().beginEdit({ id, pageIndex: mark.pageIndex, box: mark.box, heightRatio, text: mark.text, doc: mark.doc })
  }
  const selectTypewriter = (id: string | null) => {
    if (id) {
      pdfInk.select(null)
      pdfHighlights.focusHighlight(id)
    } else if (selectedTypewriter) pdfHighlights.focusHighlight(null)
  }
  // Fonts load once, as soon as a PDF has notes or the tool is picked (research R9); the layer waits for them anyway.
  const typewriterFontsWanted = format === 'pdf' && (activeToolForPdf === 'typewriter' || pdfTypewriters.length > 0)
  useEffect(() => {
    if (typewriterFontsWanted) void loadTypewriterFonts().catch(() => undefined)
  }, [typewriterFontsWanted])
  // Switching tool, another book or leaving the reader commits what was typed (as on the computer).
  useEffect(() => {
    if (typewriterStore.getState().session) commitTypewriterRef.current()
  }, [activeToolForPdf, typewriterStore])
  useEffect(() => () => commitTypewriterRef.current(), [bookId])
  const typewriter: SurfaceTypewriter | undefined =
    format === 'pdf'
      ? {
          session: typewriterSession,
          commit: () => commitTypewriterRef.current(),
          edit: (id) => {
            const mark = pdfTypewritersRef.current.find((m) => m.id === id)
            if (mark) editTypewriter(id, pdfPageHeightRatio(mark.pageIndex))
          },
          formatNote: (id, change) => {
            const mark = pdfTypewritersRef.current.find((m) => m.id === id)
            const heightRatio = mark ? pdfPageHeightRatio(mark.pageIndex) : 0
            if (!mark || heightRatio <= 0) return
            pdfHighlights.formatTypewriter(id, change, (doc, text, box) => fitTypewriterBox(doc, text, box, heightRatio))
          },
          formatSessionSize: (size) => {
            const st = typewriterStore.getState()
            const s = st.session
            if (!s) return
            const patch: Partial<TypewriterTextStyle> = { size }
            const range = s.selection.start !== s.selection.end
            // A range (or the empty box) is re-laid out now: refused, as on the computer, when it would leave the page.
            if ((range || s.text.length === 0) && areTypewriterFontsReady()) {
              const doc = applyStyle(s.doc, s.text, s.text.length === 0 ? null : s.selection, patch)
              if (!fitTypewriterBox(doc, s.text, s.box, s.heightRatio)) {
                setToast(t('reader.pdf.toast.doesNotFit'))
                return
              }
            }
            st.formatStyle(patch)
          },
        }
      : undefined
  /** One selection at a time: selecting a stroke drops the shape and the other way round (as on the computer). */
  const selectStroke = useCallback(
    (id: string | null) => {
      if (id && usePdfHighlightsStore.getState().focusedHighlightId) pdfHighlights.focusHighlight(null)
      pdfInk.select(id)
    },
    [pdfHighlights, pdfInk],
  )
  const selectShape = useCallback(
    (id: string | null) => {
      if (id) {
        pdfInk.select(null)
        pdfHighlights.focusHighlight(id)
      } else if (selectedShape) pdfHighlights.focusHighlight(null)
    },
    [pdfHighlights, pdfInk, selectedShape],
  )

  // Read reactively, so a colour picked in the selection bar or a Mark text tool's options shows at once (020-1 FR-003d).
  const txtLastColorHex = useTxtDocumentStore((s) => s.lastUsedColorHex)
  /** Spec 020-1: the tool a touch on the page uses (null = normal reading). */
  const activeTool = usePhoneReaderChromeStore((s) => s.activeTool)

  /** The open format's mark store, as one shape. */
  const markStore = useMemo(() => {
    switch (format) {
      case 'epub':
        return {
          list: highlights.highlights as readonly ReaderHighlightBase[],
          active: highlights.activeHighlight?.highlight ?? null,
          lastColorHex: highlights.lastUsedColorHex,
          setLastColor: (hex: string) => useHighlightsStore.setState({ lastUsedColorHex: hex }),
          open: (id: string) => highlights.openHighlightById(id),
          jump: (id: string) => {
            const row = highlights.highlights.find((h) => h.id === id)
            if (row) void highlights.jumpToHighlight(row)
          },
          setColor: highlights.updateHighlightColor,
          setStyle: (id: string, kind: MarkKind) => highlights.updateHighlightStyleKind(id, kind),
          setNote: highlights.updateHighlightNote,
          remove: highlights.deleteHighlight,
          close: highlights.closeEditPopup,
          snapshot: () => useHighlightsStore.getState().highlights,
        }
      case 'pdf':
        return {
          list: pdfListedMarks as readonly ReaderHighlightBase[],
          active: pdfHighlights.activeHighlight?.highlight ?? null,
          lastColorHex: pdfHighlights.lastUsedColorHex,
          setLastColor: (hex: string) => usePdfHighlightsStore.setState({ lastUsedColorHex: hex }),
          // Spec 020-3 / 020-4: a shape or a Typewriter note from the Notes list is jumped to and selected — never the
          // text mark sheet.
          open: (id: string) => {
            const row = pdfHighlights.highlights.find((h) => h.id === id)
            if (row && selectsOnPage(row.styleKind)) {
              pdfHighlights.jumpToHighlight(row)
              selectShape(id)
            } else pdfHighlights.openHighlight(id)
          },
          jump: (id: string) => {
            const row = pdfHighlights.highlights.find((h) => h.id === id)
            if (!row) return
            pdfHighlights.jumpToHighlight(row)
            if (selectsOnPage(row.styleKind)) selectShape(id)
          },
          setColor: pdfHighlights.updateHighlightColor,
          setStyle: (id: string, kind: MarkKind) => pdfHighlights.updateHighlightStyleKind(id, kind),
          setNote: pdfHighlights.updateHighlightNote,
          remove: pdfHighlights.deleteHighlight,
          close: pdfHighlights.closeEditPopup,
          snapshot: () => usePdfHighlightsStore.getState().highlights,
        }
      case 'md':
        return {
          list: mdHighlights.highlights as readonly ReaderHighlightBase[],
          active: mdHighlights.activeHighlight?.highlight ?? null,
          lastColorHex: mdHighlights.lastUsedColorHex,
          setLastColor: (hex: string) => useMdHighlightsStore.setState({ lastUsedColorHex: hex }),
          open: (id: string) => mdHighlights.openHighlight(id),
          jump: (id: string) => {
            const row = mdHighlights.highlights.find((h) => h.id === id)
            if (row) mdHighlights.jumpToHighlight(row)
          },
          setColor: mdHighlights.updateHighlightColor,
          setStyle: (id: string, kind: MarkKind) => mdHighlights.updateHighlightStyleKind(id, kind),
          setNote: mdHighlights.updateHighlightNote,
          remove: mdHighlights.deleteHighlight,
          close: mdHighlights.closeEditPopup,
          snapshot: () => useMdHighlightsStore.getState().highlights,
        }
      case 'txt':
        return {
          list: txt.highlights as readonly ReaderHighlightBase[],
          active: txt.markup.activeHighlight?.highlight ?? null,
          lastColorHex: txtLastColorHex,
          setLastColor: (hex: string) => useTxtDocumentStore.setState({ lastUsedColorHex: hex }),
          open: (id: string) => txt.openHighlight(id),
          jump: (id: string) => {
            const row = txt.highlights.find((h) => h.id === id)
            if (row) txt.jumpToHighlight(row)
          },
          setColor: txt.markup.updateHighlightColor,
          setStyle: (id: string, kind: MarkKind) => txt.markup.updateHighlightStyleKind(id, kind),
          setNote: txt.markup.updateHighlightNote,
          remove: txt.markup.deleteHighlight,
          close: txt.markup.closeEditPopup,
          snapshot: () => useTxtDocumentStore.getState().doc?.highlights ?? [],
        }
      default:
        return null
    }
  }, [format, highlights, pdfHighlights, pdfListedMarks, selectShape, mdHighlights, txt, txtLastColorHex])

  /** The mark opened with "Note": its panel opens on the note field. */
  const focusNoteIdRef = useRef<string | null>(null)
  const activeRow = markStore?.active ?? null
  const activeMark: ActiveMark | null = useMemo(() => {
    if (!markStore || !activeRow) return null
    const id = activeRow.id
    return {
      highlight: activeRow,
      focusNote: focusNoteIdRef.current === id,
      setColor: (hex) => markStore.setColor(id, hex),
      setStyle: (kind) => markStore.setStyle(id, kind),
      setNote: (note) => markStore.setNote(id, note),
      remove: () => markStore.remove(id),
      close: () => {
        focusNoteIdRef.current = null
        markStore.close()
      },
    }
  }, [markStore, activeRow])

  // ── Selection (one step, FR-015) ─────────────────────────────────────────────────────────────────────────────
  const markable = book.contentStatus === 'ready' && format !== null
  const selectionWatch = markable && format !== 'txt' && !layersOpen && !activeRow
  const domSelection = useLiveSelection(surfaceRef, selectionWatch)

  const clearSelection = useCallback(() => {
    if (format === 'txt') {
      txtApiRef.current?.clearSelection()
      setLive({ txtSelection: null })
      return
    }
    if (domSelection) domSelection.doc.getSelection()?.removeAllRanges()
    else window.getSelection()?.removeAllRanges()
    epubApiRef.current?.clearSelection()
    pdfApiRef.current?.clearSelection()
    pdfSelectionMenu.close()
    highlights.closeSelectionMenu()
    setLive({ mdSelection: null })
  }, [format, domSelection, setLive, pdfSelectionMenu, highlights])

  // TXT: the box reports its selection; it counts once unchanged for the stable delay AND with the finger lifted
  // (spec 020-7 FR-018d: a selection still being dragged out is not finished).
  const txtSelectionTimer = useRef<number | null>(null)
  const txtSelectionLift = useRef<(() => void) | null>(null)
  const stopTxtSelectionWait = useCallback(() => {
    if (txtSelectionTimer.current !== null) window.clearTimeout(txtSelectionTimer.current)
    txtSelectionTimer.current = null
    txtSelectionLift.current?.()
    txtSelectionLift.current = null
  }, [])
  const onTxtSelectionChange = useCallback(
    (selection: TxtSelectionInfo | null) => {
      stopTxtSelectionWait()
      if (!selection) {
        setLive({ txtSelection: null })
        return
      }
      txtSelectionTimer.current = window.setTimeout(() => {
        txtSelectionTimer.current = null
        if (!isHostFingerDown()) {
          setLive({ txtSelection: selection })
          return
        }
        txtSelectionLift.current = onHostFingerLift(() => {
          txtSelectionLift.current = null
          setLive({ txtSelection: selection })
        })
      }, SELECTION_STABLE_MS)
    },
    [setLive, stopTxtSelectionWait],
  )
  useEffect(() => stopTxtSelectionWait, [stopTxtSelectionWait])

  /** Mark the pending selection with one style and colour; returns the new mark's id. */
  const markPending = useCallback(
    (kind: MarkKind, colorHex: string): string | null => {
      if (!markStore) return null
      const before = markStore.snapshot()
      switch (format) {
        case 'epub':
          highlights.createHighlight(colorHex, kind)
          break
        case 'pdf': {
          const menu = pdfSelectionMenu.menu
          if (!menu) return null
          usePdfHighlightsStore.setState({ lastUsedColorHex: colorHex })
          pdfHighlights.createFromSelection(menu.selection, kind)
          pdfSelectionMenu.close()
          break
        }
        case 'md': {
          const pending = live.mdSelection
          if (!pending) return null
          useMdHighlightsStore.setState({ lastUsedColorHex: colorHex })
          mdHighlights.createFromSelection(pending.selection, kind)
          break
        }
        case 'txt': {
          const pending = live.txtSelection
          if (!pending) return null
          useTxtDocumentStore.setState({ lastUsedColorHex: colorHex })
          txt.createFromSelection(pending, kind)
          break
        }
        default:
          return null
      }
      const id = newMarkId(before, markStore.snapshot())
      clearSelection()
      return id
    },
    [markStore, format, highlights, pdfSelectionMenu, pdfHighlights, live.mdSelection, live.txtSelection, mdHighlights, txt, clearSelection],
  )

  /**
   * Spec 020-2 (FR-011b, research R1 – R3): Replace / Insert ask for their text first. The pending selection is taken
   * NOW (focusing the input bar may collapse the page's selection) and the mark is made from that snapshot WITH its text
   * in one save on `commit`. Replace uses the current colour; Insert is the computer's row for the format — a caret at
   * the selection's end (PDF, Markdown) or the range (EPUB, TXT) — always in the caret pink, and never changes the
   * current colour.
   */
  const beginTextMark = useCallback(
    (kind: TextMarkKind): PendingTextMark | null => {
      if (!markStore || !format) return null
      const caret = kind === 'insert' && insertShapeFor(format) === 'caret'
      let make: (text: string) => void
      let restore: () => void
      switch (format) {
        case 'epub': {
          const { pendingSelection, selectionMenu } = useHighlightsStore.getState()
          if (!pendingSelection) return null
          make = (text) => {
            const store = useHighlightsStore
            const current = store.getState().lastUsedColorHex
            store.setState({ pendingSelection })
            store.getState().createHighlight(kind === 'insert' ? INSERT_MARK_COLOR : current, kind, text)
            // `createHighlight` records the colour it was given: the pink of an Insert must not become the current one.
            store.setState({ lastUsedColorHex: current })
          }
          restore = () => useHighlightsStore.setState({ pendingSelection, selectionMenu })
          break
        }
        case 'pdf': {
          const menu = usePdfSelectionMenuStore.getState().menu
          if (!menu || menu.selection.rects.length === 0) return null
          const lastPage = Math.max(...menu.selection.rects.map((r) => r.page))
          const point = caret ? pdfInsertPointAtSelectionEnd(menu.selection.rects, pdfPageAspect(lastPage)) : null
          if (caret && !point) {
            setToast(t('reader.pdf.toast.placeInsertFailed'))
            return null
          }
          make = (text) => {
            if (point) {
              usePdfHighlightsStore.getState().beginInsert({ ...point, client: { x: 0, bottom: 0 } })
              usePdfHighlightsStore.getState().commitInsert(text)
            } else {
              usePdfHighlightsStore.getState().createFromSelection(menu.selection, kind, undefined, text)
            }
          }
          restore = () => usePdfSelectionMenuStore.getState().open(menu.selection, menu.point.x, menu.point.y)
          break
        }
        case 'md': {
          const pending = usePhoneReaderChromeStore.getState().live.mdSelection
          if (!pending) return null
          make = (text) => {
            const sel = pending.selection
            if (caret) {
              useMdHighlightsStore.getState().beginInsert({ point: sel.end, ...mdInsertContextAtEnd(sel), client: { x: 0, top: 0, bottom: 0 } })
              useMdHighlightsStore.getState().commitInsert(text)
            } else {
              useMdHighlightsStore.getState().createFromSelection(sel, kind, undefined, text)
            }
          }
          restore = () => setLive({ mdSelection: pending })
          break
        }
        case 'txt': {
          const pending = usePhoneReaderChromeStore.getState().live.txtSelection
          if (!pending) return null
          make = (text) => {
            const store = useTxtDocumentStore
            const current = store.getState().lastUsedColorHex
            // The TXT store makes a mark in its current colour: an Insert borrows the pink for its one row.
            if (kind === 'insert') store.setState({ lastUsedColorHex: INSERT_MARK_COLOR })
            store.getState().createFromSelection(pending, kind, undefined, text)
            store.setState({ lastUsedColorHex: current })
          }
          restore = () => setLive({ txtSelection: pending })
          break
        }
      }
      return {
        kind,
        commit: (text) => {
          const before = markStore.snapshot()
          make(text)
          const made = newMarkId(before, markStore.snapshot()) !== null
          if (made) clearSelection()
          return made
        },
        restore,
      }
    },
    [markStore, format, setToast, t, setLive, clearSelection],
  )

  const pendingText =
    format === 'epub'
      ? (highlights.selectionMenu?.selection.text ?? null)
      : format === 'pdf'
        ? (pdfSelectionMenu.menu?.selection.text ?? null)
        : format === 'md'
          ? (live.mdSelection?.selection.text ?? null)
          : format === 'txt'
            ? (live.txtSelection?.text ?? null)
            : null
  const pendingLang =
    format === 'epub'
      ? (highlights.selectionMenu?.selection.lang ?? '')
      : format === 'pdf'
        ? (pdfSelectionMenu.menu?.selection.lang ?? '')
        : ''
  const selection: SurfaceSelection | null =
    pendingText !== null && pendingText.trim()
      ? {
          text: pendingText,
          lang: pendingLang,
          mark: (kind, colorHex) => void markPending(kind, colorHex),
          note: (colorHex) => {
            const id = markPending('highlight', colorHex)
            if (!id || !markStore) return
            focusNoteIdRef.current = id
            // The store has the new row on its next read; open it then.
            requestAnimationFrame(() => markStore.open(id))
          },
          close: clearSelection,
          beginText: beginTextMark,
        }
      : null

  // ── Mark text tool active (spec 020-1 FR-003a) ───────────────────────────────────────────────────────────────
  // A finished selection is marked at once in the tool's style and the current colour; the selection bar never shows.
  // Each pending selection is marked once (a re-render must not mark it twice); the guard is dropped as soon as the
  // selection clears (`markPending` clears it), so selecting the same words again marks them again.
  // Spec 020-2 FR-011c: Squiggly is a line kind and marks at once too; Replace / Insert instead ask for their text (the
  // screen opens the input bar for the pending mark) — the same once-per-selection guard decides when.
  const markTool: MarkKind | null = activeTool && isMarkTool(activeTool) && isLineMarkKind(activeTool) ? activeTool : null
  const textTool: TextMarkKind | null = activeTool && isMarkTool(activeTool) && isTextMarkKind(activeTool) ? activeTool : null
  const autoMarkedRef = useRef<string | null>(null)
  const pendingKey = pendingText !== null && pendingText.trim() ? `${format}|${pendingText}` : null
  useEffect(() => {
    const toolActive = (markTool !== null || textTool !== null) && markStore !== null
    const step = autoMarkStep(autoMarkedRef.current, pendingKey, toolActive)
    autoMarkedRef.current = step.markedKey
    if (!step.mark || !markStore) return
    if (markTool) {
      markPending(markTool, markStore.lastColorHex)
      return
    }
    const pending = textTool ? beginTextMark(textTool) : null
    if (pending) eventsRef.current.onTextMarkRequest(pending)
  }, [pendingKey, markTool, textTool, markStore, markPending, beginTextMark])

  // ── Translate tool active (spec 020-7 FR-018d) ───────────────────────────────────────────────────────────────
  // As a Mark text tool: each finished selection is translated at once (the sheet opens) and no selection bar shows.
  // The renderers' own Translate-mode paths (spec 011) follow a pointer drag; on the phone a selection is made with a
  // long press and handles, so the finished pending selection is what is translated, once per selection.
  const translateTool = activeTool === 'translate'
  const autoTranslatedRef = useRef<string | null>(null)
  useEffect(() => {
    const step = autoMarkStep(autoTranslatedRef.current, pendingKey, translateTool)
    autoTranslatedRef.current = step.markedKey
    if (!step.mark || pendingText === null) return
    useTranslationStore.getState().openForSelection({ text: pendingText, lang: pendingLang })
    clearSelection()
  }, [pendingKey, translateTool, pendingText, pendingLang, clearSelection])
  const shownSelection = markTool || textTool || translateTool ? null : selection

  // ── Moving ───────────────────────────────────────────────────────────────────────────────────────────────────
  const atStart =
    format === 'epub'
      ? (nav.epubNav?.spineIndex ?? 0) <= 0 && (nav.epubNav?.sectionPage ?? 1) <= 1
      : format === 'pdf'
        ? pdfPageCurrent <= 1
        : true
  const atEnd =
    format === 'epub'
      ? !!nav.epubNav &&
        nav.epubNav.spineIndex >= nav.epubNav.spineLength - 1 &&
        nav.epubNav.sectionPage >= nav.epubNav.sectionPageTotal
      : format === 'pdf'
        ? pdfPageTotal > 0 && pdfPageCurrent >= pdfPageTotal
        : true

  /** PDF: the page shows fitted to the screen in Page view (FR-013a), fitted to the width in Scroll view. */
  const fitPdf = useCallback(() => {
    zoom.handleZoomLayoutPreset(view === 'page' ? 'fit-page' : 'fit-width')
  }, [zoom, view])

  const zoomEdge = useCallback((): ZoomEdge | null => {
    const el = zoom.zoomViewportRef.current?.getElement()
    if (!el || el.scrollWidth <= el.clientWidth + 1) return null
    return { left: el.scrollLeft <= 1, right: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 }
  }, [zoom.zoomViewportRef])

  const turn = useCallback(
    (direction: 'next' | 'prev'): boolean => {
      if (direction === 'next' ? atEnd : atStart) return false
      const zoomed = format === 'pdf' && zoomEdge() !== null
      nav.switchPage(direction === 'next')
      // FR-013b: the turned-to page opens fitted to the screen.
      if (zoomed) requestAnimationFrame(fitPdf)
      return true
    },
    [atEnd, atStart, format, zoomEdge, nav, fitPdf],
  )

  // PDF Page view: fitted to the screen once the pages are known and whenever the view changes.
  const pdfPagesKnown = format === 'pdf' && pdfPageTotal > 0
  useEffect(() => {
    if (!pdfPagesKnown || view !== 'page') return
    const id = requestAnimationFrame(fitPdf)
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfPagesKnown, view])

  const setPrefs = useCallback(
    (patch: Partial<typeof book.prefs>) => {
      book.prefsDirtyRef.current = true
      book.setPrefs((p) => ({ ...p, ...patch }))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.prefsDirtyRef, book.setPrefs],
  )

  const toc = format === 'epub' ? nav.epubToc : format === 'pdf' ? nav.pdfToc : format === 'md' ? mdToc : NO_TOC
  /** Spec 020-3: the zoom when a two-finger pinch began (the pinch scales it). */
  const pinchBaseRef = useRef(1)

  // Read on every render: the stores this surface subscribes to (strokes, annotation rows) change with every edit.
  const drawing: SurfaceDrawing | undefined =
    format === 'pdf'
      ? {
          selection: selectedStroke
            ? { kind: 'stroke', stroke: selectedStroke }
            : selectedShape
              ? { kind: 'shape', shape: selectedShape }
              : selectedTypewriter && !typewriterSession
                ? { kind: 'typewriter', note: selectedTypewriter }
                : null,
          clearSelection: () => {
            pdfInk.select(null)
            if (selectedShape || selectedTypewriter) pdfHighlights.focusHighlight(null)
          },
          updateStroke: (patch) => {
            if (selectedStroke) pdfInk.updateStroke(selectedStroke.id, patch)
          },
          // The colour edit keeps the shape's opacity (they share one #RRGGBBAA string), as on the computer.
          recolourShape: (hex) => {
            if (selectedShape) pdfHighlights.updateHighlightColor(selectedShape.id, shapeColorHex(hex, shapeOpacityOf(selectedShape.colorHex)))
          },
          deleteSelected: () => {
            if (selectedStroke) pdfInk.deleteSelected()
            else if (selectedShape) pdfHighlights.deleteHighlight(selectedShape.id)
            else if (selectedTypewriter) pdfHighlights.deleteHighlight(selectedTypewriter.id)
          },
          undo: pdfUndo,
          redo: pdfRedo,
          canUndo: pdfCanUndo(),
          canRedo: pdfCanRedo(),
          cancelGesture: () => pdfApiRef.current?.cancelGesture(),
          isSelectionAt: (x, y) => Boolean(pdfApiRef.current?.isSelectionAt(x, y)),
        }
      : undefined

  // ── Spec 020-9: Edit (TXT) — the computer's store, history and save loop ────────────────────────────────────
  const editing = format === 'txt' && activeTool === 'edit' && txt.editable
  const txtCanUndo = useTxtDocumentStore((st) => (st.doc ? canUndoTxt(st.doc) : false))
  const txtCanRedo = useTxtDocumentStore((st) => (st.doc ? canRedoTxt(st.doc) : false))
  const txtEdit: SurfaceTxtEdit | undefined =
    format === 'txt'
      ? {
          undo: txt.undo,
          redo: txt.redo,
          canUndo: txtCanUndo,
          canRedo: txtCanRedo,
          saveStatus: txt.saveStatus,
          saveError: txt.saveError,
          retrySave: txt.retrySave,
          begin: () => txtApiRef.current?.focusAtTop(),
          end: () => {
            txtApiRef.current?.blur()
            // Not awaited: the reading view comes back at once; a failure stays in the store (and its save line).
            void useTxtDocumentStore.getState().flush()
          },
        }
      : undefined

  const surface: ReadingSurface | null =
    format && markStore
      ? {
          format,
          view,
          setView:
            format === 'epub' || format === 'pdf'
              ? (next) => setPrefs({ viewMode: next === 'scroll' ? 'scroll' : 'paginated' })
              : undefined,
          place,
          placeText: { name: place.name, detail: placeDetail },
          progress,
          goToProgress: asReaderMove(nav.goToProgress),
          turn:
            view === 'page'
              ? (direction) => {
                  const turned = turn(direction)
                  if (turned) noteReaderMove()
                  return turned
                }
              : undefined,
          toc,
          activeTocId:
            format === 'pdf'
              ? (nav.pdfActiveTocId ?? null)
              : format === 'md' && live.mdActiveHeading !== null
                ? `md-h-${live.mdActiveHeading}`
                : null,
          activeTocHref: format === 'epub' ? nav.epubNav?.href : undefined,
          goToToc: (item) => {
            if (item.href.startsWith(MD_HEADING_HREF)) {
              mdApiRef.current?.scrollToHeading(Number(item.href.slice(MD_HEADING_HREF.length)))
              return
            }
            noteReaderMove()
            nav.handleSelectTocItem(item)
          },
          bookmarks:
            format === 'txt'
              ? undefined
              : {
                  list: bookmarks.bookmarks,
                  isHere: bookmarks.isCurrentPlaceBookmarked,
                  toggle: bookmarks.toggleBookmark,
                  jump: asReaderMove((bookmark) => void bookmarks.jumpToBookmark(bookmark)),
                  remove: bookmarks.deleteBookmarkById,
                },
          marks: markStore.list ?? NO_MARKS,
          openMark: (id) => markStore.open(id),
          jumpToMark: asReaderMove((id: string) => markStore.jump(id)),
          activeMark,
          selection: shownSelection,
          clearSelection,
          lastColorHex: markStore.lastColorHex,
          setMarkColor: markStore.setLastColor,
          tools,
          drawing,
          typewriter,
          readAloud,
          txtEdit,
          search,
          wordCountRange,
          appearance: { text: format !== 'pdf', view: format === 'epub' || format === 'pdf', zoom: format === 'pdf' },
          zoom:
            format === 'pdf'
              ? {
                  percent: Math.round(zoom.viewZoom * 100),
                  step: zoom.handleZoomStep,
                  fit: fitPdf,
                  pinchBegin: () => {
                    pinchBaseRef.current = zoom.viewZoom
                  },
                  pinchTo: (scale, client) => {
                    const viewport = zoom.zoomViewportRef.current
                    const focal = viewport?.focalFromClient(client.x, client.y)
                    if (viewport && focal) viewport.applyFocalZoom(pinchBaseRef.current * scale, focal)
                  },
                  panBy: (dx, dy) => zoom.zoomViewportRef.current?.getElement()?.scrollBy(-dx, -dy),
                }
              : undefined,
          zoomEdge: format === 'pdf' && view === 'page' ? zoomEdge : undefined,
          isMarkAt:
            format === 'epub'
              ? (x, y) => Boolean(epubApiRef.current?.getHighlightAtPoint(x, y))
              : format === 'pdf'
                ? (x, y) => Boolean(pdfApiRef.current?.isTargetAt(x, y))
                : undefined,
        }
      : null

  // ── Opening ──────────────────────────────────────────────────────────────────────────────────────────────────
  const leave = useCallback(() => {
    // Spec 017 (FR-001 / FR-002): an opening still running stops at once (system Back unmounts the route the same way).
    leaveBookOpening()
    void session.leaveToLibrary()
  }, [session])
  useOpeningPositionNote(book.opening, setToast)

  const loading =
    book.contentStatus === 'loading' ||
    book.contentStatus === 'idle' ||
    book.isEpubSessionLoading ||
    (isPdfSurface && book.sessionLoadStatus === 'loading') ||
    (isMdSurface && book.sessionLoadStatus === 'loading') ||
    isTxtLoading
  const openingFailed = book.opening?.outcome === 'failed'
  const failed = !openingFailed && (book.contentStatus === 'error' || txtLoadFailed)
  const mountable = !openingFailed && !failed && !loading
  // Spec 017 (US2): formats whose renderer reports its first page keep the opening screen until then.
  const marksFirstPage = format !== null
  const opening: SurfaceOpening = {
    mountable,
    visible: !mountable || (marksFirstPage && book.opening?.outcome === 'pending'),
    status: openingFailed || failed ? 'error' : 'loading',
    message: failed ? (txtLoadFailed ? txt.errorMessage : book.openErrorMessage) : null,
    title: book.bookTitle,
    coverUrl: book.coverUrl,
    opening: book.opening,
    retry: openingFailed
      ? () => {
          book.retryOpen()
          if (txtLoadFailed && bookId) txt.retryLoad(bookId)
        }
      : txtLoadFailed && bookId
        ? () => txt.retryLoad(bookId)
        : book.retryOpen,
    fromBeginning: book.openFromBeginning,
  }

  const readingStyle = useMemo(
    () =>
      readingStyleFor({
        fontSize: book.prefs.fontSize,
        lineHeight: book.prefs.lineHeight,
        fontWeight: book.prefs.fontWeight,
        fontFamily: book.prefs.fontFamily,
        textAlign: book.prefs.textAlign,
      }),
    [book.prefs.fontSize, book.prefs.lineHeight, book.prefs.fontWeight, book.prefs.fontFamily, book.prefs.textAlign],
  )
  const effectiveMargin = book.prefs.marginEnabled ? book.prefs.margin : 'off'
  const blankTap = () => eventsRef.current.onBlankTap()
  const scrolled = () => eventsRef.current.onScrolled()

  // ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────
  const renderer =
    format === 'epub' && book.bookBytes ? (
      <EpubRenderer
        key={bookId}
        data={book.bookBytes}
        coverUrl={book.coverUrl}
        theme={globalPrefs.theme}
        layout={book.prefs.layout}
        viewMode={book.prefs.viewMode}
        fontSize={book.prefs.fontSize}
        fontFamily={book.prefs.fontFamily}
        fontWeight={book.prefs.fontWeight}
        lineHeight={book.prefs.lineHeight}
        textAlign={book.prefs.textAlign}
        marginsEnabled={book.prefs.marginEnabled}
        marginPreset={book.prefs.margin}
        chromeHidden
        initialLocation={book.resumeLocation instanceof CfiLocation ? book.resumeLocation : undefined}
        onSelectionContextMenu={(x, y) => highlights.openSelectionMenuAtPoint(x, y)}
        // A tap or long press on a mark opens its sheet (Desktop: a click focuses, a right-click opens the menu).
        onHighlightContextMenu={(info) => highlights.openHighlightById(info.id)}
        onHighlightClick={(info) => highlights.openHighlightById(info.id)}
        onSurfaceClick={() => {
          highlights.dismissAnnotationUi()
          blankTap()
        }}
        onPagePointer={view === 'page' ? (event) => eventsRef.current.onEpubPointer(event) : undefined}
        interactionTool={TOOL}
        apiRef={epubApiRef}
        onNavState={nav.setEpubNav}
        onLocationChange={(location) => {
          session.handleEpubLocationChange(location)
          onReadAloudLocationSettled()
        }}
        onToc={nav.setEpubToc}
        onSections={nav.setEpubSections}
      />
    ) : format === 'pdf' && book.bookBytes ? (
      <PdfRenderer
        // One renderer per book, as on Desktop: a Page ↔ Scroll switch only changes `flow`, so the open document is
        // kept and the reader stays on the line being read (no reload, no blank screen).
        key={bookId}
        data={book.bookBytes}
        zoom={zoom.viewZoom}
        getScrollRoot={() => zoom.zoomViewportRef.current?.getElement() ?? null}
        initialPage={
          pdfPageCurrent > 0 ? pdfPageCurrent : book.resumeLocation instanceof PageRectLocation ? book.resumeLocation.page : 1
        }
        interactionTool={pdfInteractionTool}
        pagesPerView={1}
        flow={view === 'page' ? 'paged' : 'scroll'}
        tapZones={false}
        onHandPanBy={zoom.handleHandPanBy}
        onSelectionContextMenu={(sel, x, y) => {
          pdfHighlights.dismissAnnotationUi()
          pdfSelectionMenu.open(sel, x, y)
        }}
        annotations={pdfTextHighlights}
        focusedAnnotationId={pdfHighlights.focusedHighlightId}
        onAnnotationClick={(hit) => {
          pdfSelectionMenu.close()
          pdfHighlights.openHighlight(hit.id)
        }}
        onAnnotationContextMenu={(hit) => {
          pdfSelectionMenu.close()
          pdfHighlights.openHighlight(hit.id)
        }}
        onBlankClick={() => {
          pdfHighlights.dismissAnnotationUi()
          blankTap()
        }}
        hiddenEmbeddedAnnotationIds={pdfHighlights.hiddenEmbeddedObjectIds}
        // Spec 020-3: the computer's drawing, as is (no floating toolbar: the phone has its own selection panel).
        inkStrokes={pdfInk.strokes}
        selectedInkId={pdfInk.selectedId}
        inkPen={inkPen}
        onInkStroke={pdfInk.commitStroke}
        onInkSelect={selectStroke}
        onInkMove={pdfInk.moveStroke}
        onInkResize={pdfInk.resizeStroke}
        eraserMode={eraserMode}
        onInkErase={pdfInk.eraseStrokes}
        onInkPartialErase={pdfInk.applyPartialErase}
        shapes={pdfShapes}
        selectedShapeId={selectedShape?.id ?? null}
        onShapeSelect={selectShape}
        shapePen={shapePen}
        onShapeCreate={(pageIndex, kind, geometry) => {
          pdfHighlights.createShape(pageIndex, kind, geometry, { colorHex: shapePen.colorHex, opacity: shapePen.opacity })
        }}
        onShapeResize={pdfHighlights.updateShapeGeometry}
        // Spec 020-4: the computer's Typewriter, without its floating toolbar (the phone's selection panel has Edit /
        // Properties / Delete) and with a tap on the selected note opening it for typing while the tool is on too.
        typewriters={pdfTypewriters}
        typewriterEditing={typewriterSession != null}
        selectedTypewriterId={selectedTypewriter?.id ?? null}
        editingTypewriterId={typewriterSession?.editingId ?? null}
        onTypewriterSelect={selectTypewriter}
        onTypewriterBox={moveTypewriter}
        onTypewriterEdit={editTypewriter}
        onTypewriterDelete={pdfHighlights.deleteHighlight}
        onTypewriterProperties={(id) => selectTypewriter(id)}
        onTypewriterOutside={() => commitTypewriterRef.current()}
        onTypewriterBegin={({ pageIndex, box, heightRatio }) => {
          const prefs = usePdfTypewriterPrefsStore.getState()
          const line = (prefs.style.size * 1.2) / heightRatio
          const height = Math.max(box.height, line)
          typewriterStore.getState().begin({
            pageIndex,
            box: { ...box, height, y: Math.max(0, Math.min(box.y, 1 - height)) },
            heightRatio,
            style: prefs.style,
            align: prefs.align,
          })
        }}
        renderTypewriterEditor={(pageIndex, heightRatio) => {
          const s = typewriterSession
          if (!s || s.pageIndex !== pageIndex) return null
          // The field fallback (research R2): the page paints the session; the text is typed in the field.
          if (TYPEWRITER_INPUT_MODE === 'field') return <MobileTypewriterDraft key={s.id} session={s} heightRatio={heightRatio} />
          const st = typewriterStore.getState()
          return (
            <PdfTypewriterEditor
              key={s.id}
              box={s.box}
              heightRatio={heightRatio}
              value={s}
              truncated={s.truncated}
              onChange={st.change}
              onSelect={st.select}
              onUndo={st.undo}
              onRedo={st.redo}
              onToggleFlag={st.toggleFlag}
              onCommit={() => commitTypewriterRef.current()}
              onRebuild={st.rebuild}
            />
          )
        }}
        typewriterToolbar={false}
        typewriterEditOnTap
        coarseHandles
        moveSelectedInkInSelect
        apiRef={pdfApiRef}
        onNavState={(state) => {
          nav.setPdfNav(state)
          session.handlePdfNavState(state)
          onReadAloudLocationSettled()
        }}
        onOutline={nav.setPdfOutline}
      />
    ) : format === 'md' && bookId && mdSource ? (
      <MdRenderer
        key={bookId}
        bookId={bookId}
        source={mdSource.text}
        lossy={mdSource.lossy}
        margin={effectiveMargin}
        chromeHidden
        onMarginClick={blankTap}
        onProgress={(fraction) => setLive({ textPercent: Math.round(fraction * 100) })}
        initialPoint={mdInitialPoint}
        onLocation={session.handleMdLocation}
        onHeadings={(headings) => setLive({ mdHeadings: headings })}
        onActiveHeading={(index) => setLive({ mdActiveHeading: index })}
        onAnchorNotFound={() => setToast(t('reader.phone.screen.anchorNotFound'))}
        onOpenExternal={() => setToast(t('reader.phone.screen.externalLink'))}
        annotations={mdHighlights.highlights}
        focusedAnnotationId={mdHighlights.focusedHighlightId}
        onMarkupSelection={(sel, tool) => {
          setLive({ mdSelection: null })
          mdHighlights.commitMarkupSelection(sel, tool)
        }}
        onSelectionContextMenu={(sel, x, y) => {
          mdHighlights.dismissAnnotationUi()
          setLive({ mdSelection: { selection: sel, point: { x, y } } })
        }}
        onAnnotationClick={(hit) => {
          setLive({ mdSelection: null })
          mdHighlights.openHighlight(hit.id)
        }}
        onAnnotationContextMenu={(hit) => {
          setLive({ mdSelection: null })
          mdHighlights.openHighlight(hit.id)
        }}
        onBlankClick={() => {
          setLive({ mdSelection: null })
          mdHighlights.dismissAnnotationUi()
          blankTap()
        }}
        onScrolled={() => {
          scrolled()
          onReadAloudLocationSettled()
        }}
        apiRef={mdApiRef}
      />
    ) : format === 'txt' ? (
      <TxtRenderer
        key={bookId}
        text={txt.text}
        highlights={txt.highlights}
        focusedHighlightId={txt.focusedHighlightId}
        markupTool={null}
        margin={effectiveMargin}
        chromeHidden
        initialOffset={txtInitialOffset}
        onMarkupSelection={(sel, tool) => txt.commitMarkupSelection(sel, tool)}
        {...(editing
          ? {
              // Spec 020-9 (FR-021d): the computer's editing callbacks; no selection bar, no one-step marking, no mark
              // sheet — a tap on a marked word only places the caret; the system's own text menu (R8).
              editable: true,
              caretRequest: txt.caretRequest,
              onEdit: txt.applyEdit,
              onUndo: txt.undo,
              onRedo: txt.redo,
              nativeEditMenu: true,
              onSelectionContextMenu: () => {},
              onHighlightClick: () => txt.dismissAnnotationUi(),
              onHighlightContextMenu: () => txt.dismissAnnotationUi(),
            }
          : {
              editable: false,
              onSelectionChange: onTxtSelectionChange,
              onSelectionContextMenu: (sel: TxtSelectionInfo) => onTxtSelectionChange(sel),
              onHighlightClick: (hit: { id: string }) => txt.openHighlight(hit.id),
              onHighlightContextMenu: (hit: { id: string }) => txt.openHighlight(hit.id),
            })}
        onBlankClick={() => {
          txt.dismissAnnotationUi()
          blankTap()
        }}
        onMarginClick={blankTap}
        onScrolled={() => {
          scrolled()
          onReadAloudLocationSettled()
        }}
        onLocation={(offset) => {
          const length = txt.getTextLength()
          if (length === 0) return
          setLive({ textPercent: Math.round((txtApiRef.current?.getProgress() ?? 0) * 100) })
          txt.setReadingOffset(offset)
          session.handleTxtLocation(offset, length)
        }}
        apiRef={txtApiRef}
      />
    ) : (
      <p className="m-0 px-6 py-10 text-center text-sm text-lib-muted" role="alert">
        {t('reader.phone.screen.formatUnsupported')}
      </p>
    )

  const page = mountable ? (
    <ReaderZoomViewport
      ref={zoom.zoomViewportRef}
      zoom={zoom.viewZoom}
      onZoomChange={zoom.setViewZoom}
      focusZoomEnabled={format === 'pdf'}
      mode={format === 'pdf' ? 'native' : 'transform'}
    >
      {renderer}
    </ReaderZoomViewport>
  ) : null

  return {
    bookId,
    title: book.bookTitle || t('common.untitled'),
    surface,
    page,
    opening,
    leave,
    readingStyle,
    selectionWatch,
    prefs: book.prefs,
    setPrefs,
  }
}
