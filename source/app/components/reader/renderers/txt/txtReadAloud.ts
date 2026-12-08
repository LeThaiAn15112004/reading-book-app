/**
 * Read Aloud on the TXT surface (spec 020-6 research R18): the read-aloud sections are core `readAloudBlocks` (runs of
 * whole paragraphs) of the canonical text, each split into sentences by core `segmentSectionText`, with ABSOLUTE
 * offsets — the offsets TXT marks use. The sentence being read is marked with a CSS Custom Highlight on the backdrop's
 * text (the layer that paints the marks under the transparent textarea): transient, never a note, never stored.
 *
 * `createTxtReadAloudModel` is pure (no DOM; tested in the Mobile suite); `useTxtReadAloud` binds it to the renderer.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { readAloudBlocks, segmentSectionText, type ReadAloudBlock } from '@core'
import type { ReadAloudCursor, ReadAloudMode, ReadAloudSection, ReadAloudSurfaceApi } from '../readAloud'
import { paintReadAloudRange, rangeVisibleIn, recogniseReadAloudLang, scrollRangeIntoView } from '../readAloudDom'
import { offsetAtClientY, rangeForOffsets } from './txtGeometry'

export interface TxtReadAloudSentence {
  /** Absolute UTF-16 offsets into the text. */
  start: number
  end: number
  text: string
}

export interface TxtReadAloudSection {
  index: number
  start: number
  end: number
  lang: string
  sentences: TxtReadAloudSentence[]
}

export interface TxtReadAloudModel {
  readonly text: string
  readonly count: number
  section(index: number): TxtReadAloudSection | null
  /** The block holding `offset`, or the first one after it; null past the last block. */
  blockAt(offset: number): number | null
  /** The block of `offset` and its first sentence that ends after `offset` (the first one at least partly there). */
  locate(offset: number): { block: number; sentence: number } | null
}

export function createTxtReadAloudModel(
  text: string,
  langOf: (text: string) => string = (t) => recogniseReadAloudLang(t),
): TxtReadAloudModel {
  const blocks: ReadAloudBlock[] = readAloudBlocks(text)
  const cache = new Map<number, TxtReadAloudSection>()
  const section = (index: number): TxtReadAloudSection | null => {
    const block = blocks[index]
    if (!block) return null
    const cached = cache.get(index)
    if (cached) return cached
    const slice = text.slice(block.start, block.end)
    const lang = langOf(slice)
    const sentences = segmentSectionText(slice, lang).map((s) => ({
      start: block.start + s.start,
      end: block.start + s.end,
      text: s.text,
    }))
    const built = { index, start: block.start, end: block.end, lang, sentences }
    cache.set(index, built)
    return built
  }
  const blockAt = (offset: number): number | null => {
    let lo = 0
    let hi = blocks.length - 1
    let found: number | null = null
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (blocks[mid]!.end > offset) {
        found = mid
        hi = mid - 1
      } else {
        lo = mid + 1
      }
    }
    return found
  }
  return {
    text,
    count: blocks.length,
    section,
    blockAt,
    locate(offset) {
      const block = blockAt(offset)
      if (block === null) return null
      const sentences = section(block)!.sentences
      const at = sentences.findIndex((s) => s.end > offset)
      return { block, sentence: at < 0 ? sentences.length : at }
    },
  }
}

function sectionOf(model: TxtReadAloudSection, startIndex: number, endIndex: number): ReadAloudSection {
  return { spineIndex: model.index, lang: model.lang, segments: model.sentences.map((s) => s.text), startIndex, endIndex }
}

export interface TxtReadAloudDeps {
  scrollerRef: MutableRefObject<HTMLElement | null>
  /** The backdrop while it holds the same text as the box; null while it trails a burst of typing. */
  measure: () => { backdrop: HTMLElement } | null
  /** The text the box and the document model agree on. */
  textRef: MutableRefObject<string>
  /** Text offset of the first line at the top of the view. */
  readingOffset: () => number
  scrollToOffset: (offset: number) => void
  /** Changes whenever the backdrop is re-rendered (its text nodes are new: the mark is painted again). */
  paintKey: unknown
}

