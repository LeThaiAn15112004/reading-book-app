import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { flushReaderBeforeError } from './logic/session/flushBeforeError'
import { ErrorBoundary } from '../../components/errors/ErrorBoundary'
import { useParams } from 'react-router-dom'
import {
  CfiLocation,
  PageRectLocation,
  formatHighlightCitation,
  isMarkupTool,
  isShapeStyleKind,
  shapeColorHex,
  shapeOpacityOf,
  shapeStrokeHex,
  type InteractionTool,
  type MdHeadingInfo,
} from '@core'

import { MD_HEADING_HREF, mdInitialPointFor, mdSourceFor, mdTocFromHeadings, txtInitialOffsetFor } from './logic/reader-core/derivations'
import { currentChapterName, pdfContentsEntries } from './logic/readerPlace'
import { chapterRangeFor } from '@core'
import { useTxtOpeningReport } from './logic/reader-core/useTxtOpeningReport'
import { useOpeningPositionNote } from './logic/reader-core/useOpeningPositionNote'
import { leaveBookOpening } from '../../hooks/reader/readerOpeningStore'
import { readingStyleFor } from './logic/reader-core/reading-style'
import { useReaderCore } from './logic/reader-core/useReaderCore'
import { useReaderAnnotations } from './logic/reader-core/useReaderAnnotations'
import {
  useAppTitle,
  useGlobalReadingPrefs,
  useImmersiveReading,
  useOpenReading,
  useReaderChromeMenu,
} from '../../components/chrome'
import { ReaderShell, readerChromeTopInset, readerChromeBottomInset } from '../../components/reader'
import { READER_FOOTER_HEIGHT_PX } from '../../components/reader/chrome/readerChromeLayout'
import { miniPlayerReservedHeight, useMiniPlayerUiStore } from '../AudioBook/logic/miniPlayerUiStore'
import { usePdfViewStore } from './logic/pdfView/pdfViewStore'
import { usePdfExportStore } from './logic/pdfExport/pdfExportStore'
import { createAnnotationReloader } from './logic/annotationReload'
import { registerAnnotationReloader, supportsAnnotationTransfer, useAnnotationTransferStore } from './logic/annotationTransferStore'
import { ImportPreviewDialog } from '../../components/annotation-transfer/ImportPreviewDialog'
import { usePdfSignedWriteStore } from './logic/pdfExport/pdfSignedWriteStore'
import { getReaderCapabilities } from '../../components/reader/capabilities'
import {
  EpubRenderer,
  type EpubRendererApi,
} from '../../components/reader/renderers/epub'
import {
  PdfRenderer,
  PAGE_GAP_PX,
  pdfFitPageZoom,
  pdfSelectionPageLabel,
  type PdfRendererApi,
  type PdfShapeMark,
  type PdfAttachmentPin,
} from '../../components/reader/renderers/pdf'
import { TxtRenderer, type TxtRendererApi } from '../../components/reader/renderers/txt'
import { MdRenderer, type MdRendererApi, type MdSelectionInfo } from '../../components/reader/renderers/md'
import type { EpubTocItem, ViewportRectLike } from '../../components/reader/renderers/epub'
import type { ReadAloudSurfaceApi } from '../../components/reader/renderers/readAloud'
import { appApi } from '../../bridge/app'
import {
  AaSettingsPanel,
  BookInfoDialog,
  HighlightContextMenu,
  HighlightEditPopup,
  NoteFloatingMenu,
  NoteTextboxPopup,
  ReaderFooter,
  ReplacePreviewTooltip,
  ReaderRightSidebar,
  ReaderSearchPanel,
  ReadAloudMenu,
  ReaderTopbar,
  ReaderZoomViewport,
  ImmersiveExitButton,
  ReadingCanvas,
  SidebarEdgeRail,
  resolveSidebarTab,
  sidebarTabsFor,
  SnapshotOverlay,
  WordCountPanel,
  rightSidebarContentInset,
  sidebarContentInsetLeft,
  SignInfoPanel,
  SignedPdfWriteDialog,
  PageAttachmentDialogs,
  SyncConflictBanner,
  TocSidebar,
  TranslationPopover,
  TrashConfirmDialog,
  TxtSaveStatus,
  useRightSidebarDocked,
  useSidebarPanelResize,
  type SidebarTab,
  type EraserMode,
  type ToolId,
  type ToolStates,
} from './components'
import {
  FAKE_CHAPTERS,
  useBookIndexing,
  useBookRelink,
  useReaderChromeUi,
  useReaderSearch,
  useReaderShortcuts,
  useImmersiveChromeReveal,
  useReaderZoomControls,
  useSnapshotTool,
  useWordCount,
  useReadAloud,
  useReaderTranslation,
  usePdfSelectionMenu,
  useReaderTxt,
  useRightPanelStore,
  type HighlightShortcuts,
  type ReaderChromeEscapeUi,
} from './logic'
import { INSERT_CARET_COLOR } from './logic/pdfHighlights/pdfHighlightsStore'
import { useReaderPdfInk } from './logic/hooks/useReaderPdfInk'
import { useReaderPdfGraphics } from './logic/hooks/useReaderPdfGraphics'
import { usePdfShapePrefsStore } from './logic/pdfShapes/pdfShapePrefsStore'
import { usePdfTypewriterPrefsStore } from './logic/pdfTypewriter/pdfTypewriterPrefsStore'
import { useTypewriterEditorStore } from './logic/pdfTypewriter/typewriterEditorStore'
import { usePageAttachmentsStore, writeBlockedMessage } from './logic/attachments/pageAttachmentsStore'
import { TypewriterPropertiesPanel } from './components/rightPanel/TypewriterPropertiesPanel'
import { useTypewriterPanelStore } from './logic/pdfTypewriter/typewriterPanelStore'
import { PdfTypewriterEditor } from '../../components/reader/renderers/pdf/PdfTypewriterEditor'
import type { PdfTypewriterMark } from '../../components/reader/renderers/pdf/PdfTypewriterLayer'
import { fitTypewriterBox } from '../../components/reader/renderers/pdf/typewriterBox'
import { usePdfInkPrefsStore } from './logic/pdfInk/pdfInkPrefsStore'
import { pdfDeleteFocused, pdfHasFocusedMark, pdfRedo, pdfUndo } from './logic/pdfInk/pdfUndoRouter'
import { PdfInkPanel } from './components/chrome/PdfInkPanel'
import { PdfInkQuickToolbar } from './components/chrome/PdfInkQuickToolbar'
import { MD_INSERT_CARET_COLOR } from './logic/mdHighlights/mdHighlightsStore'
import { getT, useT, useUiLanguage } from '../../i18n'
import { ReaderOpeningScreen } from '../../components/reader/ReaderOpeningScreen'

/** Stand-in row for the Inserted Text editor while the caret is only a draft (nothing saved yet). */
const PENDING_INSERT_DRAFT = {
  id: 'pending-insert',
  locatorRef: '',
  styleKind: 'insert' as const,
  colorHex: INSERT_CARET_COLOR,
  tags: [] as string[],
  createdAt: '',
  updatedAt: '',
}

