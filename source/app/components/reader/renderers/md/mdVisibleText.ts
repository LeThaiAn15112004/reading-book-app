/**
 * The visible text of a Markdown book, for the search index and Word count on both hosts (spec 020-5, research R5).
 *
 * It parses with the SAME pipeline `MdRenderer` gives react-markdown — remark (`unified` + `remark-parse`, the parser
 * react-markdown runs) with `remark-gfm`, raw HTML dropped (`skipHtml`) — so the words counted and searched are the
 * words the reader shows: never `#` / `*` markers, link URLs or image alt text.
 *
 * One paragraph per heading, paragraph, table cell and code block, in document order. `chapterIndex` is the number of
 * headings before it (0 = before the first heading), so heading `i` (0-based) starts section `i + 1`. `offset` is the
 * block's offset in the source text.
 */
import type { TextParagraph } from '@core'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  position?: { start: { offset?: number } }
}

/** Blocks whose inline text is one paragraph. */
const TEXT_BLOCKS = new Set(['heading', 'paragraph', 'tableCell'])
/** Inline nodes that never show text (an image's alt, raw HTML, a footnote marker). */
const SILENT_INLINE = new Set(['image', 'imageReference', 'html', 'footnoteReference', 'definition'])

function inlineText(node: MdNode): string {
  if (SILENT_INLINE.has(node.type)) return ''
  if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? ''
  if (node.type === 'break') return ' '
  return (node.children ?? []).map(inlineText).join('')
}

const processor = unified().use(remarkParse).use(remarkGfm)

export function mdVisibleParagraphs(source: string): TextParagraph[] {
  const tree = processor.runSync(processor.parse(source)) as MdNode
  const paragraphs: TextParagraph[] = []
  let headings = 0

  const emit = (node: MdNode, text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (clean) paragraphs.push({ chapterIndex: headings, offset: node.position?.start.offset ?? 0, text: clean })
  }

  const visit = (node: MdNode) => {
    if (node.type === 'html' || node.type === 'definition') return
    if (node.type === 'heading') headings += 1
    if (TEXT_BLOCKS.has(node.type)) {
      emit(node, inlineText(node))
      return
    }
    if (node.type === 'code') {
      emit(node, node.value ?? '')
      return
    }
    for (const child of node.children ?? []) visit(child)
  }

  visit(tree)
  return paragraphs
}
