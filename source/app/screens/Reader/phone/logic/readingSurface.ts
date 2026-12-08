/**
 * The phone reader's reading surface (spec 019, FR-020 – FR-023; `specs/019-mobile-reader-redesign/contracts/
 * reading-surface.md`): ONE object answering, for the open format, everything the phone chrome needs. Built by
 * `useReadingSurface` — the only place in `screens/Reader/phone/**` that branches on the book's format.
 */
import {
  LINE_MARK_KINDS,
  type LineMarkKind,
  type PhoneToolId,
  type ReadAloudPhoneStatus,
  type ReadAloudRate,
  type TextMarkKind,
  type Place,
  type ReaderBookmark,
  type ReaderHighlightBase,
  type ToolAvailability,
  type TypewriterAlign,
  type TypewriterTextStyle,
  type ZoomEdge,
} from '@core'
import type { EpubTocItem } from '../../../../components/reader/renderers/epub'
import type { PdfShapeMark } from '../../../../components/reader/renderers/pdf'
import type { PdfTypewriterMark } from '../../../../components/reader/renderers/pdf/PdfTypewriterLayer'
import type { PdfInkMark } from '../../logic/pdfInk/pdfInkStore'
import type { TypewriterSession } from '../../logic/pdfTypewriter/typewriterEditorStore'

export type SurfaceFormat = 'epub' | 'pdf' | 'md' | 'txt'
export type SurfaceView = 'page' | 'scroll'
/** The kinds made in one step and switched in the mark panel (spec 020-2: highlight, underline, squiggly, strike). */
export type MarkKind = LineMarkKind

export interface ActiveMark {
  highlight: ReaderHighlightBase
  /** Open with the note field focused (a mark just made with "Note"). */
  focusNote: boolean
  setColor: (hex: string) => void
  setStyle: (kind: MarkKind) => void
  setNote: (note: string) => void
  remove: () => void
  close: () => void
}

export interface SurfaceSelection {
  text: string
  /** Spec 020-7: the selection's language hint for Translate (EPUB `lang`, PDF `/Lang`; '' for TXT / Markdown). */
  lang: string
  /** Mark the selection in one step (FR-015); clears it. */
  mark: (kind: MarkKind, colorHex: string) => void
  /** Mark it as a highlight, then open the mark's panel on its note. */
  note: (colorHex: string) => void
  close: () => void
  /** Spec 020-2: snapshot the selection for Replace / Insert (their text comes first); null when it cannot be marked. */
  beginText: (kind: TextMarkKind) => PendingTextMark | null
}

/**
 * A Replace / Insert mark waiting for its text (spec 020-2, research R2). The selection was taken when it was asked for,
 * so focusing the input bar (which may collapse the page's selection) changes nothing.
 */
export interface PendingTextMark {
  kind: TextMarkKind
  /** Make the mark WITH its text (already normalized) in one save; false when the store refused it (nothing made). */
  commit: (text: string) => boolean
  /** Put the snapshot back as the pending selection (Cancel from the selection bar: the bar comes back). */
  restore: () => void
}

export interface SurfaceBookmarks {
  list: readonly ReaderBookmark[]
  isHere: boolean
  toggle: () => void
  jump: (bookmark: ReaderBookmark) => void
  remove: (id: string) => void
}

/** Spec 020-1: what the Tools panel needs from the open book — whether each listed tool can run now (FR-002). */
export interface SurfaceTools {
  /** Absent = ready. A sub-feature reports `unavailable` (with an optional fix) for its own tool. */
  availability: Partial<Record<PhoneToolId, ToolAvailability>>
}

/** Spec 020-3: what is selected on a PDF page — a freehand stroke, a shape or (spec 020-4) a Typewriter note; one at a time. */
export type DrawingSelection =
  | { kind: 'stroke'; stroke: PdfInkMark }
  | { kind: 'shape'; shape: PdfShapeMark }
  | { kind: 'typewriter'; note: PdfTypewriterMark }

/** A change to a whole Typewriter note (its Properties), as the computer's `formatTypewriter`. */
export type TypewriterNoteChange = { style?: Partial<TypewriterTextStyle>; align?: TypewriterAlign }

/**
 * Spec 020-4 (PDF only): the computer's Typewriter — the open editing session (`typewriterEditorStore`) and the notes'
 * actions. Each saved change is one step of the ONE PDF history.
 */
export interface SurfaceTypewriter {
  /** The note being typed (new or an existing one), or null. */
  session: TypewriterSession | null
  /** Save the session (a blank new note is discarded; a text that cannot fit the page keeps it open, with a message). */
  commit: () => void
  /** Open a saved note for typing (an open session is committed first). */
  edit: (id: string) => void
  /** Format a whole note that is not being edited (refused with the computer's message when it would not fit). */
  formatNote: (id: string, change: TypewriterNoteChange) => void
  /** Size of the session's range / caret / empty box; refused with the computer's message when the text would leave the page. */
  formatSessionSize: (size: number) => void
}

/** The look of a stroke the selection panel may change (one undo step per change, as the computer's panel). */
export type StrokePatch = Partial<Pick<PdfInkMark, 'penStyle' | 'colorHex' | 'width' | 'opacity'>>

