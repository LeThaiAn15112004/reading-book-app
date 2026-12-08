/**
 * Read Aloud on the PDF surface (spec 020-6 research R17): a read-aloud section is a page (0-based). Its text is the
 * page's pdf.js text content joined by the rule the text layer and search use (core `pdfPageText`): from the rendered
 * text layer when the page is drawn (`buildPdfTextLayerIndex`), else from `page.getTextContent()` without drawing. The
 * sentences are core `segmentSectionText`'s; a page with no text (a scan) is an empty section, so readers skip it. The
 * language is the document's `/Lang`, else recognised from the page text. The sentence being read is a CSS Custom
 * Highlight on the page's text layer (transparent glyphs over the canvas, as search paints its hits). Follow: Page
 * view goes to the page; Scroll view (or a zoomed page) scrolls the sentence into view. Nothing is stored.
 */
import { pdfPageText, segmentSectionText, type PdfTextItemLike, type ReadAloudSegment } from '@core'
import { rangeForMatch, type SectionTextIndex } from '../epub/search/epubSearchDom'
import type { ReadAloudCursor, ReadAloudMode, ReadAloudSection, ReadAloudSurfaceApi } from '../readAloud'
import { paintReadAloudRange, rangeVisibleIn, recogniseReadAloudLang, scrollRangeIntoView, visibleSpan } from '../readAloudDom'
import { buildPdfTextLayerIndex } from './pdfSearchDom'

/** The page text as the text layer shows it (`pdfPageText`, the rule search and the book index use). */
export function pdfReadAloudPageText(items: readonly PdfTextItemLike[]): string {
  return pdfPageText(items)
}

/** What the renderer gives the read-aloud surface; read on every call (it changes as the reader moves). */
export interface PdfReadAloudContext {
  /** The open document (null while loading); a page is read with `getPage(n).getTextContent()`. */
  doc: { numPages: number; getPage(pageNumber: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }> } | null
  /** The catalog `/Lang`, '' when absent. */
  docLang: string
  pageCount: number
  /** 0-based page reported as current. */
  current: number
  /** Page view (one spread at a time) vs Scroll view. */
  paged: boolean
  /** The rendered text layer of 0-based `index`, or null. */
  textLayer(index: number): HTMLElement | null
  scrollRoot: HTMLElement | null
  /** Shows 0-based page `index` (Page view: its spread; Scroll view: scrolled to its top). */
  scrollToIndex(index: number): void
  /** Resolves once page `index` has an up-to-date text layer (or after a timeout). */
  waitForTextLayer(index: number): Promise<void>
}

interface PageText {
  text: string
  lang: string
  segments: ReadAloudSegment[]
}

export interface PdfReadAloud extends ReadAloudSurfaceApi {
  /** A page's text layer was (re)drawn: paint the mark again. */
  repaint(): void
  /** The document closed: forget everything. */
  reset(): void
}

