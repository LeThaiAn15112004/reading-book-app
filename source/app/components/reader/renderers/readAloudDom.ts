/**
 * Spec 020-6 (research R16 – R19): what the PDF, TXT and Markdown renderers share to read aloud in the app's own
 * document — the section language when nothing declares one, the sentence mark (the EPUB one: CSS Custom Highlight,
 * nothing written into the DOM) and the "is it on screen / bring it on screen" geometry against a scroll container.
 */
import { resolveRunLanguage, scriptRuns, type ScriptRun } from '@core'
import { paintReadAloudHighlight } from './epub/readAloud/epubReadAloudDom'

/**
 * A section's language (research R16 table): `declared` when there is one (a PDF's `/Lang`), else the language
 * recognised from its longest script run (core `resolveRunLanguage`, spec 020-5). Latin text that is not recognised as
 * Vietnamese reads in English; another unrecognised script answers '' and the stores fall back.
 */
export function recogniseReadAloudLang(text: string, declared = ''): string {
  const given = declared.trim()
  if (given) return given
  let best: ScriptRun | null = null
  for (const run of scriptRuns(text)) if (!best || run.end - run.start > best.end - best.start) best = run
  if (!best) return ''
  const lang = resolveRunLanguage(best, text.slice(best.start, best.end))
  if (lang === 'und-Latn') return 'en'
  return lang.startsWith('und') ? '' : lang
}

/** Marks the sentence being read in the app's document (one mark at a time); null clears it. */
export function paintReadAloudRange(range: Range | null): void {
  paintReadAloudHighlight(document, range)
}

/** The ratio of the container's on-screen size to its layout size (the Reader zoom scales it with a transform). */
function scaleOf(root: HTMLElement): number {
  const box = root.getBoundingClientRect()
  return root.offsetHeight > 0 && box.height > 0 ? box.height / root.offsetHeight : 1
}

/** Some of `range` is inside the container's visible box. */
export function rangeVisibleIn(range: Range, root: HTMLElement): boolean {
  const box = root.getBoundingClientRect()
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.width === 0 && rect.height === 0) continue
    if (rect.bottom > box.top && rect.top < box.bottom && rect.right > box.left && rect.left < box.right) return true
  }
  return false
}

/** Brings `range` to the upper third of the container unless it is already visible. */
export function scrollRangeIntoView(range: Range, root: HTMLElement): void {
  if (rangeVisibleIn(range, root)) return
  const box = root.getBoundingClientRect()
  const top = range.getBoundingClientRect().top
  root.scrollTop += (top - box.top - box.height / 3) / scaleOf(root)
}

/** Puts an element's top at the top of the container. */
export function scrollElementToTop(element: Element, root: HTMLElement): void {
  root.scrollTop += (element.getBoundingClientRect().top - root.getBoundingClientRect().top) / scaleOf(root)
}

/**
 * The span of sentences of one section on screen: `start` = the first one at least partly visible (or below the top),
 * `end` (exclusive) = the first one entirely below the bottom. `rangeAt(i)` null = cannot measure: counted as visible.
 */
export function visibleSpan(
  count: number,
  rangeAt: (index: number) => Range | null,
  root: HTMLElement,
): { start: number; end: number } {
  const box = root.getBoundingClientRect()
  let start = count
  for (let i = 0; i < count; i++) {
    const rect = rangeAt(i)?.getBoundingClientRect()
    if (!rect || rect.bottom > box.top) {
      start = i
      break
    }
  }
  let end = count
  for (let i = start; i < count; i++) {
    const rect = rangeAt(i)?.getBoundingClientRect()
    if (rect && rect.top >= box.bottom) {
      end = i
      break
    }
  }
  return { start, end: Math.max(start, end) }
}
