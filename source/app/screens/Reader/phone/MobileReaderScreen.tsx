/**
 * The phone reader (spec 008 T102 / T103; rebuilt by spec 019 — `specs/019-mobile-reader-redesign/`).
 *
 * Chosen by `ReaderRoute` only when `isMobileHost()` is true and loaded with `React.lazy`, so Electron never loads
 * this file. Everything format-specific comes from ONE reading surface (`useReadingSurface`: the same core hooks,
 * stores and renderers as Desktop's `ReaderScreen`); everything about the chrome — bars, the stack of open layers, the
 * idle timer, the toast — lives in ONE store (`phoneReaderChromeStore`, rules in core `reduceChrome`). This screen only
 * composes them:
 *
 *   - Back closes the innermost layer first (each layer registers `useBackClose`), then leaves the book (FR-001).
 *   - The book opens with the bars hidden; a tap in the middle (anywhere in a scrolling book) toggles them; a page turn,
 *     a scroll or 4 s without interaction hides them (FR-008). They fade and never move the text (FR-009).
 *   - Page view (EPUB / PDF): swipes and edge taps turn pages through the core gesture classifier (FR-003 – FR-005).
 *   - A finished selection shows the colour bar at once (FR-015).
 *   - Spec 020-1: the bottom bar's Tools button opens the Tools panel; the picked tool shows in a chip at the top centre
 *     (✕ = normal reading, long-press / its name = its options); a Mark text tool marks each selection at once; while a
 *     Draw tool is active one finger draws and a two-finger swipe turns the page.
 *   - Spec 020-2: Replace / Insert (selection bar or active tool) ask for their text first in the input bar (layer
 *     `markText`); Done makes the mark from the selection taken when it was asked for, Cancel / Back / a tap make none.
 *   - Spec 020-4: a Typewriter note being typed is the layer `typewriterEdit` — a tap on the page, Back or Done commit it;
 *     the format row sits above the keyboard (with the text field when the input mode is `field`), the caret is kept
 *     above it, and the chip's Undo / Redo act on the note's typing while it is open.
 *
 * Read aloud (spec 020-6) is a Tools action with its strip and voice dialog here (every text format).
 * Never on the phone: attachments, snapshot (the phone's screenshot), export, relink, keyboard shortcuts.
 */
import { flushReaderBeforeError } from '../logic/session/flushBeforeError'
import { ErrorBoundary } from '../../../components/errors/ErrorBoundary'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  fixDialogStillNeeded,
  isDrawTool,
  isShapeStyleKind,
  phoneTool,
  scrollToRevealCaret,
  startsInSystemEdge,
  type PhoneToolId,
} from '@core'
import { ReaderOpeningScreen } from '../../../components/reader/ReaderOpeningScreen'
import { useBackClose } from '../../../hooks/app/useBackClose'
import { useT } from '../../../i18n'
import { copyTextToClipboard } from '../../../utils/clipboard'
import { ActiveToolAnnouncer, MobileActiveToolChip, MobileUndoRedoChip } from './components/MobileActiveToolChip'
import { MobileAppearanceSheet } from './components/MobileAppearanceSheet'
import { MobileDrawingSelectionSheet } from './components/MobileDrawingSelectionSheet'
import { MobileMarkSheet } from './components/MobileMarkSheet'
import { MobileMarkTextBar } from './components/MobileMarkTextBar'
import { MobileMarksSheet } from './components/MobileMarksSheet'
import { MobileReaderBottomBar, MobileReaderTopBar } from './components/MobileReaderBars'
import { MobileReadAloudStrip, READ_ALOUD_STRIP_INSET_PX } from './components/MobileReadAloudStrip'
import { MobileReadAloudVoiceDialog } from './components/MobileReadAloudVoiceDialog'
import { MobileSearchMatchBar } from './components/MobileSearchMatchBar'
import { MobileSearchSheet } from './components/MobileSearchSheet'
import { MobileSelectionBar } from './components/MobileSelectionBar'
import { MobileWordCountSheet } from './components/MobileWordCountSheet'
import { useBookSearchStore } from '../logic/search/bookSearchStore'
import { MobileSheet } from './components/MobileSheet'
import { MobileTocSheet } from './components/MobileTocSheet'
import { MobileToolFixDialog } from './components/MobileToolFixDialog'
import { MobileToolsSheet } from './components/MobileToolsSheet'
import { MobileTranslationSheet } from './components/MobileTranslationSheet'
import { MobileTypewriterFormatRow } from './components/MobileTypewriterFormatRow'
import { MobileTypewriterSessionSheet, type TypewriterSessionSheet } from './components/MobileTypewriterSheets'
import { MobileTypewriterTextField } from './components/MobileTypewriterTextField'
import { useBookIndexing } from '../logic/hooks/useBookIndexing'
import { useReaderTranslation } from '../logic/hooks/useReaderTranslation'
import { useTranslationStore } from '../logic/translation/translationStore'
import { useTypewriterEditorStore } from '../logic/pdfTypewriter/typewriterEditorStore'
import { typewriterFormatValues } from '../logic/pdfTypewriter/typewriterFormatValues'
import { TOOL_LABEL } from './components/phoneToolMeta'
import { ToolOptions } from './components/toolOptions'
import { phoneChrome, usePhoneReaderChromeStore } from './logic/phoneReaderChromeStore'
import { usePhoneReadAloudStore } from './logic/phoneReadAloudStore'
import { TYPEWRITER_INPUT_MODE } from './logic/typewriterInputMode'
import { usePhonePageGestures } from './logic/usePhonePageGestures'
import { useReadingSurface, type SurfacePageEvents } from './logic/useReadingSurface'
import type { PendingTextMark, ReadingSurface, SurfaceView } from './logic/readingSurface'
import { beginPageTurn } from '../../../hooks/app/responsivenessTiming'