/** SCR-03 — session wiring; layout/chrome live in ReaderShell (T3.2). */
export function ReaderScreen() {
  const t = useT()
  const { bookId } = useParams<{ bookId: string }>()
  const {
    setDocumentSubtitle,
    readerSearchQuery,
    setReaderSearchQuery,
    readerSearchRequestId,
    requestReaderSearch,
  } = useAppTitle()
  const { ensureTab, updateBookTitle } = useOpenReading()
  const { registerReaderChrome } = useReaderChromeMenu()
  const { prefs: globalPrefs } = useGlobalReadingPrefs()
  const { immersive, fullscreen, toggleFullscreen, exitFullscreen } =
    useImmersiveReading()
  const immersiveReveal = useImmersiveChromeReveal({ enabled: immersive })
  const globalPrefsRef = useRef(globalPrefs)
  globalPrefsRef.current = globalPrefs

  const epubApiRef = useRef<EpubRendererApi | null>(null)
  const pdfApiRef = useRef<PdfRendererApi | null>(null)
  const txtApiRef = useRef<TxtRendererApi | null>(null)
  const escapeUiRef = useRef<ReaderChromeEscapeUi>({
    isEpubSurface: false,
    isPdfSurface: false,
  })
  const highlightShortcutsRef = useRef<HighlightShortcuts>({
    undo: () => {},
    redo: () => {},
    deleteFocused: () => {},
    hasFocusedHighlight: () => false,
    cancelAnnotationTool: () => false,
  })

  const chrome = useReaderChromeUi({
    bookId,
    registerReaderChrome,
    epubApiRef,
    pdfApiRef,
    escapeUiRef,
    immersive,
  })
  const sidebarResize = useSidebarPanelResize('left')
  const snapshot = useSnapshotTool({ bookId, setToast: chrome.setToast })

  /**
   * Toolbar mode — a single value drives both groups of buttons: Hand/Select (navigation) and
   * Highlight/Underline/Strikethrough (markup). Only one can be "on" at a time, which is also the
   * correct UX here — dragging on the reading surface can either pan/select or instant-mark,
   * never both.
   */
  const [activeTool, setActiveTool] = useState<InteractionTool>('hand')
  // The Eraser's mode outlives switching tools (the arrow menu sets it; the Eraser button arms it).
  const [eraserMode, setEraserMode] = useState<EraserMode>('stroke')
  const activeToolRef = useRef(activeTool)
  activeToolRef.current = activeTool
  const activeAnnotationTool = isMarkupTool(activeTool) ? activeTool : null

  const mdApiRef = useRef<MdRendererApi | null>(null)
  // Book open + session + navigation, shared with the Mobile Reader (spec 008, FR-012c step 3).
  const { book, session, nav, isPdfSurface, isTxtSurface, isMdSurface, isTextSurface } = useReaderCore({
    bookId,
    ensureTab,
    updateBookTitle,
    setDocumentSubtitle,
    globalPrefsRef,
    epubApiRef,
    pdfApiRef,
    txtApiRef,
    mdApiRef,
    closeFloating: chrome.closeFloating,
    highlightShortcutsRef,
  })

  // Like EPUB, wait for the saved position before mounting so the PDF opens on the right page.
  const isPdfSessionLoading = isPdfSurface && book.sessionLoadStatus === 'loading'

  // TXT: the text itself comes from Main (`txt:open`, edited copy aware), not from the book bytes.
  const txt = useReaderTxt({
    bookId,
    active: isTxtSurface,
    txtApiRef,
    setToast: chrome.setToast,
    setChromeHidden: chrome.setChromeHidden,
  })
  // Markdown: read-only; the bytes come from `openBookContent` (Main enforces the size limit) and
  // are decoded here. Like TXT it scrolls as one continuous text and reports a percentage.
  const mdSource = useMemo(
    () => mdSourceFor(isMdSurface, book.bookBytes),
    [isMdSurface, book.bookBytes],
  )
  // Markdown outline: the headings the surface reports, as sidebar Contents entries (`md-heading:N`
  // = the N-th heading of the page). The active entry follows the scroll.
  /** The mark the pointer rests on (Replace shows its replacement text in a tooltip). */
  const [hoverMark, setHoverMark] = useState<{ id: string; rect: ViewportRectLike } | null>(null)
  const [mdHeadings, setMdHeadings] = useState<MdHeadingInfo[]>([])
  const [mdActiveHeading, setMdActiveHeading] = useState<number | null>(null)
  useEffect(() => {
    setMdHeadings([])
    setMdActiveHeading(null)
  }, [bookId])
  const mdToc = useMemo<EpubTocItem[]>(() => mdTocFromHeadings(mdHeadings), [mdHeadings])
  // Markdown has no Hand tool (it scrolls natively): never sit on it.
  useEffect(() => {
    if (isMdSurface) setActiveTool((tool) => (tool === 'hand' ? 'select' : tool))
  }, [isMdSurface])
  const txtReady = isTxtSurface && txt.loadStatus === 'ready'
  const txtLoadFailed = isTxtSurface && txt.loadStatus === 'error'
  // Like EPUB / PDF, wait for the saved position before mounting so the text opens where it was left.
  const isTxtLoading = isTxtSurface && !txtLoadFailed && (!txtReady || book.sessionLoadStatus === 'loading')
  const [txtPercent, setTxtPercent] = useState(0)
  useEffect(() => {
    setTxtPercent(0)
  }, [bookId])
  const txtInitialOffset = useMemo(
    () => txtInitialOffsetFor(book.resumeLocation, txt.getTextLength()),
    // The renderer reads this once, when it mounts (text and saved position are both ready then).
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
  // Markdown opens where it was left, like TXT: the saved text point, read once when it mounts.
  const mdInitialPoint = useMemo(
    () => mdInitialPointFor(book.resumeLocation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.resumeLocation, isMdSurface],
  )
  const isMdLoading = isMdSurface && book.sessionLoadStatus === 'loading'
  const txtSidebarHighlights = useMemo(() => [...txt.highlights], [txt.highlights])
  const exportAnnotatedPdf = usePdfExportStore((st) => st.exportAnnotatedPdf)
  const pendingSignedExport = usePdfExportStore((st) => st.pendingSigned)
  const confirmSignedExport = usePdfExportStore((st) => st.confirmSigned)
  const cancelSignedExport = usePdfExportStore((st) => st.cancelSigned)
  // "Export annotations (backup)…" (specs/006-annotation-import-export): EPUB / PDF / TXT / Markdown only.
  const canTransferAnnotations = book.contentStatus === 'ready' && supportsAnnotationTransfer(book.bookFormat)
  const exportAnnotations = useAnnotationTransferStore((st) => st.exportRestore)
  const startAnnotationImport = useAnnotationTransferStore((st) => st.startImport)
  const exportReadableCopy = useAnnotationTransferStore((st) => st.exportReadable)
  // After a committed import the open book shows its new annotations at once (the store only calls this on success).
  useEffect(() => {
    if (!canTransferAnnotations || !bookId) return
    return registerAnnotationReloader(bookId, createAnnotationReloader(bookId, book.bookFormat))
  }, [canTransferAnnotations, bookId, book.bookFormat])
  const pendingSignedWrite = usePdfSignedWriteStore((st) => st.pending)
  const confirmSignedWrite = usePdfSignedWriteStore((st) => st.confirm)
  const declineSignedWrite = usePdfSignedWriteStore((st) => st.decline)

  const readerCapabilities = useMemo(
    () => getReaderCapabilities(book.bookFormat),
    [book.bookFormat],
  )
  // Sidebar tabs follow the surface's capabilities (Page layout: PDF yes, EPUB no). Every entry point
  // opens tabs through `openSidebarTab`, and the shown tab is resolved, so a tab left selected by
  // another book / format can never render here.
  // Page layout thumbnails come from the open PDF document (fixed layout → real pages).
  const renderPdfThumbnail = useCallback(
    (page: number, cssWidth: number, signal: AbortSignal) =>
      pdfApiRef.current?.renderThumbnail(page, cssWidth, signal) ?? Promise.resolve(null),
    [],
  )
  const sidebarTabs = useMemo(() => sidebarTabsFor(readerCapabilities), [readerCapabilities])
  const sidebarTab = resolveSidebarTab(chrome.sidebarTab, readerCapabilities)
  const chromeOpenSidebarTab = chrome.openSidebarTab
  const openSidebarTab = useCallback(
    (tab: SidebarTab) => chromeOpenSidebarTab(resolveSidebarTab(tab, readerCapabilities)),
    [chromeOpenSidebarTab, readerCapabilities],
  )

  // "Locate file…" when the book's file was moved or deleted (verified by SHA-256 in Main).
  const relink = useBookRelink({ bookId, onRelinked: book.retryOpen })
  // Spec 017 (FR-001 / FR-002): Back while opening stops the opening at once, then leaves (nothing was read to save).
  const leaveWhileOpening = () => {
    leaveBookOpening()
    void session.leaveToLibrary()
  }
  useOpeningPositionNote(book.opening, chrome.setToast)
  // Spec 017 (US2): what the opening screen shows, and when the renderer may mount beneath it.
  const openingFailed = book.opening?.outcome === 'failed'
  const legacyOpenError = !openingFailed && (book.contentStatus === 'error' || txtLoadFailed)
  const rendererWaiting =
    book.contentStatus === 'loading' ||
    book.contentStatus === 'idle' ||
    book.isEpubSessionLoading ||
    isPdfSessionLoading ||
    isMdLoading ||
    isTxtLoading
  const rendererMountable = !openingFailed && !legacyOpenError && !rendererWaiting
  // Formats whose renderer reports its first page (the fallback canvas does not): the screen stays until then.
  const marksFirstPage = ['epub', 'pdf', 'md', 'txt'].includes(book.bookFormat ?? '')
  const showOpeningScreen =
    !rendererMountable || (marksFirstPage && book.opening?.outcome === 'pending')

  // Silent background chunking for search — starts only after the book is already on screen.
  const searchIndexing = useBookIndexing({
    bookId,
    ready: book.contentStatus === 'ready',
  })

  // Full-text search over the chunks above (FTS5 in Main); jumps through the EPUB handle.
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
    searchOpen: chrome.searchOpen,
    readerSearchQuery,
    readerSearchRequestId,
  })

  // Spec 020-6 (research R20): Read Aloud runs on whichever renderer is mounted — one ref that reads the mounted one's api.
  const readAloudSurfaceRef = useRef({ epub: false, pdf: false, txt: false, md: false })
  readAloudSurfaceRef.current = { epub: book.isEpubSurface, pdf: isPdfSurface, txt: isTxtSurface, md: isMdSurface }
  const readAloudApiRef = useMemo<MutableRefObject<ReadAloudSurfaceApi | null>>(
    () => ({
      get current() {
        const surface = readAloudSurfaceRef.current
        if (surface.epub) return epubApiRef.current
        if (surface.pdf) return pdfApiRef.current
        if (surface.txt) return txtApiRef.current
        if (surface.md) return mdApiRef.current
        return null
      },
      set current(_api) {
        /* read-only view of the mounted renderer's ref */
      },
    }),
    [],
  )
  const readAloud = useReadAloud({
    bookId,
    readAloudAvailable: readerCapabilities.has('readAloud'),
    readAloudApiRef,
    text: isTxtSurface ? txt.text : undefined,
    setToast: chrome.setToast,
  })
  const audioButtonRef = useRef<HTMLButtonElement>(null)

  // Translate: a mode layered on Select (text must be selectable) — every finished selection
  // opens the popover. The selection context menu's "Translate" opens the same popover in any mode.
  const translation = useReaderTranslation({ bookId, setToast: chrome.setToast })
  const translateModeRef = useRef(translation.mode)
  translateModeRef.current = translation.mode
  // The Pen exists on the PDF surface only: another book (or format) leaves it.
  useEffect(() => {
    if (!isPdfSurface && (activeTool === 'pen' || activeTool === 'eraser' || activeTool === 'shape' || activeTool === 'typewriter' || activeTool === 'fileAttachment')) setActiveTool('select')
  }, [isPdfSurface, activeTool])
  const selectTool = (tool: InteractionTool | ((current: InteractionTool) => InteractionTool)) => {
    if (translateModeRef.current) translation.setMode(false)
    setActiveTool(tool)
  }

  const zoom = useReaderZoomControls({
    bookId,
    activeToolRef,
  })
  const setZoomThen = zoom.setZoomThen
  const zoomViewportRef = zoom.zoomViewportRef

  /**
   * PDF Fit page: measure the page being read from the document, zoom so that page fills the reading
   * area (width and height), then scroll it to the top of the view and centre it horizontally.
   */
  const pdfView = usePdfViewStore()
  const fitPdfPageRef = useRef<() => Promise<void>>(async () => {})
  const changePdfPagesPerView = useCallback((count: 1 | 2 | 3) => {
    usePdfViewStore.getState().setPagesPerView(count)
    // The page block just got wider / narrower: refit once the new layout is in place.
    requestAnimationFrame(() => void fitPdfPageRef.current())
  }, [])
  const fitPdfPage = useCallback(async () => {
    const api = pdfApiRef.current
    const viewport = zoomViewportRef.current?.getElement()
    if (!api || !viewport) return
    const page = api.getNavState().pageCurrent
    const single = await api.measurePage(page)
    // Several pages side by side fit as one wide block (pages + the gaps between them).
    const perView = usePdfViewStore.getState().pagesPerView
    const size = single
      ? { width: single.width * perView + (perView - 1) * PAGE_GAP_PX, height: single.height }
      : null
    const next = size ? pdfFitPageZoom(size, viewport.clientWidth, viewport.clientHeight) : null
    if (next === null) return
    setZoomThen(next, () => {
      api.goToPage(page)
      viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2)
    })
  }, [setZoomThen, zoomViewportRef])
  fitPdfPageRef.current = fitPdfPage

  // Immersive: tools/footer stay hidden unless an edge reveal is active. Left sidebar is disabled in fullscreen.
  const toolsHidden = immersive
    ? !immersiveReveal.reveal.top
    : chrome.chromeHidden
  const footerImmersiveHidden = immersive && !immersiveReveal.reveal.bottom
  // Spec 018 (FR-024): the audiobook mini player sits just above this footer (at the bottom edge while it is hidden).
  const miniPlayerHeight = useMiniPlayerUiStore(miniPlayerReservedHeight)
  const setMiniPlayerOffset = useMiniPlayerUiStore((s) => s.setReaderBottomOffset)
  useEffect(() => {
    setMiniPlayerOffset(footerImmersiveHidden ? 0 : READER_FOOTER_HEIGHT_PX)
  }, [footerImmersiveHidden, setMiniPlayerOffset])
  useEffect(() => () => setMiniPlayerOffset(null), [setMiniPlayerOffset])
  const contentInsetLeft = immersive
    ? 0
    : sidebarContentInsetLeft(chrome.sidebarOpen, sidebarResize.panelWidth)
  const rightPanel = useRightPanelStore((s) => s.panel)
  const closeRightPanelRaw = useRightPanelStore((s) => s.close)
  const openRightPanel = useRightPanelStore((s) => s.open)
  const rightSidebarDocked = useRightSidebarDocked()
  const contentInsetRight = immersive
    ? 0
    : rightSidebarContentInset(rightPanel !== null, rightSidebarDocked)

  // The Reader's demo content (no real book open) only; a real book is never named from it (spec 019 FR-018).
  const chapter = FAKE_CHAPTERS[nav.chapterIndex] ?? FAKE_CHAPTERS[0]
  const pdfPageCurrent = nav.pdfNav?.pageCurrent ?? 0
  const pdfPageTotal = nav.pdfNav?.pageTotal ?? 0
  // Spine hrefs are fixed for a book's lifetime; read once its contents are known.
  const epubSpineHrefs = useMemo(
    () => (book.isEpubSurface ? (epubApiRef.current?.getSpineHrefs() ?? []) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book.isEpubSurface, nav.epubToc],
  )
  // New bookmarks are labelled with the book's own chapter name, else the place (spec 019 Story 6, FR-019).
  const chapterName = currentChapterName({
    format: book.isEpubSurface ? 'epub' : isPdfSurface ? 'pdf' : isMdSurface ? 'md' : null,
    epubToc: nav.epubToc,
    epubSpineHrefs,
    epubSpineIndex: nav.epubNav ? nav.epubNav.spineIndex : null,
    pdfToc: nav.pdfToc,
    pdfPage: pdfPageCurrent,
    mdHeadings,
    mdActiveHeading,
  })
  // Spec 020-5: Word count's "this chapter" (EPUB spine section, PDF outline entry or page, Markdown heading section).
  const pdfOutlineStarts = useMemo(() => pdfContentsEntries(nav.pdfToc).map((entry) => entry.order), [nav.pdfToc])
  const wordCountRange = useMemo(
    () =>
      chapterRangeFor({
        format: book.isEpubSurface ? 'epub' : isPdfSurface ? 'pdf' : isMdSurface ? 'md' : null,
        epubSpineIndex: nav.epubNav ? nav.epubNav.spineIndex : null,
        pdfPage: pdfPageCurrent > 0 ? pdfPageCurrent - 1 : null,
        pdfPageCount: pdfPageTotal,
        pdfOutlineStarts,
        mdActiveHeading,
        label: chapterName ?? (isPdfSurface && pdfPageCurrent > 0 ? t('reader.logic.page', { page: pdfPageCurrent }) : ''),
      }),
    [book.isEpubSurface, isPdfSurface, isMdSurface, nav.epubNav, pdfPageCurrent, pdfPageTotal, pdfOutlineStarts, mdActiveHeading, chapterName, t],
  )
  const wordCount = useWordCount({ bookId, open: chrome.wordCountOpen, range: wordCountRange })
  const chapterLabel =
    chapterName ??
    (isPdfSurface
      ? t('reader.logic.page', { page: pdfPageCurrent })
      : isTextSurface
        ? `${txtPercent}%`
        : book.isEpubSurface
          ? `${Math.round((nav.epubNav?.progress ?? 0) * 100)}%`
          : chapter.title)
  // PDF: real page numbers. EPUB: reference pages / spine sections. Otherwise the placeholder.
  // TXT is one continuous text: a single "section", progress is the share scrolled.
  const pageCurrent = book.isEpubSurface
    ? (nav.epubNav?.pageCurrent ?? 0)
    : isPdfSurface
      ? pdfPageCurrent
      : isTextSurface
        ? 1
        : nav.chapterIndex + 1
  const pageTotal = book.isEpubSurface
    ? (nav.epubNav?.pageTotal ?? 0)
    : isPdfSurface
      ? pdfPageTotal
      : isTextSurface
        ? 1
        : FAKE_CHAPTERS.length
  const pageCountReady = book.isEpubSurface
    ? Boolean(nav.epubNav?.pageCountReady)
    : isPdfSurface
      ? pdfPageTotal > 0
      : true
  const sectionCurrent = book.isEpubSurface
    ? (nav.epubNav?.spineLength
        ? nav.epubNav.spineIndex + 1
        : 0)
    : isPdfSurface
      ? pdfPageCurrent
      : isTextSurface
        ? 1
        : nav.chapterIndex + 1
  const sectionTotal = book.isEpubSurface
    ? (nav.epubNav?.spineLength ?? 0)
    : isPdfSurface
      ? pdfPageTotal
      : isTextSurface
        ? 1
        : FAKE_CHAPTERS.length
  const sectionLabels = useMemo(
    () =>
      book.isEpubSurface
        ? nav.epubSections
        : isPdfSurface
          ? Array.from({ length: pdfPageTotal }, (_, i) => t('reader.logic.page', { page: i + 1 }))
          : isTextSurface
            ? [t('reader.logic.text')]
            : FAKE_CHAPTERS.map((c) => c.title),
    [book.isEpubSurface, isPdfSurface, isTextSurface, nav.epubSections, pdfPageTotal, t],
  )
  const progress = book.isEpubSurface
    ? (nav.epubNav?.progress ?? 0)
    : isPdfSurface && pdfPageTotal > 0
      ? pdfPageCurrent / pdfPageTotal
      : isTextSurface
        ? txtPercent / 100
        : 0
  const effectiveMargin = book.prefs.marginEnabled ? book.prefs.margin : 'off'

  // Bookmarks + EPUB / PDF-text / Markdown highlights, shared with the Mobile Reader (spec 008, FR-012c step 4).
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
    setToast: chrome.setToast,
    setChromeHidden: chrome.setChromeHidden,
    activeAnnotationTool,
  })

  // Reader dialogs without `aria-modal` (so the bridge's DOM guard can't see them) still block the
  // reading shortcuts behind them.
  const readerDialogOpen = chrome.bookInfoOpen || chrome.signOpen || chrome.trashOpen
  const shortcutsEnabled = book.contentStatus === 'ready' && !readerDialogOpen
  useReaderShortcuts({
    enabled: shortcutsEnabled,
    immersive,
    isEpubSurface: book.isEpubSurface,
    epubApiRef,
    isPdfSurface,
    pdfApiRef,
    switchPage: nav.switchPage,
    goToStart: nav.goToStart,
    goToEnd: nav.goToEnd,
    toggleBookmark: bookmarks.toggleBookmark,
    searchOpen: chrome.searchOpen,
    sidebarOpen: chrome.sidebarOpen,
    sidebarTab,
    openSidebarTab,
    toggleSidebar: chrome.toggleSidebar,
    setToast: chrome.setToast,
  })

  // PDF: right-click inside a text-layer selection → the same menu as EPUB (see
  // docs/implementation_plan/pdf_selection_context_menu.md); its markup actions create PDF text
  // annotations (docs/implementation_plan/pdf_text_annotations.md).
  const pdfSelectionMenu = usePdfSelectionMenu({
    bookId,
    isPdfSurface,
    getScrollRoot: () => zoom.zoomViewportRef.current?.getElement() ?? null,
    zoom: zoom.viewZoom,
  })

  // PDF freehand Ink (strokes are their own `notes` type; the Pen tool lives in the toolbar's Annotation group).
  const pdfInk = useReaderPdfInk({ bookId, isPdfSurface, setToast: chrome.setToast })
  // Graphic objects inside the PDF that other readers made (shapes, lines, text boxes): edits are written into the file.
  const pdfGraphics = useReaderPdfGraphics({ bookId, isPdfSurface, setToast: chrome.setToast, refreshFile: () => void book.refreshBookBytes() })
  const selectedInkStroke = useMemo(() => pdfInk.strokes.find((m) => m.id === pdfInk.selectedId) ?? null, [pdfInk.strokes, pdfInk.selectedId])
  const inkTool = usePdfInkPrefsStore((s) => s.tool)
  const inkStyles = usePdfInkPrefsStore((s) => s.styles)
  const inkPen = useMemo(() => ({ penStyle: inkTool, ...inkStyles[inkTool] }), [inkTool, inkStyles])
  /** The open surface's annotation store: drives the shared popups, sidebar actions and shortcuts. */
  /** Right-click inside a Markdown text selection: the same menu as the other formats. */
  const [mdSelectionMenu, setMdSelectionMenu] = useState<{ selection: MdSelectionInfo; point: { x: number; y: number } } | null>(null)
  const markup = isPdfSurface
    ? pdfHighlights
    : isMdSurface
      ? mdHighlights
      : isTxtSurface
        ? txt.markup
        : highlights
  /** PDF marks as painted: the saved annotations plus the caret still being placed (Inserted Text). */
  const pdfTextHighlights = useMemo(
    () => pdfHighlights.highlights.filter((h) => !isShapeStyleKind(h.styleKind) && h.styleKind !== 'typewriter' && h.styleKind !== 'attachment'),
    [pdfHighlights.highlights],
  )
  // File attachments on the pages, drawn as icons by their own layer (specs/007): the rows Readmate placed (style
  // kind `attachment`) and, open / save only, the ones other readers made.
  const foreignPageAttachments = usePageAttachmentsStore((s) => s.foreign)
  const selectedAttachmentId = usePageAttachmentsStore((s) => s.selectedId)
  const movingAttachment = usePageAttachmentsStore((s) => s.moving)
  const attachmentWriteBlocked = usePageAttachmentsStore((s) => s.writeBlocked)
  const uiLanguage = useUiLanguage()
  const pdfAttachmentPins = useMemo(
    () => [
      ...pdfHighlights.highlights.flatMap((h): PdfAttachmentPin[] => {
        const stored = h.rects[0]
        if (h.styleKind !== 'attachment' || !h.attachment || !stored) return []
        // While a move is written the icon waits, dimmed, at the target spot; the answer puts it where the file has it.
        const pending = movingAttachment?.id === h.id
        const box = pending ? movingAttachment.box : { x: stored.x, y: stored.y, width: stored.width, height: stored.height }
        return [{ id: h.id, pageIndex: h.page - 1, box, name: h.attachment.name, sizeBytes: h.attachment.sizeBytes, editable: true, pending }]
      }),
      ...foreignPageAttachments.map((a): PdfAttachmentPin => ({ id: a.attachmentId, pageIndex: a.pageIndex, box: a.rect, name: a.name, sizeBytes: a.sizeBytes, editable: false })),
    ],
    [pdfHighlights.highlights, foreignPageAttachments, movingAttachment],
  )
  // The Notes list: other readers' attachments are read-only entries next to the rows (no colour, no delete).
  const pdfSidebarHighlights = useMemo(
    () =>
      foreignPageAttachments.length === 0
        ? pdfHighlights.highlights
        : [
            ...pdfHighlights.highlights,
            ...foreignPageAttachments.map((a) => ({
              id: a.attachmentId,
              locatorRef: '',
              styleKind: 'attachment' as const,
              colorHex: '',
              tags: [],
              createdAt: '',
              updatedAt: '',
              chapterIndex: a.pageIndex,
              attachment: { name: a.name, sizeBytes: a.sizeBytes },
              readOnly: true,
            })),
          ],
    [pdfHighlights.highlights, foreignPageAttachments],
  )
  const pdfMarks = useMemo(
    () =>
      pdfHighlights.pendingInsert
        ? [
            ...pdfTextHighlights,
            {
              id: PENDING_INSERT_DRAFT.id,
              styleKind: 'insert' as const,
              colorHex: INSERT_CARET_COLOR,
              rects: [pdfHighlights.pendingInsert.rect],
              caret: true,
            },
          ]
        : pdfTextHighlights,
    [pdfTextHighlights, pdfHighlights.pendingInsert],
  )
  // Shape annotations: rows of the same list / history / table as every annotation, painted and selected by their own layer
  // (so a shape's box never swallows a click meant for the text under it). The focused row is the selected shape.
  const pdfShapes = useMemo(
    () =>
      pdfHighlights.highlights.flatMap((h): PdfShapeMark[] => {
        const rect = h.rects[0]
        if (!isShapeStyleKind(h.styleKind) || !h.shape || !rect) return []
        return [{ id: h.id, kind: h.styleKind, pageIndex: h.page - 1, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, shape: h.shape, colorHex: h.colorHex }]
      }),
    [pdfHighlights.highlights],
  )
  const selectedShapeId = pdfShapes.some((s) => s.id === pdfHighlights.focusedHighlightId) ? pdfHighlights.focusedHighlightId : null
  const shapePrefs = {
    kind: usePdfShapePrefsStore((s) => s.kind),
    colorHex: usePdfShapePrefsStore((s) => s.colorHex),
    width: usePdfShapePrefsStore((s) => s.width),
    opacity: usePdfShapePrefsStore((s) => s.opacity),
  }
  // Typewriter notes: rows of the same list / history / table, painted by their own layer.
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
  const closeRightPanel = () => {
    // Closing the Typewriter panel commits an open edit first (nothing typed is lost).
    if (rightPanel === 'typewriter' && useTypewriterEditorStore.getState().session) commitTypewriterRef.current()
    closeRightPanelRaw()
  }
  const typewriterStore = useTypewriterEditorStore
  /** Save the note being typed (blank text is discarded); a text that cannot fit the page keeps the editor open. */
  const commitTypewriter = () => {
    const s = typewriterStore.getState().session
    if (!s) return
    if (s.text.trim().length === 0) {
      typewriterStore.getState().end()
      // Clearing all the text of a saved note removes the note (one undo step restores it).
      if (s.editingId) pdfHighlights.deleteHighlight(s.editingId)
      return
    }
    const box = fitTypewriterBox(s.doc, s.text, s.box, s.heightRatio)
    if (!box) {
      chrome.setToast(getT()('reader.pdf.toast.doesNotFit'))
      return
    }
    typewriterStore.getState().end()
    if (s.editingId) {
      const before = pdfTypewriters.find((m) => m.id === s.editingId)
      const unchanged = before && before.text === s.text && JSON.stringify(before.doc) === JSON.stringify(s.doc) && JSON.stringify(before.box) === JSON.stringify(box)
      if (!unchanged) pdfHighlights.updateTypewriter(s.editingId, { box, text: s.text, doc: s.doc })
      return
    }
    pdfHighlights.createTypewriter({ pageIndex: s.pageIndex, box, text: s.text, doc: s.doc })
  }
  /** Move / resize release: the box grows to the text; one that cannot fit the page is refused and the note stays as it was. */
  const moveTypewriter = (id: string, box: { x: number; y: number; width: number; height: number }, heightRatio: number) => {
    const mark = pdfTypewriters.find((m) => m.id === id)
    if (!mark) return
    const fit = fitTypewriterBox(mark.doc, mark.text, box, heightRatio)
    if (!fit) {
      chrome.setToast(getT()('reader.pdf.toast.doesNotFit'))
      return
    }
    pdfHighlights.updateTypewriter(id, { box: fit, text: mark.text, doc: mark.doc })
  }
  /** Edit a saved note in place (an open edit of another note is committed first). */
  const editTypewriter = (id: string, heightRatio: number) => {
    const mark = pdfTypewriters.find((m) => m.id === id)
    if (!mark) return
    const open = typewriterStore.getState().session
    if (open?.editingId === id) return // already editing it (a double-click fires the edit twice)
    if (open) commitTypewriterRef.current()
    typewriterStore.getState().beginEdit({ id, pageIndex: mark.pageIndex, box: mark.box, heightRatio, text: mark.text, doc: mark.doc })
  }
  /** Format the whole selected note (not being edited): the box grows to the re-laid-out text, or the change is refused. */
  const formatSelectedTypewriter = (id: string, change: Parameters<typeof pdfHighlights.formatTypewriter>[1]) => {
    const mark = pdfTypewriters.find((m) => m.id === id)
    const page = mark ? document.querySelector<HTMLElement>(`[data-page-number="${mark.pageIndex + 1}"]`) : null
    const rect = page?.getBoundingClientRect()
    if (!mark || !rect || rect.width <= 0) return
    const heightRatio = rect.height / rect.width
    pdfHighlights.formatTypewriter(id, change, (doc, text, box) => fitTypewriterBox(doc, text, box, heightRatio))
  }
  const editTypewriterById = (id: string) => {
    const mark = pdfTypewriters.find((m) => m.id === id)
    const page = mark ? document.querySelector<HTMLElement>(`[data-page-number="${mark.pageIndex + 1}"]`) : null
    const rect = page?.getBoundingClientRect()
    if (mark && rect && rect.width > 0) editTypewriter(id, rect.height / rect.width)
  }
  /** Right-click on a note / its Properties button: select it and show its own values in the sidebar. */
  const showTypewriterProperties = (id: string) => {
    if (typewriterStore.getState().session?.editingId !== id) commitTypewriterRef.current()
    pdfHighlights.focusHighlight(id)
    useTypewriterPanelStore.getState().showNote(id)
    openRightPanel('typewriter')
  }
  const commitTypewriterRef = useRef(commitTypewriter)
  commitTypewriterRef.current = commitTypewriter
  // Switching tool, closing the book or quitting the screen commits what was typed.
  useEffect(() => {
    if (typewriterStore.getState().session) commitTypewriterRef.current()
  }, [activeTool, typewriterStore])
  const selectedTypewriterId = pdfTypewriters.some((m) => m.id === pdfHighlights.focusedHighlightId) ? pdfHighlights.focusedHighlightId : null
  // The open panel follows the selection: another note refreshes it, no selection returns to the defaults.
  const lastSelectedTypewriterRef = useRef<string | null>(selectedTypewriterId)
  useEffect(() => {
    if (lastSelectedTypewriterRef.current === selectedTypewriterId) return
    lastSelectedTypewriterRef.current = selectedTypewriterId
    if (rightPanel !== 'typewriter') return
    const panel = useTypewriterPanelStore.getState()
    if (selectedTypewriterId) panel.showNote(selectedTypewriterId)
    else panel.showDefaults()
  }, [selectedTypewriterId, rightPanel])
  // Opening the panel narrows the page: bring the selected note back into view if it is now covered.
  useEffect(() => {
    if (rightPanel !== 'typewriter' || !selectedTypewriterId) return
    const t = window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-tw-note="${selectedTypewriterId}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }, 350)
    return () => window.clearTimeout(t)
  }, [rightPanel, selectedTypewriterId])
  // Enter / F2 edit the selected note; Escape (outside the editor) deselects it. Delete is the shared deleteFocused.
  useEffect(() => {
    if (!selectedTypewriterId) return
    const onKey = (event: KeyboardEvent) => {
      if (typewriterStore.getState().session) return
      const el = event.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (event.key !== 'Enter' && event.key !== 'F2') return
      const mark = pdfTypewriters.find((m) => m.id === selectedTypewriterId)
      const page = mark ? document.querySelector<HTMLElement>(`[data-page-number="${mark.pageIndex + 1}"]`) : null
      const rect = page?.getBoundingClientRect()
      if (!mark || !rect || rect.width <= 0) return
      event.preventDefault()
      editTypewriter(mark.id, rect.height / rect.width)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => () => commitTypewriterRef.current(), [])
  /** Inserted Text being placed: PDF or Markdown (the caret exists, the annotation does not yet). */
  const pendingInsert = isPdfSurface && pdfHighlights.pendingInsert
    ? { anchor: pdfHighlights.pendingInsert.anchor, commit: pdfHighlights.commitInsert, cancel: pdfHighlights.cancelInsert }
    : isMdSurface && mdHighlights.pendingInsert
      ? { anchor: mdHighlights.pendingInsert.anchor, commit: mdHighlights.commitInsert, cancel: mdHighlights.cancelInsert }
      : null
  const hoverReplace =
    hoverMark && !markup.activeHighlight
      ? (markup.highlights.find((h) => h.id === hoverMark.id && (h.styleKind === 'replace' || h.styleKind === 'insert') && h.note?.trim()) ?? null)
      : null
  /** Two-way sync conflict banner for a PDF annotation's popup (undefined when there is none). */
  const conflictBannerFor = (id: string) => {
    const conflict = isPdfSurface ? pdfHighlights.conflicts[id] : undefined
    return conflict ? (
      <SyncConflictBanner
        kind={conflict.kind}
        onKeepReadmate={() => void pdfHighlights.resolveConflict(id, 'keep-readmate')}
        onUsePdf={() => void pdfHighlights.resolveConflict(id, 'use-pdf')}
      />
    ) : undefined
  }

  /** TXT selection menu → mark that selection (`textbox` = a note, its popup opens at the click). */
  function markTxtSelection(styleKind: 'highlight' | 'underline' | 'strikethrough' | 'squiggly' | 'replace' | 'insert' | 'textbox') {
    const menu = txt.selectionMenu
    if (!menu) return
    txt.createFromSelection(menu.selection, styleKind, new DOMRect(menu.point.x, menu.point.y, 0, 0))
  }

  /** PDF selection menu → mark that selection (`textbox` = a note, its popup opens at the click). */
  function markPdfSelection(styleKind: 'highlight' | 'underline' | 'strikethrough' | 'squiggly' | 'replace' | 'insert' | 'textbox') {
    const menu = pdfSelectionMenu.menu
    if (!menu) return
    pdfHighlights.createFromSelection(menu.selection, styleKind, new DOMRect(menu.point.x, menu.point.y, 0, 0))
  }

  /** Markdown selection menu → mark that selection (`textbox` = a note, its popup opens at the click). */
  function markMdSelection(styleKind: 'highlight' | 'underline' | 'strikethrough' | 'squiggly' | 'replace' | 'insert' | 'textbox') {
    const menu = mdSelectionMenu
    if (!menu) return
    setMdSelectionMenu(null)
    mdHighlights.createFromSelection(menu.selection, styleKind, new DOMRect(menu.point.x, menu.point.y, 0, 0))
  }

  highlightShortcutsRef.current = {
    // A PDF has two histories (text markup and Ink strokes): the newest edit is undone first.
    undo: isPdfSurface ? pdfUndo : markup.undo,
    redo: isPdfSurface ? pdfRedo : markup.redo,
    deleteFocused: isPdfSurface ? pdfDeleteFocused : markup.deleteFocused,
    hasFocusedHighlight: isPdfSurface ? pdfHasFocusedMark : markup.hasFocusedHighlight,
    // Escape while Highlight/Underline/Strikethrough is armed: drop back to Select instead of
    // leaving the reader (matches Foxit/Adobe — Escape backs a modal tool out one level at a time).
    cancelAnnotationTool: () => {
      if (translateModeRef.current) {
        translation.setMode(false)
        return true
      }
      if (!isMarkupTool(activeToolRef.current) && activeToolRef.current !== 'typewriter' && activeToolRef.current !== 'fileAttachment' && activeToolRef.current !== 'pen' && activeToolRef.current !== 'eraser' && activeToolRef.current !== 'shape') return false
      setActiveTool('select')
      return true
    },
  }

  escapeUiRef.current = {
    isEpubSurface: book.isEpubSurface,
    isPdfSurface,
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
    [
      book.prefs.fontSize,
      book.prefs.lineHeight,
      book.prefs.fontWeight,
      book.prefs.fontFamily,
      book.prefs.textAlign,
    ],
  )

  const themeShell = 'bg-lib-bg-deep text-lib-text [--reader-text:var(--lib-text)]'

  function copyHighlightText(text: string | undefined) {
    if (!text) return
    void navigator.clipboard.writeText(text)
    chrome.setToast(getT()('reader.logic.toast.copied'))
  }

  /** Toolbar state per tool — which tools exist for this book comes from `readerCapabilities`. */
  const toolStates: ToolStates = {
    hand: { active: activeTool === 'hand' },
    // Translate rides on Select (text must be selectable), so Select isn't shown pressed meanwhile.
    select: { active: activeTool === 'select' && !translation.mode },
    // TXT: the text box is editable whenever no markup tool is armed.
    edit: { active: !isMarkupTool(activeTool) },
    search: { active: chrome.searchOpen },
    speech: { active: readAloud.active, expanded: readAloud.menuOpen },
    translate: { active: translation.mode },
    highlight: { active: activeTool === 'highlight' },
    underline: { active: activeTool === 'underline' },
    squiggly: { active: activeTool === 'squiggly' },
    strikethrough: { active: activeTool === 'strikethrough' },
    replace: { active: activeTool === 'replace' },
    insert: { active: activeTool === 'insert' },
    pen: { active: activeTool === 'pen' },
    shape: { active: activeTool === 'shape' },
    typewriter: { active: activeTool === 'typewriter' },
    // Disabled with the reason when the open PDF is known to be unwritable (FR-012); a signed PDF stays usable (it asks).
    fileAttachment: attachmentWriteBlocked
      ? { active: false, disabled: true, reason: writeBlockedMessage(attachmentWriteBlocked, uiLanguage) }
      : { active: activeTool === 'fileAttachment' },
    eraser: { active: activeTool === 'eraser' },
    snapshot: { active: snapshot.active },
    settings: { active: chrome.settingsOpen, expanded: chrome.settingsOpen },
  }

  function handleTool(tool: ToolId) {
    switch (tool) {
      case 'hand':
      case 'select':
        selectTool(tool)
        return
      case 'edit':
        selectTool('select')
        return
      case 'search':
        chrome.toggleSearch()
        return
      case 'speech':
        if (readAloud.menuOpen) {
          readAloud.closeMenu()
        } else {
          chrome.closeFloating()
          readAloud.openMenu()
        }
        return
      case 'translate':
        if (translation.mode) {
          translation.setMode(false)
        } else {
          chrome.closeFloating()
          highlights.dismissAnnotationUi()
          setActiveTool('select')
          translation.setMode(true)
          chrome.setToast(getT()('reader.logic.toast.translateHint'))
        }
        return
      case 'highlight':
      case 'underline':
      case 'squiggly':
      case 'strikethrough':
      case 'replace':
      case 'insert':
      case 'typewriter':
      case 'fileAttachment':
      case 'pen':
      case 'shape':
      case 'eraser':
        // Click the armed tool again to disarm it (back to Select); otherwise arm it — sticky across
        // multiple highlights/underlines/strikethroughs until toggled off, Escape, or Hand/Select.
        selectTool((current) => (current === tool ? 'select' : tool))
        return
      case 'snapshot':
        chrome.closeFloating()
        snapshot.toggle()
        return
      case 'wordCount':
        chrome.closeFloating()
        chrome.setWordCountOpen(true)
        return
      case 'settings':
        if (toolsHidden) return
        chrome.setMoreOpen(false)
        chrome.setSettingsOpen((v) => !v)
        return
    }
  }

  return (
    <ReaderShell
      themeClassName={themeShell}
      style={readingStyle}
      chromeHidden={toolsHidden}
      contentInsetLeft={contentInsetLeft}
      contentInsetRight={contentInsetRight}
      // PDF is always one continuous scroll — reserve the footer like EPUB's scroll view, whatever
      // the book's (EPUB-only) view-mode pref says.
      contentInsetBottom={readerChromeBottomInset(
        isPdfSurface || isTextSurface ? 'scroll' : book.prefs.viewMode,
        footerImmersiveHidden,
        miniPlayerHeight,
      )}
      contentInsetResizing={sidebarResize.isResizing}
      dataAttrs={{
        'data-content-status': book.contentStatus,
        'data-content-format': book.bookFormat ?? '',
        'data-content-bytes': book.bookBytes
          ? String(book.bookBytes.byteLength)
          : '0',
        ...(immersive ? { 'data-immersive': '' } : {}),
      }}
      edges={
        <>
          {!immersive ? (
            <SidebarEdgeRail
              open={chrome.sidebarOpen}
              activeTab={sidebarTab}
              tabs={sidebarTabs}
              panelWidth={sidebarResize.panelWidth}
              isResizing={sidebarResize.isResizing}
              chromeHidden={toolsHidden}
              bookmarkActive={bookmarks.isCurrentPlaceBookmarked}
              onOpenTab={openSidebarTab}
              onToggle={chrome.toggleSidebar}
            />
          ) : null}
          {immersive ? (
            <ImmersiveExitButton onExit={exitFullscreen} />
          ) : null}
        </>
      }
      topbar={
        <ReaderTopbar
          chromeHidden={toolsHidden}
          moreOpen={chrome.moreOpen}
          onToggleMore={() => {
            if (toolsHidden) return
            chrome.setSettingsOpen(false)
            chrome.setMoreOpen((v) => !v)
          }}
          capabilities={readerCapabilities}
          toolStates={toolStates}
          onTool={handleTool}
          onToolContextMenu={(tool) => {
            // Right-click on the Typewriter tool: its defaults, without arming or disarming the tool.
            if (tool !== 'typewriter') return
            useTypewriterPanelStore.getState().showDefaults()
            openRightPanel('typewriter')
          }}
          eraserMode={eraserMode}
          onEraserMode={setEraserMode}
          audioButtonRef={audioButtonRef}
          onShare={() => {
            chrome.closeFloating()
            chrome.setToast(getT()('reader.logic.toast.shareStub'))
          }}
          onFavorites={() => {
            chrome.closeFloating()
            chrome.setToast(getT()('reader.logic.toast.favoritesStub'))
          }}
          onBookInfo={() => {
            chrome.closeFloating()
            chrome.setBookInfoOpen(true)
          }}
          onTrash={() => {
            chrome.closeFloating()
            chrome.setTrashOpen(true)
          }}
          onExportAnnotations={
            canTransferAnnotations && bookId
              ? () => {
                  chrome.closeFloating()
                  void exportAnnotations(bookId, chrome.setToast)
                }
              : undefined
          }
          onExportReadable={
            canTransferAnnotations && bookId
              ? () => {
                  chrome.closeFloating()
                  void exportReadableCopy(bookId, chrome.setToast)
                }
              : undefined
          }
          onImportAnnotations={
            canTransferAnnotations && bookId
              ? () => {
                  chrome.closeFloating()
                  void startAnnotationImport(bookId)
                }
              : undefined
          }
          onExportPdf={
            isPdfSurface && bookId
              ? () => {
                  chrome.closeFloating()
                  void exportAnnotatedPdf(bookId, chrome.setToast)
                }
              : undefined
          }
        />
      }
      footer={
        <ReaderFooter
          pageCurrent={pageCurrent}
          pageTotal={pageTotal}
          pageCountReady={pageCountReady}
          progress={progress}
          onSeekProgress={book.isEpubSurface || isPdfSurface || isTextSurface ? nav.goToProgress : undefined}
          onPreviousPage={() => nav.switchPage(false)}
          onNextPage={() => nav.switchPage(true)}
          onGoToPage={nav.goToPage}
          goToPageShortcutEnabled={shortcutsEnabled}
          onGoToPageUnavailable={(reason) =>
            chrome.setToast(
              reason === 'scroll'
                ? getT()('reader.logic.toast.goToPageScroll')
                : getT()('reader.logic.toast.goToPageNotReady'),
            )
          }
          layout={book.prefs.layout}
          // PDF has its own 1 / 2 / 3 pages-per-view toggle (below); TXT / MD have no spread.
          pagesPerView={isPdfSurface ? pdfView.pagesPerView : undefined}
          onPagesPerViewChange={isPdfSurface ? changePdfPagesPerView : undefined}
          pageControlsInScroll={isPdfSurface}
          onLayoutChange={
            isPdfSurface || isTextSurface
              ? undefined
              : (layout) => {
                  book.prefsDirtyRef.current = true
                  book.setPrefs((p) => ({ ...p, layout }))
                }
          }
          // PDF: page-turn or scroll, both with real page numbers (kept in `pdfViewStore`).
          // TXT is one continuous scroll with a progress readout instead of page numbers.
          viewMode={
            isPdfSurface
              ? pdfView.flow === 'paged'
                ? 'paginated'
                : 'scroll'
              : isTextSurface
                ? 'scroll'
                : book.prefs.viewMode
          }
          onViewModeChange={
            isTextSurface
              ? undefined
              : isPdfSurface
                ? (viewMode) => pdfView.setFlow(viewMode === 'scroll' ? 'scroll' : 'paged')
                : (viewMode) => {
                  book.prefsDirtyRef.current = true
                  book.setPrefs((p) => ({ ...p, viewMode }))
                }
          }
          zoom={zoom.viewZoom}
          onZoomChange={zoom.handleZoomChange}
          onZoomStep={zoom.handleZoomStep}
          onZoomLayoutPreset={(preset) =>
            isPdfSurface && preset === 'fit-page' ? fitPdfPage() : zoom.handleZoomLayoutPreset(preset)
          }
          onFitPage={isPdfSurface ? fitPdfPage : undefined}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
          immersiveHidden={footerImmersiveHidden}
          bookmarkActive={bookmarks.isCurrentPlaceBookmarked}
          onToggleBookmark={bookmarks.toggleBookmark}
          searchIndexing={searchIndexing}
        />
      }
      overlays={
        <>
          <SnapshotOverlay
            active={snapshot.active}
            selectionRect={snapshot.selectionRect}
            onPointerDown={snapshot.onOverlayPointerDown}
            onPointerMove={snapshot.onOverlayPointerMove}
            onPointerUp={snapshot.onOverlayPointerUp}
          />

          <ReaderSearchPanel
            open={chrome.searchOpen}
            query={readerSearchQuery}
            onQueryChange={setReaderSearchQuery}
            onSubmit={requestReaderSearch}
            onClose={() => chrome.setSearchOpen(false)}
          />

          <ReadAloudMenu
            open={readAloud.menuOpen}
            anchorRef={audioButtonRef}
            status={readAloud.status}
            rate={readAloud.rate}
            volume={readAloud.volume}
            available={readAloud.available}
            onClose={readAloud.closeMenu}
            onReadViewport={readAloud.readViewport}
            onReadFromPosition={readAloud.readFromPosition}
            onTogglePlayPause={readAloud.togglePlayPause}
            onStop={readAloud.stop}
            onRateChange={readAloud.setRate}
            onVolumeChange={readAloud.setVolume}
          />

          <TocSidebar
            bookId={bookId}
            immersive={immersive}
            open={!immersive && chrome.sidebarOpen}
            tab={sidebarTab}
            panelWidth={sidebarResize.panelWidth}
            isResizing={sidebarResize.isResizing}
            chromeHidden={toolsHidden}
            onResizePointerDown={sidebarResize.onResizePointerDown}
            chapters={book.isEpubSurface || isPdfSurface || isTextSurface ? [] : FAKE_CHAPTERS}
            chapterIndex={nav.chapterIndex}
            tocItems={
              book.isEpubSurface
                ? nav.epubToc
                : isPdfSurface
                  ? nav.pdfToc
                  : isMdSurface
                    ? mdToc
                    : undefined
            }
            activeTocHref={book.isEpubSurface ? nav.epubNav?.href : undefined}
            activeTocItemId={
              isPdfSurface
                ? (nav.pdfActiveTocId ?? null)
                : isMdSurface
                  ? mdActiveHeading === null
                    ? null
                    : `md-h-${mdActiveHeading}`
                  : undefined
            }
            onClose={() => chrome.setSidebarOpen(false)}
            onSelectChapter={nav.goChapter}
            onSelectTocItem={(item) => {
              if (item.href.startsWith(MD_HEADING_HREF)) {
                chrome.closeFloating()
                mdApiRef.current?.scrollToHeading(Number(item.href.slice(MD_HEADING_HREF.length)))
                return
              }
              nav.handleSelectTocItem(item)
            }}
            pageCurrent={sectionCurrent}
            pageTotal={sectionTotal}
            sectionLabels={sectionLabels}
            sectionNoun={isPdfSurface ? 'Page' : 'Chapter'}
            onGoToPage={nav.goToPageFromLayout}
            renderPageThumbnail={isPdfSurface ? renderPdfThumbnail : undefined}
            bookmarks={bookmarks.bookmarks}
            currentBookmarkId={bookmarks.currentBookmarkId}
            currentPlaceBookmarked={bookmarks.isCurrentPlaceBookmarked}
            onToggleBookmark={bookmarks.toggleBookmark}
            onJumpBookmark={(bookmark) => {
              void bookmarks.jumpToBookmark(bookmark)
            }}
            onDeleteBookmark={bookmarks.deleteBookmarkById}
            highlights={
              isPdfSurface
                ? pdfSidebarHighlights
                : isMdSurface
                  ? mdHighlights.highlights
                  : isTxtSurface
                    ? txtSidebarHighlights
                    : highlights.highlights
            }
            activeHighlightId={isPdfSurface ? selectedShapeId : null}
            onJumpHighlight={(highlight) => {
              if (isMdSurface) {
                const row = mdHighlights.highlights.find((h) => h.id === highlight.id)
                if (row) mdHighlights.jumpToHighlight(row)
                return
              }
              if (isTxtSurface) {
                const row = txt.highlights.find((h) => h.id === highlight.id)
                if (row) txt.jumpToHighlight(row)
                return
              }
              if (isPdfSurface) {
                const row = pdfHighlights.highlights.find((h) => h.id === highlight.id)
                if (row) pdfHighlights.jumpToHighlight(row)
                // An attachment (Readmate's or another reader's) is also selected, like a click on its icon.
                const pin = highlight.styleKind === 'attachment' ? pdfAttachmentPins.find((p) => p.id === highlight.id) : undefined
                if (pin) {
                  if (!row) pdfApiRef.current?.goToPagePoint(pin.pageIndex + 1, pin.box.y)
                  usePageAttachmentsStore.getState().select(pin.id)
                }
                return
              }
              const row = highlights.highlights.find((h) => h.id === highlight.id)
              if (row) void highlights.jumpToHighlight(row)
            }}
            onDeleteHighlight={(id) => {
              // A file attachment is deleted from the PDF, after its own confirmation (specs/007 FR-019).
              const pin = isPdfSurface ? pdfAttachmentPins.find((p) => p.id === id && p.editable) : undefined
              if (pin) usePageAttachmentsStore.getState().requestDelete(pin)
              else markup.deleteHighlight(id)
            }}
            onChangeHighlightColor={markup.updateHighlightColor}
            onChangeHighlightNote={(id, note) => markup.updateHighlightNote(id, note)}
            onCopyHighlight={(highlight) => copyHighlightText(highlight.selectionText?.highlight)}
            onAskAiHighlight={() => chrome.setToast(getT()('reader.logic.toast.aiSoon'))}
          />

          <ReaderRightSidebar
            open={!immersive && rightPanel !== null}
            title={rightPanel === 'settings' ? t('reader.sidebar.rightPanel.readingSettings') : rightPanel === 'typewriter' ? t('reader.sidebar.rightPanel.typewriter') : ''}
            onClose={closeRightPanel}
            chromeHidden={toolsHidden}
            docked={rightSidebarDocked}
          >
            {rightPanel === 'settings' ? (
              <AaSettingsPanel
                prefs={book.prefs}
                onChange={(patch) => {
                  book.prefsDirtyRef.current = true
                  book.setPrefs((p) => ({ ...p, ...patch }))
                }}
              />
            ) : null}
            {rightPanel === 'typewriter' ? (
              <div
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  // Escape in the panel hands the keyboard back to the page (the open editor, if any).
                  e.stopPropagation()
                  const editorEl = document.querySelector<HTMLElement>('[data-tw-editor] [contenteditable]')
                  if (editorEl) editorEl.focus()
                  else (document.activeElement as HTMLElement | null)?.blur()
                }}
              >
                <TypewriterPropertiesPanel marks={pdfTypewriters} onFormatNote={formatSelectedTypewriter} onEditNote={(id) => editTypewriterById(id)} />
              </div>
            ) : null}
          </ReaderRightSidebar>

          <SignInfoPanel
            open={chrome.signOpen}
            bookId={bookId}
            onClose={() => chrome.setSignOpen(false)}
          />

          <WordCountPanel
            open={chrome.wordCountOpen}
            status={wordCount.status}
            stats={wordCount.stats}
            errorMessage={wordCount.errorMessage}
            details={wordCount.details}
            indexProgress={wordCount.indexProgress}
            chapterIsPage={wordCountRange?.labelKind === 'page'}
            pageTotal={pageTotal}
            onClose={() => chrome.setWordCountOpen(false)}
          />

          <BookInfoDialog
            open={chrome.bookInfoOpen}
            bookId={bookId ?? 'unknown'}
            title={book.bookTitle}
            chapterLabel={chapterLabel}
            formatLabel={book.bookFormat?.toUpperCase() || 'EPUB'}
            coverUrl={book.coverUrl}
            onClose={() => chrome.setBookInfoOpen(false)}
          />

          <TrashConfirmDialog
            open={chrome.trashOpen}
            bookTitle={book.bookTitle}
            onCancel={() => chrome.setTrashOpen(false)}
            onConfirm={() => {
              chrome.setTrashOpen(false)
              chrome.setToast(getT()('reader.logic.toast.trashStub'))
              void session.leaveToLibrary()
            }}
          />

          <SignedPdfWriteDialog
            open={pendingSignedWrite !== null}
            action="write"
            signerName={pendingSignedWrite?.signerName}
            onCancel={() => declineSignedWrite(chrome.setToast)}
            onConfirm={() => void confirmSignedWrite(chrome.setToast)}
          />

          <ImportPreviewDialog onToast={chrome.setToast} />

          {isPdfSurface ? <PageAttachmentDialogs pins={pdfAttachmentPins} /> : null}

          <SignedPdfWriteDialog
            open={pendingSignedExport !== null}
            action="export"
            signerName={pendingSignedExport?.signerName}
            onCancel={cancelSignedExport}
            onConfirm={() => void confirmSignedExport(chrome.setToast)}
          />

          {isPdfSurface && selectedInkStroke ? (
            <PdfInkPanel
              key={selectedInkStroke.id}
              stroke={selectedInkStroke}
              onChange={(patch) => pdfInk.updateStroke(selectedInkStroke.id, patch)}
              onDeleteSelected={pdfInk.deleteSelected}
            />
          ) : null}

          {chrome.toast ? (
            <div className="pointer-events-none fixed top-6 left-1/2 z-[999] -translate-x-1/2 rounded-full border border-lib-border bg-lib-surface-strong px-[18px] py-2.5 text-[13px] font-semibold text-lib-text-strong shadow-xl">
              {chrome.toast}
            </div>
          ) : null}

          {highlights.selectionMenu ? (
            <HighlightContextMenu
              point={highlights.selectionMenu.point}
              selectedText={highlights.selectionMenu.selection.text}
              onHighlight={() =>
                highlights.createHighlight(highlights.lastUsedColorHex, 'highlight')
              }
              onUnderline={() =>
                highlights.createHighlight(highlights.lastUsedColorHex, 'underline')
              }
              onStrikethrough={() =>
                highlights.createHighlight(highlights.lastUsedColorHex, 'strikethrough')
              }
              onAddNote={() =>
                highlights.createHighlight(highlights.lastUsedColorHex, 'textbox')
              }
              onBookmarkHere={bookmarks.toggleBookmark}
              onCopy={() => copyHighlightText(highlights.selectionMenu?.selection.text)}
              onTranslate={() => {
                const menu = highlights.selectionMenu
                if (menu) translation.openForSelection(menu.selection)
              }}
              onCopyWithCitation={() => {
                const menu = highlights.selectionMenu
                if (!menu) return
                const citation = formatHighlightCitation({
                  text: menu.selection.text,
                  bookTitle: book.bookTitle,
                  author: book.author,
                  locationLabel: nav.epubNav?.label,
                })
                copyHighlightText(citation)
              }}
              onDismiss={highlights.closeSelectionMenu}
            />
          ) : null}

          {txtReady ? (
            <TxtSaveStatus
              status={txt.saveStatus}
              error={txt.saveError}
              editable={txt.editable}
              onRetry={txt.retrySave}
            />
          ) : null}

          {txt.selectionMenu ? (
            <HighlightContextMenu
              point={txt.selectionMenu.point}
              selectedText={txt.selectionMenu.selection.text}
              onHighlight={() => markTxtSelection('highlight')}
              onUnderline={() => markTxtSelection('underline')}
              onStrikethrough={() => markTxtSelection('strikethrough')}
              onAddNote={() => markTxtSelection('textbox')}
              onBookmarkHere={bookmarks.toggleBookmark}
              onCopy={() => copyHighlightText(txt.selectionMenu?.selection.text)}
              onTranslate={() => {
                const menu = txt.selectionMenu
                if (menu) translation.openForSelection({ text: menu.selection.text, lang: '' })
              }}
              onCopyWithCitation={() => {
                const menu = txt.selectionMenu
                if (!menu) return
                copyHighlightText(
                  formatHighlightCitation({
                    text: menu.selection.text,
                    bookTitle: book.bookTitle,
                    author: book.author,
                    locationLabel: undefined,
                  }),
                )
              }}
              onDismiss={txt.closeSelectionMenu}
            />
          ) : null}

          {mdSelectionMenu ? (
            <HighlightContextMenu
              point={mdSelectionMenu.point}
              selectedText={mdSelectionMenu.selection.text}
              onHighlight={() => markMdSelection('highlight')}
              onUnderline={() => markMdSelection('underline')}
              onStrikethrough={() => markMdSelection('strikethrough')}
              onAddNote={() => markMdSelection('textbox')}
              onBookmarkHere={bookmarks.toggleBookmark}
              onCopy={() => copyHighlightText(mdSelectionMenu.selection.text)}
              onTranslate={() => translation.openForSelection({ text: mdSelectionMenu.selection.text, lang: '' })}
              onCopyWithCitation={() =>
                copyHighlightText(
                  formatHighlightCitation({
                    text: mdSelectionMenu.selection.text,
                    bookTitle: book.bookTitle,
                    author: book.author,
                    locationLabel: undefined,
                  }),
                )
              }
              onDismiss={() => setMdSelectionMenu(null)}
            />
          ) : null}

          {pdfSelectionMenu.menu ? (
            <HighlightContextMenu
              point={pdfSelectionMenu.menu.point}
              selectedText={pdfSelectionMenu.menu.selection.text}
              onHighlight={() => markPdfSelection('highlight')}
              onUnderline={() => markPdfSelection('underline')}
              onStrikethrough={() => markPdfSelection('strikethrough')}
              onAddNote={() => markPdfSelection('textbox')}
              onBookmarkHere={() => {
                const menu = pdfSelectionMenu.menu
                if (menu) bookmarks.togglePdfPageBookmark(menu.selection.pageStart)
              }}
              onCopy={() => copyHighlightText(pdfSelectionMenu.menu?.selection.text)}
              onTranslate={() => {
                const menu = pdfSelectionMenu.menu
                if (menu) translation.openForSelection(menu.selection)
              }}
              onCopyWithCitation={() => {
                const menu = pdfSelectionMenu.menu
                if (!menu) return
                copyHighlightText(
                  formatHighlightCitation({
                    text: menu.selection.text,
                    bookTitle: book.bookTitle,
                    author: book.author,
                    locationLabel: pdfSelectionPageLabel(menu.selection),
                  }),
                )
              }}
              onDismiss={pdfSelectionMenu.close}
            />
          ) : null}

          {pendingInsert ? (
            // Inserted Text, not saved yet: Save with text creates the annotation, Cancel / Esc / empty
            // text leaves nothing behind.
            <NoteTextboxPopup
              anchorRect={pendingInsert.anchor}
              highlight={PENDING_INSERT_DRAFT}
              placeholder={t('reader.logic.insertPopup.placeholder')}
              ariaLabel={t('reader.logic.insertPopup.aria')}
              discardLabel={t('common.actions.cancel')}
              onSave={pendingInsert.commit}
              onDelete={pendingInsert.cancel}
              onDismiss={pendingInsert.cancel}
            />
          ) : null}

          {hoverMark && hoverReplace ? (
            <ReplacePreviewTooltip
              anchorRect={hoverMark.rect}
              original={hoverReplace.styleKind === 'replace' ? hoverReplace.selectionText?.highlight : undefined}
              replacement={hoverReplace.note!.trim()}
            />
          ) : null}

          {markup.activeHighlight?.highlight.styleKind === 'textbox' ? (
            // A textbox note's entire purpose is its text — its own dedicated popup, regardless
            // of hand/select mode (unlike highlight/underline/strikethrough below).
            <NoteTextboxPopup
              anchorRect={markup.activeHighlight.rect}
              highlight={markup.activeHighlight.highlight}
              conflict={conflictBannerFor(markup.activeHighlight.highlight.id)}
              onSave={(note) =>
                markup.updateHighlightNote(markup.activeHighlight!.highlight.id, note)
              }
              onDelete={() => markup.deleteHighlight(markup.activeHighlight!.highlight.id)}
              onDismiss={markup.closeEditPopup}
            />
          ) : null}

          {markup.activeHighlight &&
          markup.activeHighlight.highlight.styleKind !== 'textbox' &&
          activeTool === 'hand' ? (
            // Hand mode: a click on the highlight's mark in the book gets the exact same floating
            // toolbar as the "⋯" kebab on its sidebar note card (see NoteFloatingMenu) — same
            // actions, same look, regardless of where the click came from.
            <NoteFloatingMenu
              open
              anchorRect={markup.activeHighlight.rect}
              highlight={markup.activeHighlight.highlight}
              onChangeColor={(hex) =>
                markup.updateHighlightColor(markup.activeHighlight!.highlight.id, hex)
              }
              onEditNote={(note) =>
                markup.updateHighlightNote(markup.activeHighlight!.highlight.id, note)
              }
              onCopy={() =>
                copyHighlightText(markup.activeHighlight?.highlight.selectionText?.highlight)
              }
              onAskAi={() => chrome.setToast(getT()('reader.logic.toast.aiSoon'))}
              onDelete={() => markup.deleteHighlight(markup.activeHighlight!.highlight.id)}
              onDismiss={markup.closeEditPopup}
            />
          ) : null}

          {markup.activeHighlight &&
          markup.activeHighlight.highlight.styleKind !== 'textbox' &&
          activeTool !== 'hand' ? (
            <HighlightEditPopup
              anchorRect={markup.activeHighlight.rect}
              highlight={markup.activeHighlight.highlight}
              conflict={conflictBannerFor(markup.activeHighlight.highlight.id)}
              onChangeColor={(hex) =>
                markup.updateHighlightColor(markup.activeHighlight!.highlight.id, hex)
              }
              onToggleUnderline={(isUnderline) =>
                markup.updateHighlightStyleKind(
                  markup.activeHighlight!.highlight.id,
                  isUnderline ? 'underline' : 'highlight',
                )
              }
              onToggleStrikethrough={(isStrikethrough) =>
                markup.updateHighlightStyleKind(
                  markup.activeHighlight!.highlight.id,
                  isStrikethrough ? 'strikethrough' : 'highlight',
                )
              }
              onChangeNote={(note) =>
                markup.updateHighlightNote(markup.activeHighlight!.highlight.id, note)
              }
              onChangeTags={(tags) =>
                markup.updateHighlightTags(markup.activeHighlight!.highlight.id, tags)
              }
              onCopy={() =>
                copyHighlightText(markup.activeHighlight?.highlight.selectionText?.highlight)
              }
              onDelete={() => markup.deleteHighlight(markup.activeHighlight!.highlight.id)}
              onClose={markup.closeEditPopup}
            />
          ) : null}

          {translation.popoverOpen ? <TranslationPopover /> : null}

          {chrome.isChromeResizeSettling ? (
            <div
              aria-hidden
              className="pointer-events-none absolute z-[150] bg-lib-bg-deep"
              style={{
                left: contentInsetLeft,
                right: contentInsetRight,
                top: readerChromeTopInset(toolsHidden),
                bottom: 0,
              }}
            />
          ) : null}
        </>
      }
    >
      {
        // Spec 017 (US2): the one opening screen covers the renderer host until the first page is drawn; the renderer
        // mounts underneath as soon as its bytes and saved position are known.
        <ReaderOpeningScreen
          visible={showOpeningScreen}
          status={openingFailed || legacyOpenError ? 'error' : 'loading'}
          bookId={bookId ?? ''}
          title={book.bookTitle}
          coverUrl={book.coverUrl}
          opening={book.opening}
          message={legacyOpenError ? (txtLoadFailed ? txt.errorMessage : book.openErrorMessage) : null}
          onRetry={
            openingFailed
              ? () => {
                  book.retryOpen()
                  if (txtLoadFailed && bookId) txt.retryLoad(bookId)
                }
              : txtLoadFailed && bookId
                ? () => txt.retryLoad(bookId)
                : book.retryOpen
          }
          onFromBeginning={book.openFromBeginning}
          onLocate={
            openingFailed || (txtLoadFailed ? txt.errorCode : book.openErrorCode) === 'missing_file'
              ? () => {
                  void relink.locateFile()
                }
              : undefined
          }
          locating={relink.locating}
          locateMessage={relink.message}
          onBack={leaveWhileOpening}
        />
      }
      {!rendererMountable ? null : (
        // Spec 024 (FR-002): a reading surface that fails to draw is replaced by an inline box; the Reader's bars
        // (Back) stay. The session and pending edits are saved first (FR-016).
        <ErrorBoundary place="reader.surface" size="inline" onCaught={flushReaderBeforeError} resetKey={bookId}>
        <ReaderZoomViewport
          ref={zoom.zoomViewportRef}
          zoom={zoom.viewZoom}
          onZoomChange={zoom.setViewZoom}
          focusZoomEnabled={activeTool === 'hand' || isPdfSurface}
          mode={isPdfSurface ? 'native' : 'transform'}
        >
          {book.bookFormat === 'epub' && book.bookBytes ? (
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
              chromeHidden={immersive || chrome.chromeHidden}
              initialLocation={
                book.resumeLocation instanceof CfiLocation ? book.resumeLocation : undefined
              }
              onCenterTap={() => {
                chrome.handleCenterTap()
                highlights.dismissAnnotationUi()
              }}
              onSelectionContextMenu={(x, y) => highlights.openSelectionMenuAtPoint(x, y)}
              onAnnotationDragEnd={(info) => highlights.commitDraggedMark(info)}
              translateModeActive={translation.mode}
              onTranslateDragEnd={(info) => translation.openForSelection(info)}
              onHighlightContextMenu={(info) => highlights.openHighlightContextMenu(info)}
              onHighlightClick={(info) => highlights.focusHighlightFromClick(info)}
              onHighlightHover={(info) => setHoverMark(info ? { id: info.id, rect: info.rect } : null)}
              onSurfaceClick={() => {
                highlights.dismissAnnotationUi()
              }}
              interactionTool={activeTool}
              onFocusZoomWheel={zoom.handleFocusZoomWheel}
              onHandPanBy={
                zoom.viewZoom > 1.01 ? zoom.handleHandPanBy : undefined
              }
              apiRef={epubApiRef}
              onNavState={nav.setEpubNav}
              onLocationChange={session.handleEpubLocationChange}
              onToc={nav.setEpubToc}
              onSections={nav.setEpubSections}
            />
          ) : book.bookFormat === 'pdf' && book.bookBytes ? (
            <PdfRenderer
              key={bookId}
              data={book.bookBytes}
              zoom={zoom.viewZoom}
              getScrollRoot={() => zoom.zoomViewportRef.current?.getElement() ?? null}
              initialPage={
                book.resumeLocation instanceof PageRectLocation ? book.resumeLocation.page : 1
              }
              interactionTool={activeTool}
              pagesPerView={pdfView.pagesPerView}
              flow={pdfView.flow}
              onHandPanBy={zoom.handleHandPanBy}
              onCenterTap={chrome.handleCenterTap}
              onSelectionContextMenu={(selection, x, y) => {
                pdfHighlights.dismissAnnotationUi()
                pdfSelectionMenu.open(selection, x, y)
              }}
              annotations={pdfMarks}
              focusedAnnotationId={pdfHighlights.focusedHighlightId}
              onAnnotationClick={(hit) => {
                pdfSelectionMenu.close()
                pdfHighlights.openHighlight(hit.id, hit.rect)
              }}
              onAnnotationContextMenu={(hit) => {
                pdfSelectionMenu.close()
                pdfHighlights.openHighlight(hit.id, hit.rect)
              }}
              onBlankClick={pdfHighlights.dismissAnnotationUi}
              onInsertPoint={pdfHighlights.beginInsert}
              onAnnotationHover={(hit) => setHoverMark(hit ? { id: hit.id, rect: hit.rect } : null)}
              onMarkupSelection={(selection, tool) => {
                pdfSelectionMenu.close()
                pdfHighlights.commitMarkupSelection(selection, tool)
              }}
              translateModeActive={translation.mode}
              onTranslateSelection={(selection) => {
                pdfSelectionMenu.close()
                translation.openForSelection(selection)
              }}
              hiddenEmbeddedAnnotationIds={pdfHighlights.hiddenEmbeddedObjectIds}
              inkStrokes={pdfInk.strokes}
              selectedInkId={pdfInk.selectedId}
              inkPen={inkPen}
              onInkStroke={pdfInk.commitStroke}
              onInkSelect={pdfInk.select}
              onInkMove={pdfInk.moveStroke}
              onInkResize={pdfInk.resizeStroke}
              attachmentPins={pdfAttachmentPins}
              onAttachmentPlace={(pageIndex, point) => {
                if (bookId) void usePageAttachmentsStore.getState().create(bookId, pageIndex, point)
              }}
              selectedAttachmentId={selectedAttachmentId}
              onAttachmentSelect={(id) => usePageAttachmentsStore.getState().select(id)}
              onAttachmentDetails={(pin) => usePageAttachmentsStore.getState().showDetails(pin)}
              onAttachmentContextMenu={(pin, x, y) => usePageAttachmentsStore.getState().openMenu(pin, x, y)}
              onAttachmentMove={(id, box) => void usePageAttachmentsStore.getState().move(id, box)}
              typewriters={pdfTypewriters}
              typewriterEditing={typewriterSession != null}
              selectedTypewriterId={selectedTypewriterId}
              editingTypewriterId={typewriterSession?.editingId ?? null}
              onTypewriterSelect={(id) => {
                if (id) pdfHighlights.focusHighlight(id)
                else if (selectedTypewriterId) pdfHighlights.focusHighlight(null)
              }}
              onTypewriterBox={moveTypewriter}
              onTypewriterEdit={editTypewriter}
              onTypewriterDelete={pdfHighlights.deleteHighlight}
              onTypewriterProperties={showTypewriterProperties}
              onTypewriterOutside={commitTypewriter}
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
                    onCommit={commitTypewriter}
                    onRebuild={st.rebuild}
                  />
                )
              }}
              shapes={pdfShapes}
              selectedShapeId={selectedShapeId}
              onShapeSelect={(id) => {
                if (id) pdfHighlights.focusHighlight(id)
                else if (selectedShapeId) pdfHighlights.focusHighlight(null)
              }}
              shapePen={shapePrefs}
              onShapeCreate={(pageIndex, kind, geometry) => {
                pdfHighlights.createShape(pageIndex, kind, geometry, { colorHex: shapePrefs.colorHex, opacity: shapePrefs.opacity })
              }}
              onShapeResize={pdfHighlights.updateShapeGeometry}
              renderShapeToolbar={(shape) => (
                <PdfInkQuickToolbar
                  colorHex={shapeStrokeHex(shape.colorHex)}
                  // The colour edit keeps the shape's opacity (they share one #RRGGBBAA string).
                  onColor={(hex) => pdfHighlights.updateHighlightColor(shape.id, shapeColorHex(hex, shapeOpacityOf(shape.colorHex)))}
                  onDelete={() => pdfHighlights.deleteHighlight(shape.id)}
                />
              )}
              graphics={pdfGraphics.objects}
              selectedGraphicId={pdfGraphics.selectedId}
              onGraphicSelect={pdfGraphics.select}
              onGraphicResize={(id, box) => void pdfGraphics.apply(id, { kind: 'resize', box })}
              renderGraphicToolbar={(object) => (
                <PdfInkQuickToolbar
                  colorHex={object.caps.color ? (object.colorHex ?? '#000000') : undefined}
                  onColor={object.caps.color ? (colorHex) => void pdfGraphics.apply(object.objectId, { kind: 'color', colorHex }) : undefined}
                  onDelete={object.caps.delete ? pdfGraphics.deleteSelected : undefined}
                />
              )}
              renderInkToolbar={(stroke) => (
                <PdfInkQuickToolbar
                  colorHex={stroke.colorHex}
                  onColor={(colorHex) => pdfInk.updateStroke(stroke.id, { colorHex })}
                  onDelete={pdfInk.deleteSelected}
                />
              )}
              onInkErase={pdfInk.eraseStrokes}
              eraserMode={eraserMode}
              onInkPartialErase={pdfInk.applyPartialErase}
              apiRef={pdfApiRef}
              onNavState={(state) => {
                nav.setPdfNav(state)
                session.handlePdfNavState(state)
              }}
              onOutline={nav.setPdfOutline}
            />
          ) : book.bookFormat === 'md' && bookId && mdSource ? (
            <MdRenderer
              key={bookId}
              bookId={bookId}
              source={mdSource.text}
              lossy={mdSource.lossy}
              margin={effectiveMargin}
              chromeHidden={immersive || chrome.chromeHidden}
              onMarginClick={chrome.handleCenterTap}
              onProgress={(fraction) => setTxtPercent(Math.round(fraction * 100))}
              initialPoint={mdInitialPoint}
              onLocation={session.handleMdLocation}
              onHeadings={setMdHeadings}
              onActiveHeading={setMdActiveHeading}
              onAnchorNotFound={() => chrome.setToast(getT()('reader.logic.toast.sectionNotFound'))}
              onOpenExternal={(url) => {
                void appApi.openExternalLink(url).then((result) => {
                  if (!result.ok) chrome.setToast(getT()('reader.logic.toast.linkFailed'))
                })
              }}
              annotations={mdHighlights.highlights}
              draftCaret={
                mdHighlights.pendingInsert
                  ? { point: mdHighlights.pendingInsert.point, colorHex: MD_INSERT_CARET_COLOR }
                  : null
              }
              focusedAnnotationId={mdHighlights.focusedHighlightId}
              markupTool={activeAnnotationTool}
              onMarkupSelection={(selection, tool) => {
                setMdSelectionMenu(null)
                mdHighlights.commitMarkupSelection(selection, tool)
              }}
              translateModeActive={translation.mode}
              onTranslateSelection={(selection) => {
                setMdSelectionMenu(null)
                translation.openForSelection({ text: selection.text, lang: '' })
              }}
              onInsertPoint={(info) => {
                setMdSelectionMenu(null)
                mdHighlights.beginInsert(info)
              }}
              onSelectionContextMenu={(selection, x, y) => {
                mdHighlights.dismissAnnotationUi()
                setMdSelectionMenu({ selection, point: { x, y } })
              }}
              onAnnotationClick={(hit) => {
                setMdSelectionMenu(null)
                mdHighlights.openHighlight(hit.id, hit.rect)
              }}
              onAnnotationContextMenu={(hit) => {
                setMdSelectionMenu(null)
                mdHighlights.openHighlight(hit.id, hit.rect)
              }}
              onAnnotationHover={(hit) => setHoverMark(hit ? { id: hit.id, rect: hit.rect } : null)}
              onBlankClick={() => {
                setMdSelectionMenu(null)
                mdHighlights.dismissAnnotationUi()
              }}
              onScrolled={() => setMdSelectionMenu(null)}
              apiRef={mdApiRef}
            />
          ) : book.bookFormat === 'txt' ? (
            <TxtRenderer
              key={bookId}
              text={txt.text}
              highlights={txt.highlights}
              focusedHighlightId={txt.focusedHighlightId}
              editable={txt.editable}
              markupTool={activeAnnotationTool}
              margin={effectiveMargin}
              chromeHidden={immersive || chrome.chromeHidden}
              initialOffset={txtInitialOffset}
              caretRequest={txt.caretRequest}
              onEdit={txt.applyEdit}
              onUndo={txt.undo}
              onRedo={txt.redo}
              onSaveShortcut={txt.saveNow}
              onSelectionContextMenu={(selection, x, y) => {
                txt.dismissAnnotationUi()
                txt.openSelectionMenu(selection, x, y)
              }}
              onMarkupSelection={(selection, tool) => {
                txt.closeSelectionMenu()
                txt.commitMarkupSelection(selection, tool)
              }}
              translateModeActive={translation.mode}
              onTranslateSelection={(selection) => {
                txt.closeSelectionMenu()
                translation.openForSelection({ text: selection.text, lang: '' })
              }}
              onHighlightClick={(hit) => {
                txt.closeSelectionMenu()
                txt.openHighlight(hit.id, hit.box)
              }}
              onHighlightContextMenu={(hit) => {
                txt.closeSelectionMenu()
                txt.openHighlight(hit.id, hit.box)
              }}
              onReplaceHover={(hit) => setHoverMark(hit ? { id: hit.id, rect: hit.box } : null)}
              onBlankClick={() => {
                txt.closeSelectionMenu()
                txt.dismissAnnotationUi()
              }}
              onMarginClick={chrome.handleCenterTap}
              onScrolled={txt.closeSelectionMenu}
              onLocation={(offset) => {
                const length = txt.getTextLength()
                if (length === 0) return
                setTxtPercent(Math.round((txtApiRef.current?.getProgress() ?? 0) * 100))
                txt.setReadingOffset(offset)
                session.handleTxtLocation(offset, length)
              }}
              apiRef={txtApiRef}
            />
          ) : (
            <ReadingCanvas
              chapter={chapter}
              chapterIndex={nav.chapterIndex}
              margin={effectiveMargin}
              chromeHidden={immersive || chrome.chromeHidden}
              layout={book.prefs.layout}
              interactionTool={activeTool}
              onCanvasBackgroundClick={chrome.handleCenterTap}
              onSelectionDismiss={() => {}}
              onHandPanBy={
                zoom.viewZoom > 1.01 ? zoom.handleHandPanBy : undefined
              }
            />
          )}
        </ReaderZoomViewport>
        </ErrorBoundary>
      )}
    </ReaderShell>
  )
}
