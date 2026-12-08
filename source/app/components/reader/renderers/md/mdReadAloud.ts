/**
 * Read Aloud on the Markdown surface (spec 020-6 research R19): a read-aloud section is one `splitMdSource` piece — the
 * renderer mounts them one by one, each in `[data-md-seg="<index>"]`. Its text is the piece's RENDERED text, built by the
 * same walk as an EPUB section (`buildNodeTextIndex`) and split by core `segmentSectionText`, so the words read are the
 * words shown (never `#` / `*` markers or link URLs). A piece not mounted yet is mounted first (as a heading jump does),
 * so the queued text is always the live text. The sentence being read is a CSS Custom Highlight; nothing is stored.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { segmentSectionText, type ReadAloudSegment } from '@core'
import { buildNodeTextIndex, rangeForMatch, type SectionTextIndex } from '../epub/search/epubSearchDom'
import type { ReadAloudCursor, ReadAloudMode, ReadAloudSection, ReadAloudSurfaceApi } from '../readAloud'
import {
  paintReadAloudRange,
  rangeVisibleIn,
  recogniseReadAloudLang,
  scrollElementToTop,
  scrollRangeIntoView,
  visibleSpan,
} from '../readAloudDom'

/** How long a read waits for the pieces before it to mount (they mount one per tick). */
const MOUNT_WAIT_MS = 5000

interface PieceText {
  index: SectionTextIndex
  lang: string
  segments: ReadAloudSegment[]
}

export interface MdReadAloudDeps {
  articleRef: MutableRefObject<HTMLElement | null>
  scrollerRef: MutableRefObject<HTMLElement | null>
  /** Pieces mounted now, of `total`. */
  mounted: number
  total: number
  setMounted: Dispatch<SetStateAction<number>>
  /** A different document: every piece's text is read again. */
  source: string
}

/** The Markdown surface's read-aloud api: the shared contract + the chapter line of a piece. */
export type MdReadAloudApi = ReadAloudSurfaceApi & {
  /** The text of the last heading at or before piece `index` (the phone's chapter line), null before the first one. */
  readAloudSectionHeading: (index: number) => string | null
}

