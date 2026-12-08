import type { TextMatch, TextMatcher } from '@core'
import { pickSectionMatch, rangeForMatch, type SectionTextIndex } from '../epub/search/epubSearchDom'

/**
 * In-book search for the TXT and Markdown surfaces (spec 020-5, T034), the way the EPUB and PDF surfaces do it: the
 * renderer rebuilds the text the index was made from, runs the SAME matcher on it, takes Main's "occurrence k of
 * chapter n" (`pickSectionMatch`), and paints the hits with the CSS Custom Highlight API — nothing is inserted into the
 * page, so a search hit never touches an annotation.
 *
 * Both surfaces live in the app's own document, one at a time, so they share one pair of highlight names.
 */

const ALL_HITS = 'rb-text-search-hit'
const CURRENT_HIT = 'rb-text-search-current'
const STYLE_ID = 'rb-text-search-highlight-style'
/** Same colours as the EPUB surface: amber for every hit, strong orange + dark text for the current one. */
const HIGHLIGHT_CSS = `
::highlight(${ALL_HITS}) { background-color: rgba(255, 196, 0, 0.4); }
::highlight(${CURRENT_HIT}) { background-color: rgba(255, 128, 0, 0.9); color: #111; }
`
/** Painting every hit of "a" in a long book would cost more than it shows: past this many, only the current one. */
export const TEXT_SEARCH_MAX_PAINTED = 2000

type HighlightRegistry = { set(name: string, value: unknown): unknown; delete(name: string): boolean }
type HighlightCtor = new (...ranges: Range[]) => { priority: number }

function registry(): { highlights: HighlightRegistry; Highlight: HighlightCtor } | null {
  const host = globalThis as unknown as { CSS?: { highlights?: HighlightRegistry }; Highlight?: HighlightCtor }
  const highlights = host.CSS?.highlights
  const Highlight = host.Highlight
  return highlights && Highlight ? { highlights, Highlight } : null
}

function ensureStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = HIGHLIGHT_CSS
  document.head.appendChild(style)
}

/** Paint `ranges` as hits and `current` on top (null = no current hit). False when the engine has no Highlight API. */
export function paintTextSearchHits(ranges: readonly Range[], current: Range | null): boolean {
  const api = registry()
  if (!api) return false
  ensureStyle()
  api.highlights.set(ALL_HITS, new api.Highlight(...ranges.slice(0, TEXT_SEARCH_MAX_PAINTED)))
  if (current) {
    const highlight = new api.Highlight(current)
    highlight.priority = 1
    api.highlights.set(CURRENT_HIT, highlight)
  } else {
    api.highlights.delete(CURRENT_HIT)
  }
  return true
}

export function clearTextSearchHits(): void {
  const api = registry()
  api?.highlights.delete(ALL_HITS)
  api?.highlights.delete(CURRENT_HIT)
}

/** DOM ranges of `matches` in `index` (matches whose ends fall on a synthetic break are left out). */
export function rangesForMatches(doc: Document, index: SectionTextIndex, matches: readonly TextMatch[]): Range[] {
  const out: Range[] = []
  for (const match of matches) {
    if (out.length >= TEXT_SEARCH_MAX_PAINTED) break
    const range = rangeForMatch(doc, index, match)
    if (range) out.push(range)
  }
  return out
}

/** The match Main numbered `occurrence` of `count` in this text (exact when both sides counted the same). */
export function pickTextMatch(matcher: TextMatcher, text: string, occurrence: number, count: number): TextMatch | null {
  return pickSectionMatch(matcher.find(text), occurrence, count)
}

// ── Markdown: the rendered text of one heading section ─────────────────────────────────────────────────────────

const ELEMENT_NODE = 1
const TEXT_NODE = 3
const HEADING = /^h[1-6]$/
/** Blocks the index sees as separate paragraphs (`mdVisibleText.ts`): a break before and after. */
const MD_BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'tr', 'td', 'th', 'table', 'blockquote', 'pre', 'hr', 'section'])
/** Never in the indexed text (`mdVisibleText.ts` drops images, raw HTML and footnote markers). */
const MD_SKIPPED = new Set(['img', 'script', 'style', 'svg', 'sup'])

/**
 * The text of the Markdown section `section` (0 = before the first heading; heading `i` opens section `i + 1`, its own
 * text included), or of every section when `section` is null — with the text nodes it came from.
 */
export function buildMdSectionIndex(root: Element, section: number | null): SectionTextIndex {
  const parts: string[] = []
  const nodes: Text[] = []
  const starts: number[] = []
  let length = 0
  let current = 0
  const inSection = () => section === null || current === section
  const append = (text: string) => {
    if (!inSection()) return
    parts.push(text)
    length += text.length
  }
  const walk = (parent: Node) => {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === TEXT_NODE) {
        const node = child as Text
        if (node.length === 0 || !inSection()) continue
        nodes.push(node)
        starts.push(length)
        append(node.data)
      } else if (child.nodeType === ELEMENT_NODE) {
        const el = child as Element
        const tag = el.localName.toLowerCase()
        if (MD_SKIPPED.has(tag) || el.closest('[aria-hidden="true"]') === el) continue
        if (HEADING.test(tag)) current += 1
        if (tag === 'br') {
          append(' ')
          continue
        }
        const block = MD_BLOCKS.has(tag)
        if (block) append('\n')
        walk(child)
        if (block) append('\n')
      }
    }
  }
  walk(root)
  return { text: parts.join(''), nodes, starts }
}

// ── TXT: the backdrop's text spans ─────────────────────────────────────────────────────────────────────────────

/** The backdrop's text with its text nodes: each span holds `text.slice(data-start, data-end)`. */
export function buildTxtBackdropIndex(backdrop: Element): SectionTextIndex {
  const nodes: Text[] = []
  const starts: number[] = []
  const parts: string[] = []
  for (const span of Array.from(backdrop.querySelectorAll<HTMLElement>('[data-start]'))) {
    const node = span.firstChild
    if (!node || node.nodeType !== TEXT_NODE) continue
    nodes.push(node as Text)
    starts.push(Number(span.dataset.start))
    parts.push((node as Text).data)
  }
  return { text: parts.join(''), nodes, starts }
}
