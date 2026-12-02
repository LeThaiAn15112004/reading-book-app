/**
 * The phone reader's reading surface (spec 019, FR-020 – FR-023; `specs/019-mobile-reader-redesign/contracts/
 * reading-surface.md`): ONE object answering, for the open format, everything the phone chrome needs. Built by
 * `useReadingSurface` — the only place in `screens/Reader/phone/**` that branches on the book's format.
 */
import {
  LINE_MARK_KINDS,
  type LineMarkKind,
  type PhoneToolId,
  type TextMarkKind,
  type Place,
  type ReaderBookmark,
  type ReaderHighlightBase,
  type ToolAvailability,
  type ZoomEdge,
} from '@core'
import type { EpubTocItem } from '../../../../components/reader/renderers/epub'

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

  appearance: SurfaceAppearance
  zoom?: SurfaceZoom
  /** PDF Page view zoomed: which page edges show; null when the page fits. */
  zoomEdge?: () => ZoomEdge | null
  isMarkAt?: (x: number, y: number) => boolean
}

export const MARK_STYLES: readonly MarkKind[] = LINE_MARK_KINDS