/** A scroll this soon after the slider let go is the jump, not reading on. */
const SLIDER_SCROLL_GRACE_MS = 800
/** Spec 020-4: the tap that committed a Typewriter note (the renderer commits on the press) is not also a page tap. */
const TYPEWRITER_COMMIT_TAP_MS = 500
/** Spec 020-4 (research R3): space kept around the caret line above the format row. */
const CARET_MARGIN_PX = 16

/** When the last Typewriter session ended (ms, `performance.now()`), set synchronously by the editor store. */
let typewriterEndedAt = -Infinity
useTypewriterEditorStore.subscribe((state, prev) => {
  if (prev.session && !state.session) typewriterEndedAt = performance.now()
})
const justCommittedTypewriter = () => performance.now() - typewriterEndedAt < TYPEWRITER_COMMIT_TAP_MS

/**
 * The caret line of the open Typewriter session in client px (research R3): in place, the DOM selection inside the
 * editor; with the field, the last line of the note painted on the page. Null when it is not on screen.
 */
function typewriterCaretRect(): { top: number; bottom: number } | null {
  const editor = document.querySelector<HTMLElement>('[data-tw-editor]')
  if (editor) {
    const selection = window.getSelection()
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    const rect = range && editor.contains(range.endContainer) ? range.getClientRects()[0] : undefined
    if (rect && rect.height > 0) return { top: rect.top, bottom: rect.bottom }
  }
  const box = (editor ?? document.querySelector<HTMLElement>('[data-tw-draft]'))?.getBoundingClientRect()
  if (!box || box.height <= 0) return null
  return { top: Math.max(box.top, box.bottom - 48), bottom: box.bottom }
}

/** Spec 020-2: a Replace / Insert mark waiting for its text, where it was asked from, and for which book. */
interface PendingText {
  mark: PendingTextMark
  /** `bar`: Cancel brings the selection bar back; `tool`: Cancel drops the selection and the tool stays active. */
  from: 'bar' | 'tool'
  bookId: string | undefined
}

