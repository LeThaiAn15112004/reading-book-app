/**
 * The phone's text marks (spec 020-2, `specs/020-phone-reader-tools/020-2-more-text-marks/contracts/text-marks.md`):
 * which mark kinds are made in one step (the LINE kinds, freely switched in the mark panel) and which need their text
 * first (Replace / Insert, kept for life), how that text is normalized, and what the computer's Insert row looks like
 * for each format — a caret at the end of the selection in PDF and Markdown, the selected range in EPUB and TXT
 * (research R1). Pure: the phone reading surface builds the marks through the shared stores.
 */
import type { PhoneSurfaceFormat } from './phone-reader-tools.js'

/** Made in one tap; the mark panel switches among them (FR-011a). */
export const LINE_MARK_KINDS = ['highlight', 'underline', 'squiggly', 'strikethrough'] as const
/** Made only with their text (FR-011b); never switched to or from (FR-011a). */
export const TEXT_MARK_KINDS = ['replace', 'insert'] as const

export type LineMarkKind = (typeof LINE_MARK_KINDS)[number]
export type TextMarkKind = (typeof TEXT_MARK_KINDS)[number]

export function isLineMarkKind(kind: string): kind is LineMarkKind {
  return (LINE_MARK_KINDS as readonly string[]).includes(kind)
}

export function isTextMarkKind(kind: string): kind is TextMarkKind {
  return (TEXT_MARK_KINDS as readonly string[]).includes(kind)
}

/** The text of a Replace / Insert mark: leading / trailing whitespace removed, inner text untouched; null = no mark. */
export function normalizeMarkText(text: string): string | null {
  const trimmed = text.trim()
  return trimmed ? trimmed : null
}

/** The computer's Insert row for the format (FR-011e): a caret point (PDF, Markdown) or the selected range (EPUB, TXT). */
export function insertShapeFor(format: PhoneSurfaceFormat): 'caret' | 'range' {
  return format === 'pdf' || format === 'md' ? 'caret' : 'range'
}

/** Insert marks are always made in the computer's caret pink (FR-011d; equals `INSERT_CARET_COLOR` / `MD_INSERT_CARET_COLOR`). */
export const INSERT_MARK_COLOR = '#ec407a'

/** One rect of a PDF text selection: 1-based page, normalized 0–1 box (top-left origin). */
export interface PdfSelectionRect {
  page: number
  x: number
  y: number
  width: number
  height: number
}

/** A PDF insertion point (the renderer's `PdfInsertionPoint` without its screen position). */
export interface PdfInsertPoint {
  page: number
  x: number
  lineBottom: number
  lineHeight: number
  aspect: number
}

/**
 * Where a PDF Insert caret goes for a selection: the right edge of its LAST line — the last rect of its highest page —
 * on that line's bottom, with its height; `aspect` is the page box's width / height. Null without rects or aspect.
 */
export function pdfInsertPointAtSelectionEnd(rects: readonly PdfSelectionRect[], aspect: number): PdfInsertPoint | null {
  if (!(aspect > 0) || !Number.isFinite(aspect) || rects.length === 0) return null
  const lastPage = Math.max(...rects.map((r) => r.page))
  const onPage = rects.filter((r) => r.page === lastPage)
  const last = onPage[onPage.length - 1]!
  return { page: last.page, x: last.x + last.width, lineBottom: last.y + last.height, lineHeight: last.height, aspect }
}

/** Characters of context kept on each side of a Markdown insertion point (as the computer's `insertionPointAt`). */
const MD_INSERT_CONTEXT = 32

/** The before / after text of a Markdown Insert caret placed at the END of a selection. */
export function mdInsertContextAtEnd(selection: { before: string; text: string; after: string }): { before: string; after: string } {
  return {
    before: (selection.before + selection.text).slice(-MD_INSERT_CONTEXT),
    after: selection.after.slice(0, MD_INSERT_CONTEXT),
  }
}