export function createPdfReadAloud(context: () => PdfReadAloudContext | null): PdfReadAloud {
  /** Page texts read off-screen, for the document they were read from. */
  let cacheDoc: unknown = null
  const offscreen = new Map<number, PageText>()
  let cursor: ReadAloudCursor | null = null

  const build = (text: string, docLang: string): PageText => {
    const lang = recogniseReadAloudLang(text, docLang)
    return { text, lang, segments: segmentSectionText(text, lang) }
  }

  /** The live text of a drawn page with its index (for ranges), or null when the page has no text layer. */
  const live = (ctx: PdfReadAloudContext, index: number): (PageText & { index: SectionTextIndex }) | null => {
    const layer = ctx.textLayer(index)
    if (!layer) return null
    const textIndex = buildPdfTextLayerIndex(layer)
    const cached = offscreen.get(index)
    const data = cached && cached.text === textIndex.text ? cached : build(textIndex.text, ctx.docLang)
    return { ...data, index: textIndex }
  }

  const readPage = async (ctx: PdfReadAloudContext, index: number): Promise<PageText> => {
    const shown = live(ctx, index)
    if (shown) return shown
    if (cacheDoc !== ctx.doc) {
      cacheDoc = ctx.doc
      offscreen.clear()
    }
    const cached = offscreen.get(index)
    if (cached) return cached
    const page = await ctx.doc!.getPage(index + 1)
    const content = await page.getTextContent()
    const data = build(pdfReadAloudPageText(content.items as PdfTextItemLike[]), ctx.docLang)
    offscreen.set(index, data)
    return data
  }

  const sectionOf = (index: number, data: PageText, start: number, end: number): ReadAloudSection => ({
    spineIndex: index,
    lang: data.lang,
    segments: data.segments.map((s) => s.text),
    startIndex: start,
    endIndex: end,
  })

  const rangeOf = (ctx: PdfReadAloudContext, at: ReadAloudCursor): Range | null => {
    const shown = live(ctx, at.spineIndex)
    const segment = shown?.segments[at.index]
    return shown && segment ? rangeForMatch(document, shown.index, segment) : null
  }

  const paint = () => {
    const ctx = context()
    paintReadAloudRange(ctx && cursor ? rangeOf(ctx, cursor) : null)
  }

  return {
    repaint: () => {
      if (cursor) paint()
    },
    reset: () => {
      cursor = null
      cacheDoc = null
      offscreen.clear()
      paintReadAloudRange(null)
    },
    getReadAloudSegments(mode: ReadAloudMode) {
      const ctx = context()
      if (!ctx || ctx.pageCount === 0) return null
      const index = ctx.current
      const shown = live(ctx, index)
      // Not drawn yet: what was read of it off-screen, else an empty page (readers move on to the next one).
      const data = shown ?? offscreen.get(index) ?? { text: '', lang: '', segments: [] }
      const count = data.segments.length
      if (mode === 'section' || !shown || !ctx.scrollRoot) return sectionOf(index, data, 0, count)
      const span = visibleSpan(count, (i) => rangeForMatch(document, shown.index, shown.segments[i]!), ctx.scrollRoot)
      return sectionOf(index, data, span.start, mode === 'viewport' ? span.end : count)
    },
    async getReadAloudSectionAt(index: number) {
      const ctx = context()
      if (!ctx?.doc || !Number.isInteger(index) || index < 0 || index >= ctx.pageCount) return null
      try {
        const data = await readPage(ctx, index)
        return sectionOf(index, data, 0, data.segments.length)
      } catch {
        // A page that cannot be read is skipped, never the end.
        return { spineIndex: index, lang: '', segments: [], startIndex: 0, endIndex: 0 }
      }
    },
    getReadAloudSectionCount: () => context()?.pageCount ?? 0,
    async nextReadAloudSection() {
      const ctx = context()
      if (!ctx || ctx.current + 1 >= ctx.pageCount) return
      const next = ctx.current + 1
      ctx.scrollToIndex(next)
      await ctx.waitForTextLayer(next)
    },
    async setReadAloudCursor(next: ReadAloudCursor | null) {
      cursor = next
      const ctx = context()
      if (!ctx || !next) {
        paint()
        return
      }
      const range = rangeOf(ctx, next)
      const onScreen = range && ctx.scrollRoot ? rangeVisibleIn(range, ctx.scrollRoot) : false
      if (!onScreen) {
        // Page view shows the sentence's page; Scroll view (or a zoomed page) scrolls the sentence to the upper third.
        if (ctx.current !== next.spineIndex || !range) {
          ctx.scrollToIndex(next.spineIndex)
          await ctx.waitForTextLayer(next.spineIndex)
          if (cursor !== next) return
        }
        const after = context()
        const placed = after ? rangeOf(after, next) : null
        if (placed && after?.scrollRoot) scrollRangeIntoView(placed, after.scrollRoot)
      }
      if (cursor === next) paint()
    },
    isReadAloudCursorVisible() {
      const ctx = context()
      if (!cursor || !ctx?.scrollRoot) return true
      const range = rangeOf(ctx, cursor)
      // Its page is not drawn: off screen (Scroll view) or another spread (Page view).
      if (!range) return false
      return rangeVisibleIn(range, ctx.scrollRoot)
    },
  }
}