/**
 * Spec 020-3 (PDF only): drawing on the page — the computer's Ink / shape stores and its ONE PDF undo history, plus the
 * renderer's touch hooks the phone needs (cancel the one-finger press when a second finger lands, hit-test the
 * selection so its drag neither scrolls nor turns the page).
 */
export interface SurfaceDrawing {
  selection: DrawingSelection | null
  clearSelection: () => void
  updateStroke: (patch: StrokePatch) => void
  /** A shape keeps its opacity (they share one `#RRGGBBAA`). */
  recolourShape: (hex: string) => void
  deleteSelected: () => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  cancelGesture: () => void
  isSelectionAt: (x: number, y: number) => boolean
}

/**
 * Spec 020-6 (EPUB, PDF, TXT, Markdown): Read Aloud — an action of the Tools panel, never the active tool (FR-019e). State and actions
 * of `phoneReadAloudStore`.
 */
export interface SurfaceReadAloud {
  status: ReadAloudPhoneStatus
  rate: ReadAloudRate
  start: () => void
  stop: () => void
  togglePlayPause: () => void
  cycleRate: () => void
}

/**
 * Spec 020-5: Search in the book — the computer's `bookSearchStore` through the format's `BookSearchSurface`
 * (`useReaderSearch`); the sheet and the match bar read the store itself.
 */
export interface SurfaceSearch {
  /** Hits are painted (from the sheet's opening until Clear); the match bar shows while the sheet is closed. */
  active: boolean
  /** Search `query` (Enter / the Search button); the same query again moves to the next match. */
  submit: (query: string) => void
  /** Search off: the hits are cleared and the results dropped. */
  clear: () => void
}

/** Spec 020-5: the range Word count counts as "this chapter" / "this page" (null: TXT, one flow). */
export interface SurfaceWordCountRange {
  kind: 'chapter'
  from: number
  to: number
  label: string
  /** "This page" for a PDF without an outline (R12). */
  labelKind: 'chapter' | 'page'
}

/** Which Appearance sections take effect in this format (FR-013). */
export interface SurfaceAppearance {
  text: boolean
  view: boolean
  zoom: boolean
}

export interface SurfaceZoom {
  percent: number
  step: (direction: 1 | -1) => void
  fit: () => void
  /** Spec 020-3: a two-finger pinch while a Draw tool is active — remember the zoom, then scale it toward the fingers. */
  pinchBegin: () => void
  pinchTo: (scale: number, client: { x: number; y: number }) => void
  /** Spec 020-3: a two-finger pan — the page follows the fingers. */
  panBy: (dx: number, dy: number) => void
}

/**
 * Spec 020-9 (TXT only): editing the text — the computer's `txtDocumentStore` (its history, its save loop). The chip
 * shows `undo` / `redo` and the save line; the screen calls `begin` / `end` when the Edit tool is picked / left.
 */
export interface SurfaceTxtEdit {
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  saveStatus: 'saved' | 'dirty' | 'saving' | 'error'
  saveError: string | null
  retrySave: () => void
  /** Focus the text with the caret at the first line on screen (the keyboard opens). */
  begin: () => void
  /** Let go of the text and save what is pending now (a failure stays in the save line). */
  end: () => void
}

export interface ReadingSurface {
  format: SurfaceFormat
  view: SurfaceView
  /** EPUB / PDF only (FR-013, FR-013a); keeps the position. */
  setView?: (view: SurfaceView) => void

  place: Place
  /** `place` as the bottom bar shows it. */
  placeText: { name: string | null; detail: string }
  progress: number
  goToProgress: (fraction: number) => void
  /** Page view only; false when there is no page that way. */
  turn?: (direction: 'next' | 'prev') => boolean
  toc: readonly EpubTocItem[]
  activeTocId: string | null
  activeTocHref?: string
  goToToc: (item: EpubTocItem) => void

  /** Absent for TXT (FR-015a). */
  bookmarks?: SurfaceBookmarks

  marks: readonly ReaderHighlightBase[]
  openMark: (id: string) => void
  jumpToMark: (id: string) => void
  activeMark: ActiveMark | null

  selection: SurfaceSelection | null
  /** Drops the native / renderer selection. */
  clearSelection: () => void
  lastColorHex: string
  /** Spec 020-1 FR-003d: the ONE current mark colour of this format (selection bar and Mark text tool options). */
  setMarkColor: (hex: string) => void
  /** Spec 020-1: the Tools panel's availability per tool. */
  tools: SurfaceTools
  /** Spec 020-3: PDF only. */
  drawing?: SurfaceDrawing
  /** Spec 020-4: PDF only. */
  typewriter?: SurfaceTypewriter
  /** Spec 020-6: every text format. */
  readAloud?: SurfaceReadAloud
  /** Spec 020-9: TXT only. */
  txtEdit?: SurfaceTxtEdit
  /** Spec 020-5: every format. */
  search: SurfaceSearch
  /** Spec 020-5: the current chapter for Word count (null for TXT). */
  wordCountRange: SurfaceWordCountRange | null

  appearance: SurfaceAppearance
  zoom?: SurfaceZoom
  /** PDF Page view zoomed: which page edges show; null when the page fits. */
  zoomEdge?: () => ZoomEdge | null
  isMarkAt?: (x: number, y: number) => boolean
}

export const MARK_STYLES: readonly MarkKind[] = LINE_MARK_KINDS