export default function MobileReaderScreen() {
  const t = useT()
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const moverRef = useRef<HTMLDivElement | null>(null)

  const barsVisible = usePhoneReaderChromeStore((s) => s.barsVisible)
  const layers = usePhoneReaderChromeStore((s) => s.layers)
  const toast = usePhoneReaderChromeStore((s) => s.toast)
  const topInsetPx = usePhoneReaderChromeStore((s) => s.topInsetPx)
  const sliderDragging = usePhoneReaderChromeStore((s) => s.sliderDragging)
  const activeTool = usePhoneReaderChromeStore((s) => s.activeTool)
  const clearTool = usePhoneReaderChromeStore((s) => s.clearTool)
  /** The unavailable tool whose "Fix it" dialog is open (spec 020-1 FR-002). */
  const [fixingTool, setFixingTool] = useState<PhoneToolId | null>(null)
  /** Spec 020-2: the Replace / Insert mark the input bar is asking the text for. */
  const [pendingText, setPendingText] = useState<PendingText | null>(null)
  const dispatch = usePhoneReaderChromeStore((s) => s.dispatch)
  const openLayer = usePhoneReaderChromeStore((s) => s.openLayer)
  const closeLayer = usePhoneReaderChromeStore((s) => s.closeLayer)
  const showToast = usePhoneReaderChromeStore((s) => s.showToast)
  const resetFor = usePhoneReaderChromeStore((s) => s.resetFor)
  const poke = usePhoneReaderChromeStore((s) => s.poke)

  // The page's events reach the gestures and the chrome through refs, so the surface gets one stable object.
  const surfaceNowRef = useRef<ReadingSurface | null>(null)
  const viewRef = useRef<SurfaceView>('scroll')
  const gesturesRef = useRef<ReturnType<typeof usePhonePageGestures> | null>(null)
  const sliderReleasedAtRef = useRef(0)
  const bookIdRef = useRef<string | undefined>(undefined)
  /**
   * Opens the input bar for a pending Replace / Insert mark. The selection layer is closed FIRST: a layer closes every
   * layer above it, so a selection that collapses while the user types must not take the input bar with it.
   */
  const startTextMark = useCallback(
    (mark: PendingTextMark, from: PendingText['from']) => {
      const chrome = phoneChrome.get()
      chrome.closeLayer('selection')
      setPendingText({ mark, from, bookId: bookIdRef.current })
      chrome.openLayer('markText')
    },
    [],
  )
  /** A tap on the page while the input bar is open is its Cancel (data-model "Chrome additions"). */
  const closeMarkTextOnTap = useCallback((): boolean => {
    if (!phoneChrome.get().layers.includes('markText')) return false
    phoneChrome.get().closeLayer('markText')
    return true
  }, [])
  const handleScrolled = useCallback(() => {
    if (phoneChrome.get().sliderDragging) return
    if (performance.now() - sliderReleasedAtRef.current < SLIDER_SCROLL_GRACE_MS) return
    // Page view: only a scroll the finger drives (panning a zoomed PDF page) is reading on. epub.js scrolls its own
    // frames a moment after a turn; counting that hid the bars the next tap had just shown (two taps needed).
    if (viewRef.current === 'page' && !gesturesRef.current?.isUserScroll()) return
    dispatch({ type: 'scrolled' })
  }, [dispatch])
  const events = useMemo<SurfacePageEvents>(
    () => ({
      onBlankTap: () => {
        if (closeMarkTextOnTap()) return
        if (justCommittedTypewriter()) return
        // Spec 020-3: with a Draw tool the renderer reports every press that starts a stroke as a blank click — that
        // is drawing, never a tap on the page (bars).
        if (isDrawTool(phoneChrome.get().activeTool) && phoneChrome.get().layers.length === 0) return
        // Page view: the page gestures decide every tap themselves (one tap rule, `recognizeTap`); the renderer's blank
        // click has already closed its own UI and means nothing more here.
        if (viewRef.current === 'page') return
        // A tap beside a selection only drops it.
        if (surfaceNowRef.current?.selection) {
          surfaceNowRef.current.clearSelection()
          return
        }
        dispatch({ type: 'tap-middle' })
      },
      onScrolled: handleScrolled,
      onEpubPointer: (event) => gesturesRef.current?.onEpubPointer(event),
      onChromeHidden: (hidden) => dispatch(hidden ? { type: 'page-turned' } : { type: 'show-bars' }),
      onTextMarkRequest: (mark) => startTextMark(mark, 'tool'),
    }),
    [dispatch, handleScrolled, startTextMark, closeMarkTextOnTap],
  )

  // Spec 020-7: the Translate sheet leaves the page selectable (a new selection re-translates), so it does not count.
  const reader = useReadingSurface({ events, surfaceRef, layersOpen: layers.some((layer) => layer !== 'translate') })
  const { surface, opening } = reader
  surfaceNowRef.current = surface
  bookIdRef.current = reader.bookId
  // Spec 020-5 (FR-006a): the open book goes first in the phone's indexer — after its first page, like the computer.
  useBookIndexing({ bookId: reader.bookId, ready: surface !== null })
  const view: SurfaceView = surface?.view ?? 'scroll'
  // Spec 020-5: the match bar shows while a search with results is on and its sheet is closed.
  const searchHasResults = useBookSearchStore((s) => (s.status === 'ready' || s.status === 'stopped') && s.query !== '')
  viewRef.current = view

  // A new book: chrome back to its opening state (bars hidden, nothing open).
  useEffect(() => {
    resetFor(reader.bookId ?? null)
    return () => resetFor(null)
  }, [reader.bookId, resetFor])

  // Spec 020-7: the computer's translation store, as on the computer (context, progress, per-book source and reset).
  const showReaderToast = useCallback((message: string | null) => showToast(message), [showToast])
  const translation = useReaderTranslation({ bookId: reader.bookId, setToast: showReaderToast })
  // The Translate tool IS the store's Translate mode (`setMode` mirrors it: turning the tool off closes the sheet).
  const translateToolOn = activeTool === 'translate'
  useEffect(() => {
    if (useTranslationStore.getState().mode !== translateToolOn) useTranslationStore.getState().setMode(translateToolOn)
  }, [translateToolOn])
  // The sheet is the layer `translate`: open while the store has a popover; closed by the chrome (another sheet, Back,
  // a new book) → the store closes too, which stops a running translation (FR-018h).
  const translateLayerOpen = layers.includes('translate')
  const translateLayerWasOpen = useRef(false)
  useEffect(() => {
    if (translation.popoverOpen) openLayer('translate')
    else closeLayer('translate')
  }, [translation.popoverOpen, openLayer, closeLayer])
  useEffect(() => {
    if (translateLayerWasOpen.current && !translateLayerOpen && useTranslationStore.getState().popover) translation.close()
    translateLayerWasOpen.current = translateLayerOpen
  }, [translateLayerOpen, translation])

  // Spec 020-6: the Read Aloud strip while reading aloud; the "no voice" dialog is its own layer (Back closes it).
  const readAloudStatus = surface?.readAloud?.status ?? 'idle'
  const readAloudStripShown = readAloudStatus === 'starting' || readAloudStatus === 'playing' || readAloudStatus === 'paused'
  const readAloudAskingLang = usePhoneReadAloudStore((s) => (s.status === 'askingVoice' ? s.askingLang : null))
  useEffect(() => {
    const chrome = usePhoneReaderChromeStore.getState()
    if (readAloudAskingLang) chrome.openLayer('readAloudVoice')
    else if (chrome.layers.includes('readAloudVoice')) chrome.closeLayer('readAloudVoice')
  }, [readAloudAskingLang])

  // Any touch / click anywhere restarts the bars' idle countdown.
  useEffect(() => {
    const onActivity = () => poke()
    window.addEventListener('pointerdown', onActivity, true)
    return () => window.removeEventListener('pointerdown', onActivity, true)
  }, [poke])

  useEffect(() => {
    if (!sliderDragging) sliderReleasedAtRef.current = performance.now()
  }, [sliderDragging])

  const turnPage = useCallback(
    (direction: 'next' | 'prev'): boolean => {
      // Spec 020-7 (R13): developer timing of the turn, ended by the renderer's next location (no-op unless timing is on).
      beginPageTurn()
      const turned = surfaceNowRef.current?.turn?.(direction) ?? false
      if (turned) dispatch({ type: 'page-turned' })
      return turned
    },
    [dispatch],
  )

  const gestures = usePhonePageGestures({
    view,
    // Spec 020-1 FR-003b: while a Draw tool is active one finger draws; a two-finger swipe turns the page instead.
    allowed: () => phoneChrome.oneFingerTurnsAllowed() && !opening.visible,
    twoFingerAllowed: () => phoneChrome.twoFingerTurnsAllowed() && !opening.visible,
    moverRef,
    pageRef: surfaceRef,
    turn: turnPage,
    zoomEdge: surface?.zoomEdge,
    isMarkAt: surface?.isMarkAt,
    // Spec 020-3: a second finger drops the stroke being drawn; then the fingers zoom, pan or turn (FR-008).
    onTwoFingerStart: () => {
      surfaceNowRef.current?.drawing?.cancelGesture()
      surfaceNowRef.current?.zoom?.pinchBegin()
    },
    onPinch: (scale, midpoint) => surfaceNowRef.current?.zoom?.pinchTo(scale, midpoint),
    onPan: (dx, dy) => surfaceNowRef.current?.zoom?.panBy(dx, dy),
    isSelectionAt: (x, y) => Boolean(surfaceNowRef.current?.drawing?.isSelectionAt(x, y)),
    onTap: (kind) => {
      if (closeMarkTextOnTap()) return
      if (justCommittedTypewriter()) return
      // Spec 020-3: with a Draw tool a tap is a dot (or an Eraser / Shape press), not a page tap; the chip's ✕ goes back
      // to normal reading, where a tap shows the bars again. A layer over the page still closes on a tap.
      if (isDrawTool(phoneChrome.get().activeTool) && phoneChrome.get().layers.length === 0) return
      // A tap beside a selection only drops it (the same rule as a renderer's blank tap).
      if (surfaceNowRef.current?.selection) {
        surfaceNowRef.current.clearSelection()
        return
      }
      if (kind === 'tap-middle') dispatch({ type: 'tap-middle' })
      else turnPage(kind === 'tap-next' ? 'next' : 'prev')
    },
  })
  gesturesRef.current = gestures

  // Main-document touches on the page feed the gestures in every view: Page view swipes / edge taps, and in both views
  // the taps no renderer reports (safe-area bands, the EPUB cover, the space around a page).
  const mountable = opening.mountable
  useEffect(() => {
    gestures.bindRoot(mountable ? surfaceRef.current : null)
    return () => gestures.bindRoot(null)
  }, [gestures, view, mountable])

  // Spec 020-3 (the system Back gesture): while a Draw tool is active a press in the edge band never reaches the page,
  // so a stroke never starts there and the Back swipe stays the system's.
  const drawToolActive = isDrawTool(activeTool)
  useEffect(() => {
    const el = surfaceRef.current
    if (!el || !mountable || !drawToolActive) return
    const onDown = (event: PointerEvent) => {
      if (!startsInSystemEdge(event.clientX, window.innerWidth)) return
      event.stopPropagation()
      event.preventDefault()
    }
    el.addEventListener('pointerdown', onDown, { capture: true })
    return () => el.removeEventListener('pointerdown', onDown, { capture: true })
  }, [mountable, drawToolActive])

  // Spec 020-3: while a stroke / shape is selected, a touch that starts on it (or a handle) moves / resizes it — never a
  // native scroll or zoom (a non-passive listener, so `preventDefault` holds).
  const drawingSelected = Boolean(surface?.drawing?.selection)
  // Spec 020-3: picking a tool ends the selection (its panel would sit over the page and hide the chip while drawing).
  useEffect(() => {
    if (activeTool && surfaceNowRef.current?.drawing?.selection) surfaceNowRef.current.drawing.clearSelection()
  }, [activeTool])

  // ── Spec 020-9: Edit (TXT). Picking it focuses the text with the caret at the first line on screen (the keyboard
  // opens; a layout effect, so it runs inside the tap that picked the tool). Leaving it — ✕ on the chip, or Back closing
  // the `txtEdit` layer (the reducer drops the tool with its layer) — lets go of the text and saves at once, not awaited.
  // Back with the keyboard open is the system's: it closes the keyboard and Edit stays.
  const editActive = activeTool === 'edit'
  const editWasActiveRef = useRef(false)
  useLayoutEffect(() => {
    const was = editWasActiveRef.current
    editWasActiveRef.current = editActive
    if (editActive && !was) surfaceNowRef.current?.txtEdit?.begin()
    else if (!editActive && was) surfaceNowRef.current?.txtEdit?.end()
  }, [editActive])
  useBackClose(editActive, () => closeLayer('txtEdit'))
  useEffect(() => {
    const el = surfaceRef.current
    if (!el || !mountable || !drawingSelected) return
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (event.touches.length !== 1 || !touch) return
      if (surfaceNowRef.current?.drawing?.isSelectionAt(touch.clientX, touch.clientY)) event.preventDefault()
    }
    el.addEventListener('touchstart', onStart, { passive: false })
    return () => el.removeEventListener('touchstart', onStart)
  }, [mountable, drawingSelected])

  // Any scroll inside the page (every format, every view) is "reading on".
  useEffect(() => {
    const el = surfaceRef.current
    if (!el || !mountable) return
    el.addEventListener('scroll', handleScrolled, { capture: true, passive: true })
    return () => el.removeEventListener('scroll', handleScrolled, { capture: true })
  }, [mountable, handleScrolled])

  // The selection bar and a mark's panel are layers too: they follow the surface. While the Replace / Insert input bar
  // is open the selection bar is not shown (its selection is held by the pending mark).
  const markTextOpen = layers.includes('markText')
  const hasSelection = Boolean(surface?.selection) && !markTextOpen
  useEffect(() => {
    if (hasSelection) openLayer('selection')
    else closeLayer('selection')
  }, [hasSelection, openLayer, closeLayer])

  // Spec 020-2: the input bar closed without Done (Cancel, Back, a tap, another book): no mark. From the selection bar
  // the selection comes back with its bar; from an active Replace / Insert tool it is dropped and the tool stays.
  useEffect(() => {
    if (markTextOpen || !pendingText) return
    setPendingText(null)
    if (pendingText.bookId !== reader.bookId) return
    if (pendingText.from === 'bar') pendingText.mark.restore()
    else surfaceNowRef.current?.clearSelection()
  }, [markTextOpen, pendingText, reader.bookId])
  // Spec 020-3: the selected stroke / shape panel is a layer too; closing the layer (a tap, Back) deselects.
  const drawingSelectionOpen = layers.includes('drawingSelection')
  const drawingSelectionOpenRef = useRef(false)
  useEffect(() => {
    if (drawingSelected) openLayer('drawingSelection')
    else closeLayer('drawingSelection')
  }, [drawingSelected, openLayer, closeLayer])
  useEffect(() => {
    const wasOpen = drawingSelectionOpenRef.current
    drawingSelectionOpenRef.current = drawingSelectionOpen
    if (wasOpen && !drawingSelectionOpen && surfaceNowRef.current?.drawing?.selection) surfaceNowRef.current.drawing.clearSelection()
  }, [drawingSelectionOpen])
  // ── Spec 020-4: the Typewriter session is the layer `typewriterEdit` (opened AFTER the selection layers above, so
  // closing a note's selection panel as its editing starts never takes this layer with it).
  const typewriterSession = surface?.typewriter?.session ?? null
  const sessionOpen = typewriterSession !== null
  const typewriterLayerOpen = layers.includes('typewriterEdit')
  const typewriterLayerRef = useRef(false)
  const [typewriterSheet, setTypewriterSheet] = useState<TypewriterSessionSheet | null>(null)
  const commitTypewriter = useCallback(() => {
    surfaceNowRef.current?.typewriter?.commit()
    // Refused (the text cannot fit the page, with its message): the note stays open, and so does its layer.
    if (useTypewriterEditorStore.getState().session) phoneChrome.get().openLayer('typewriterEdit')
  }, [])
  useEffect(() => {
    if (sessionOpen) openLayer('typewriterEdit')
    else {
      closeLayer('typewriterEdit')
      setTypewriterSheet(null)
    }
  }, [sessionOpen, openLayer, closeLayer])
  // The layer closed while the note is open (a tap on the page, another layer's close): that is a commit.
  useEffect(() => {
    const wasOpen = typewriterLayerRef.current
    typewriterLayerRef.current = typewriterLayerOpen
    if (wasOpen && !typewriterLayerOpen && useTypewriterEditorStore.getState().session) commitTypewriter()
  }, [typewriterLayerOpen, commitTypewriter])
  useBackClose(sessionOpen, commitTypewriter)
  const typewriterUndoable = useTypewriterEditorStore((s) => s.undoStack.length > 0)
  const typewriterRedoable = useTypewriterEditorStore((s) => s.redoStack.length > 0)
  /** While a note is typed, Undo / Redo are its typing history (as Ctrl+Z on the computer); the PDF history otherwise. */
  const sessionHistory = useMemo(
    () => ({
      undo: () => useTypewriterEditorStore.getState().undo(),
      redo: () => useTypewriterEditorStore.getState().redo(),
      canUndo: typewriterUndoable,
      canRedo: typewriterRedoable,
    }),
    [typewriterUndoable, typewriterRedoable],
  )

  // Caret reveal (research R3, SC-404): whenever the keyboard opens / changes or the caret moves, the page scrolls so the
  // caret line sits above the format row. Page view only pans (never a turn).
  const formatRowRef = useRef<HTMLDivElement | null>(null)
  const caretKey = typewriterSession ? `${typewriterSession.id}|${typewriterSession.selection.end}|${typewriterSession.text.length}` : null
  useEffect(() => {
    if (!caretKey) return
    let frame = 0
    const reveal = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const caret = typewriterCaretRect()
        const viewport = window.visualViewport
        const top = (viewport?.offsetTop ?? 0) + 8
        const rowTop = formatRowRef.current?.getBoundingClientRect().top
        const bottom = rowTop ?? (viewport ? viewport.offsetTop + viewport.height : window.innerHeight)
        if (!caret || bottom <= top) return
        const dy = scrollToRevealCaret(caret, { top, bottom }, CARET_MARGIN_PX)
        if (dy !== 0) surfaceNowRef.current?.zoom?.panBy(0, -dy)
      })
    }
    reveal()
    // The keyboard settles a moment after the session opens.
    const settle = window.setTimeout(reveal, 300)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', reveal)
    viewport?.addEventListener('scroll', reveal)
    window.addEventListener('resize', reveal)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
      viewport?.removeEventListener('resize', reveal)
      viewport?.removeEventListener('scroll', reveal)
      window.removeEventListener('resize', reveal)
    }
  }, [caretKey])

  const activeMark = surface?.activeMark ?? null
  const markOpen = activeMark !== null
  useEffect(() => {
    if (markOpen) openLayer('mark')
    else closeLayer('mark')
  }, [markOpen, openLayer, closeLayer])

  // The "Fix it" layer follows its tool: once the tool is ready by other means (or lost its fix) the layer closes too —
  // an open layer with no dialog would hide the chip and block page turns with nothing on screen.
  const fixLayerOpen = layers.includes('toolFix')
  const fixStillNeeded = fixingTool !== null && fixDialogStillNeeded(surface?.tools.availability[fixingTool])
  useEffect(() => {
    if (fixLayerOpen && !fixStillNeeded) {
      closeLayer('toolFix')
      setFixingTool(null)
    }
  }, [fixLayerOpen, fixStillNeeded, closeLayer])

  const copyText = (text: string | undefined) => {
    if (!text) return
    void copyTextToClipboard(text).then((copied) =>
      showToast(t(copied ? 'reader.phone.screen.copied' : 'reader.phone.screen.copyFailed')),
    )
  }

  const openingScreen = (
    <ReaderOpeningScreen
      visible={opening.visible}
      status={opening.status}
      bookId={reader.bookId ?? ''}
      title={opening.title}
      coverUrl={opening.coverUrl}
      opening={opening.opening}
      message={opening.message}
      onRetry={opening.retry}
      onFromBeginning={opening.fromBeginning}
      onBack={reader.leave}
    />
  )

  if (!mountable || !surface) {
    return (
      <div className="relative h-full overflow-hidden bg-lib-bg-deep text-lib-text" data-mobile-reader="">
        {reader.page ? (
          <>
            {/* A format the phone does not open: its message, and a way back. */}
            <div className="absolute inset-0 pt-16">{reader.page}</div>
            <MobileReaderTopBar visible title={reader.title} onBack={reader.leave} />
          </>
        ) : null}
        {openingScreen}
      </div>
    )
  }

  const has = (layer: (typeof layers)[number]) => layers.includes(layer)
  /**
   * The chip stays over the page, but not over a sheet or dialog (contracts/tools-ui.md); a note being typed, or the
   * text being edited (spec 020-9), is not one.
   */
  const covered = layers.some(
    (layer) => layer !== 'selection' && layer !== 'typewriterEdit' && layer !== 'translate' && layer !== 'txtEdit',
  )
  const openTools = () => {
    // One layer at a time: a selection is dropped before the Tools panel opens (spec 020-1 edge case).
    if (surface.selection) surface.clearSelection()
    openLayer('tools')
  }
  const fixing = fixingTool ? surface.tools.availability[fixingTool] : undefined

  return (
    <div
      className="relative h-full overflow-hidden bg-lib-bg-deep text-lib-text [--reader-text:var(--lib-text)]"
      style={{
        ...reader.readingStyle,
        ['--phone-reader-top-inset' as string]: `${barsVisible ? topInsetPx : 0}px`,
        // Spec 020-6: the reading area keeps the Read Aloud strip's height clear at the bottom while it shows.
        ['--phone-read-aloud-inset' as string]: `${readAloudStripShown ? READ_ALOUD_STRIP_INSET_PX : 0}px`,
      }}
      data-mobile-reader=""
    >
      {/* FR-017: first in the reading order while the bars are hidden. */}
      {!barsVisible ? (
        <button type="button" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[700]" onClick={() => dispatch({ type: 'show-bars' })}>
          {t('reader.phone.bars.showControls')}
        </button>
      ) : null}

      <div
        ref={surfaceRef}
        className="absolute inset-0"
        style={{
          paddingTop: 'var(--app-safe-top, env(safe-area-inset-top))',
          paddingBottom: 'calc(var(--app-safe-bottom, env(safe-area-inset-bottom)) + var(--phone-read-aloud-inset, 0px))',
        }}
      >
        {/* A flex column, so the zoom viewport (`flex-1`) and the renderer under it get the full screen height: as a
            plain block it took its content's height and the page ended part-way down the screen. */}
        <div ref={moverRef} className="flex h-full min-h-0 flex-col will-change-transform">
          {/* Spec 024 (FR-002): a failing page is replaced by an inline box; the top bar (Back) stays. */}
          <ErrorBoundary place="reader.phone.surface" size="inline" onCaught={flushReaderBeforeError}>
            {reader.page}
          </ErrorBoundary>
        </div>
      </div>

      {openingScreen}

      <MobileReaderTopBar visible={barsVisible} title={reader.title} onBack={reader.leave} bookmarks={surface.bookmarks} />
      <MobileReaderBottomBar
        visible={barsVisible && !hasSelection && !markTextOpen && !sessionOpen}
        surface={surface}
        onOpen={(layer) => (layer === 'tools' ? openTools() : openLayer(layer))}
      />

      {readAloudStripShown && surface.readAloud ? <MobileReadAloudStrip readAloud={surface.readAloud} barsVisible={barsVisible} /> : null}

      {has('readAloudVoice') && readAloudAskingLang ? (
        <MobileReadAloudVoiceDialog
          lang={readAloudAskingLang}
          onOpenSettings={() => usePhoneReadAloudStore.getState().openVoiceSettings()}
          onDefaultVoice={() => usePhoneReadAloudStore.getState().chooseDefaultVoice()}
          onCancel={() => usePhoneReadAloudStore.getState().cancelVoice()}
        />
      ) : null}

      {activeTool && !covered ? (
        <MobileActiveToolChip
          tool={activeTool}
          barsVisible={barsVisible}
          onOptions={() => openLayer('toolOptions')}
          onOff={clearTool}
          drawing={sessionOpen ? sessionHistory : isDrawTool(activeTool) ? surface.drawing : undefined}
          txtEdit={activeTool === 'edit' ? surface.txtEdit : undefined}
        />
      ) : null}
      {surface.search.active && searchHasResults && !covered ? (
        <MobileSearchMatchBar
          barsVisible={barsVisible}
          belowChip={activeTool !== null}
          onReopen={() => openLayer('search')}
          onClear={surface.search.clear}
        />
      ) : null}
      {!activeTool && sessionOpen && !covered ? <MobileUndoRedoChip barsVisible={barsVisible} history={sessionHistory} /> : null}
      <ActiveToolAnnouncer tool={activeTool} />

      {surface.selection && !markTextOpen ? (
        <MobileSelectionBar
          selection={surface.selection}
          lastColorHex={surface.lastColorHex}
          onColorChange={surface.setMarkColor}
          onCopy={copyText}
          onTextMark={(kind) => {
            const mark = surface.selection?.beginText(kind)
            if (mark) startTextMark(mark, 'bar')
          }}
          onTranslate={(text, lang) => {
            // The selection layer closes FIRST: a layer closes every layer above it, so the sheet opened over it would go
            // with it (as for the Replace / Insert input bar).
            phoneChrome.get().closeLayer('selection')
            translation.openForSelection({ text, lang })
            phoneChrome.get().openLayer('translate')
          }}
        />
      ) : null}

      {markTextOpen && pendingText ? (
        <MobileMarkTextBar
          kind={pendingText.mark.kind}
          onDone={(text) => {
            const pending = pendingText
            // Cleared first: closing the layer must not run the Cancel path for a mark that is being made.
            setPendingText(null)
            closeLayer('markText')
            if (pending.mark.commit(text)) return
            // The store refused it (and said so): nothing was made — as after a Cancel.
            if (pending.from === 'bar') pending.mark.restore()
            else surface.clearSelection()
          }}
          onCancel={() => closeLayer('markText')}
        />
      ) : null}

      {has('translate') && translation.popoverOpen ? <MobileTranslationSheet onClose={translation.close} /> : null}

      {has('search') ? <MobileSearchSheet search={surface.search} onClose={() => closeLayer('search')} /> : null}
      {has('wordCount') ? (
        <MobileWordCountSheet bookId={reader.bookId} range={surface.wordCountRange} onClose={() => closeLayer('wordCount')} />
      ) : null}

      {has('tools') ? (
        <MobileToolsSheet
          surface={surface}
          onFix={(tool) => {
            setFixingTool(tool)
            openLayer('toolFix')
          }}
          onClose={() => closeLayer('tools')}
        />
      ) : null}

      {has('toolFix') && fixingTool && fixing?.status === 'unavailable' ? (
        <MobileToolFixDialog
          toolName={t(TOOL_LABEL[fixingTool])}
          availability={fixing}
          onClose={() => {
            closeLayer('toolFix')
            setFixingTool(null)
          }}
        />
      ) : null}

      {has('toolOptions') && activeTool && phoneTool(activeTool).hasOptions ? (
        <MobileSheet
          title={t('reader.phone.tools.options', { tool: t(TOOL_LABEL[activeTool]) })}
          onClose={() => closeLayer('toolOptions')}
          dim={false}
        >
          <ToolOptions tool={activeTool} surface={surface} />
        </MobileSheet>
      ) : null}

      {drawingSelectionOpen && surface.drawing?.selection ? (
        <MobileDrawingSelectionSheet drawing={surface.drawing} selection={surface.drawing.selection} typewriter={surface.typewriter} />
      ) : null}

      {typewriterSession && surface.typewriter && !typewriterSheet ? (
        <MobileTypewriterFormatRow
          ref={formatRowRef}
          values={typewriterFormatValues(typewriterSession.doc, typewriterSession.text, typewriterSession.selection, typewriterSession.pending)}
          onFlag={(key) => useTypewriterEditorStore.getState().toggleFlag(key)}
          onAlign={(align) => useTypewriterEditorStore.getState().formatAlign(align)}
          onColour={() => setTypewriterSheet('colour')}
          onSize={() => setTypewriterSheet('size')}
          onMore={() => setTypewriterSheet('more')}
          onDone={commitTypewriter}
          field={TYPEWRITER_INPUT_MODE === 'field' ? <MobileTypewriterTextField /> : undefined}
        />
      ) : null}
      {typewriterSession && surface.typewriter && typewriterSheet ? (
        <MobileTypewriterSessionSheet
          sheet={typewriterSheet}
          typewriter={surface.typewriter}
          onClose={() => {
            setTypewriterSheet(null)
            // Back to the note: the editor (or the field) takes focus again with the session's selection.
            useTypewriterEditorStore.getState().rebuild()
          }}
        />
      ) : null}

      {has('toc') ? (
        <MobileTocSheet
          items={surface.toc}
          activeHref={surface.activeTocHref}
          activeId={surface.activeTocId}
          onSelect={surface.goToToc}
          onClose={() => closeLayer('toc')}
        />
      ) : null}

      {has('marks') ? (
        <MobileMarksSheet
          bookmarks={surface.bookmarks}
          marks={surface.marks}
          onJumpMark={surface.jumpToMark}
          onOpenMark={(id) => {
            surface.openMark(id)
            // Spec 020-3 / 020-4: a shape or a Typewriter note opens as a selection on the page (its panel), so the list
            // gets out of the way.
            const row = surface.marks.find((m) => m.id === id)
            if (row && (isShapeStyleKind(row.styleKind) || row.styleKind === 'typewriter')) closeLayer('marks')
          }}
          onClose={() => closeLayer('marks')}
        />
      ) : null}

      {has('appearance') ? (
        <MobileAppearanceSheet surface={surface} prefs={reader.prefs} onChange={reader.setPrefs} onClose={() => closeLayer('appearance')} />
      ) : null}

      {activeMark ? (
        <MobileMarkSheet
          key={activeMark.highlight.id}
          mark={activeMark}
          confirmOpen={has('confirm')}
          onOpenConfirm={() => openLayer('confirm')}
          onCloseConfirm={() => closeLayer('confirm')}
          onCopy={copyText}
          onClose={activeMark.close}
        />
      ) : null}

      {toast ? (
        <div
          role="status"
          className="pointer-events-none fixed left-1/2 z-[999] -translate-x-1/2 rounded-full border border-lib-border bg-lib-surface-strong px-[18px] py-2.5 text-[13px] font-semibold text-lib-text-strong shadow-xl"
          style={{
            top: barsVisible ? 'calc(var(--phone-reader-top-inset) + 8px)' : 'calc(var(--app-safe-top, env(safe-area-inset-top)) + 8px)',
          }}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  )
}