/** The TXT renderer's `ReadAloudSurfaceApi` (contract read-aloud-surface.md). */
export function useTxtReadAloud(deps: TxtReadAloudDeps): ReadAloudSurfaceApi {
  const depsRef = useRef(deps)
  depsRef.current = deps
  const modelRef = useRef<TxtReadAloudModel | null>(null)
  const cursorRef = useRef<ReadAloudCursor | null>(null)
  /** The section `nextReadAloudSection` showed: the next `section` read answers it even if the view cannot scroll. */
  const pinnedRef = useRef<number | null>(null)

  const api = useMemo<ReadAloudSurfaceApi & { paint: () => void }>(() => {
    const model = (): TxtReadAloudModel => {
      const text = depsRef.current.textRef.current
      if (modelRef.current?.text !== text) modelRef.current = createTxtReadAloudModel(text)
      return modelRef.current
    }
    const rangeOf = (cursor: ReadAloudCursor): Range | null => {
      const m = depsRef.current.measure()
      const sentence = model().section(cursor.spineIndex)?.sentences[cursor.index]
      if (!m || !sentence) return null
      return rangeForOffsets(m.backdrop, sentence.start, sentence.end, depsRef.current.textRef.current)
    }
    const paint = () => {
      const cursor = cursorRef.current
      paintReadAloudRange(cursor ? rangeOf(cursor) : null)
    }
    return {
      paint,
      getReadAloudSegments(mode: ReadAloudMode) {
        const pinned = pinnedRef.current
        pinnedRef.current = null
        const m = model()
        if (mode === 'section' && pinned !== null) {
          const shown = m.section(pinned)
          return shown ? sectionOf(shown, 0, shown.sentences.length) : null
        }
        const offset = depsRef.current.readingOffset()
        const at = m.locate(offset)
        if (!at) return null
        const shown = m.section(at.block)!
        if (mode === 'section') return sectionOf(shown, 0, shown.sentences.length)
        let end = shown.sentences.length
        const scroller = depsRef.current.scrollerRef.current
        const measured = depsRef.current.measure()
        if (mode === 'viewport' && scroller && measured) {
          const bottom = offsetAtClientY(measured.backdrop, scroller.getBoundingClientRect().bottom - 1, m.text)
          const after = shown.sentences.findIndex((s) => s.start >= bottom)
          if (after >= 0) end = after
        }
        return sectionOf(shown, at.sentence, Math.max(at.sentence, end))
      },
      async getReadAloudSectionAt(index: number) {
        const shown = Number.isInteger(index) && index >= 0 ? model().section(index) : null
        return shown ? sectionOf(shown, 0, shown.sentences.length) : null
      },
      getReadAloudSectionCount: () => model().count,
      async nextReadAloudSection() {
        const m = model()
        const from = pinnedRef.current ?? m.blockAt(depsRef.current.readingOffset()) ?? m.count
        const next = from + 1
        const block = m.section(next)
        if (!block) return
        pinnedRef.current = next
        depsRef.current.scrollToOffset(block.start)
      },
      async setReadAloudCursor(cursor: ReadAloudCursor | null) {
        cursorRef.current = cursor
        if (cursor) {
          const range = rangeOf(cursor)
          const scroller = depsRef.current.scrollerRef.current
          if (range && scroller) scrollRangeIntoView(range, scroller)
        }
        paint()
      },
      isReadAloudCursorVisible() {
        const cursor = cursorRef.current
        const scroller = depsRef.current.scrollerRef.current
        const range = cursor ? rangeOf(cursor) : null
        return !range || !scroller || rangeVisibleIn(range, scroller)
      },
    }
  }, [])

  // New backdrop text nodes: paint the mark again on them.
  useLayoutEffect(() => {
    if (cursorRef.current) api.paint()
  }, [api, deps.paintKey])
  useEffect(
    () => () => {
      if (cursorRef.current) paintReadAloudRange(null)
    },
    [],
  )
  return api
}