/** The Markdown renderer's `ReadAloudSurfaceApi` (contract read-aloud-surface.md). */
export function useMdReadAloud(deps: MdReadAloudDeps): MdReadAloudApi {
  const depsRef = useRef(deps)
  depsRef.current = deps
  const cacheRef = useRef(new Map<number, { element: Element; data: PieceText }>())
  const cursorRef = useRef<ReadAloudCursor | null>(null)
  const pinnedRef = useRef<number | null>(null)

  const api = useMemo<MdReadAloudApi & { paint: () => void }>(() => {
    const pieceElement = (index: number): HTMLElement | null =>
      depsRef.current.articleRef.current?.querySelector<HTMLElement>(`[data-md-seg="${index}"]`) ?? null

    const pieceText = (index: number): PieceText | null => {
      const element = pieceElement(index)
      if (!element) return null
      const cached = cacheRef.current.get(index)
      if (cached && cached.element === element) return cached.data
      const textIndex = buildNodeTextIndex(element)
      const lang = recogniseReadAloudLang(textIndex.text, element.closest('[lang]')?.getAttribute('lang') ?? '')
      const data = { index: textIndex, lang, segments: segmentSectionText(textIndex.text, lang) }
      cacheRef.current.set(index, { element, data })
      return data
    }

    /** Mounts the pieces up to `index` and waits for them (false when it never came). */
    const mountUpTo = async (index: number): Promise<boolean> => {
      if (depsRef.current.mounted > index) return true
      depsRef.current.setMounted((m) => Math.max(m, index + 1))
      const until = performance.now() + MOUNT_WAIT_MS
      while (depsRef.current.mounted <= index && performance.now() < until) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      return depsRef.current.mounted > index
    }

    const rangeOf = (cursor: ReadAloudCursor): Range | null => {
      const data = pieceText(cursor.spineIndex)
      const segment = data?.segments[cursor.index]
      return data && segment ? rangeForMatch(document, data.index, segment) : null
    }

    /** The first mounted piece whose bottom is below the view's top. */
    const shownPiece = (): number | null => {
      const scroller = depsRef.current.scrollerRef.current
      const article = depsRef.current.articleRef.current
      if (!scroller || !article) return null
      const top = scroller.getBoundingClientRect().top
      const pieces = article.querySelectorAll<HTMLElement>('[data-md-seg]')
      for (const element of Array.from(pieces)) {
        if (element.getBoundingClientRect().bottom > top) return Number(element.dataset.mdSeg)
      }
      return null
    }

    const sectionOf = (index: number, data: PieceText, start: number, end: number): ReadAloudSection => ({
      spineIndex: index,
      lang: data.lang,
      segments: data.segments.map((s) => s.text),
      startIndex: start,
      endIndex: end,
    })

    const paint = () => {
      const cursor = cursorRef.current
      paintReadAloudRange(cursor ? rangeOf(cursor) : null)
    }

    return {
      paint,
      readAloudSectionHeading(index: number) {
        const article = depsRef.current.articleRef.current
        if (!article) return null
        let found: string | null = null
        for (const heading of Array.from(article.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))) {
          const piece = Number(heading.closest<HTMLElement>('[data-md-seg]')?.dataset.mdSeg ?? NaN)
          if (!(piece <= index)) break
          const text = (heading.textContent ?? '').trim()
          if (text) found = text
        }
        return found
      },
      getReadAloudSegments(mode: ReadAloudMode) {
        const pinned = pinnedRef.current
        pinnedRef.current = null
        const index = mode === 'section' && pinned !== null ? pinned : shownPiece()
        if (index === null) return null
        const data = pieceText(index)
        if (!data) return null
        const count = data.segments.length
        const scroller = depsRef.current.scrollerRef.current
        if (mode === 'section' || !scroller) return sectionOf(index, data, 0, count)
        const span = visibleSpan(count, (i) => rangeForMatch(document, data.index, data.segments[i]!), scroller)
        return sectionOf(index, data, span.start, mode === 'viewport' ? span.end : count)
      },
      async getReadAloudSectionAt(index: number) {
        if (!Number.isInteger(index) || index < 0 || index >= depsRef.current.total) return null
        const data = (await mountUpTo(index)) ? pieceText(index) : null
        return data
          ? sectionOf(index, data, 0, data.segments.length)
          : { spineIndex: index, lang: '', segments: [], startIndex: 0, endIndex: 0 }
      },
      getReadAloudSectionCount: () => depsRef.current.total,
      async nextReadAloudSection() {
        const from = pinnedRef.current ?? shownPiece()
        const next = (from ?? -1) + 1
        if (next >= depsRef.current.total || !(await mountUpTo(next))) return
        const element = pieceElement(next)
        const scroller = depsRef.current.scrollerRef.current
        if (!element || !scroller) return
        pinnedRef.current = next
        scrollElementToTop(element, scroller)
      },
      async setReadAloudCursor(cursor: ReadAloudCursor | null) {
        cursorRef.current = cursor
        if (cursor && (await mountUpTo(cursor.spineIndex)) && cursorRef.current === cursor) {
          const range = rangeOf(cursor)
          const scroller = depsRef.current.scrollerRef.current
          if (range && scroller) scrollRangeIntoView(range, scroller)
        }
        if (cursorRef.current === cursor) paint()
      },
      isReadAloudCursorVisible() {
        const cursor = cursorRef.current
        const scroller = depsRef.current.scrollerRef.current
        const range = cursor ? rangeOf(cursor) : null
        return !range || !scroller || rangeVisibleIn(range, scroller)
      },
    }
  }, [])

  // A different document: nothing cached is valid, and the mark goes.
  useEffect(() => {
    cacheRef.current.clear()
    cursorRef.current = null
    pinnedRef.current = null
    paintReadAloudRange(null)
  }, [deps.source])
  // Pieces mounting (or re-rendering) bring new text nodes: paint the mark again.
  useLayoutEffect(() => {
    if (cursorRef.current) api.paint()
  })
  useEffect(
    () => () => {
      if (cursorRef.current) paintReadAloudRange(null)
    },
    [],
  )
  return api
}
