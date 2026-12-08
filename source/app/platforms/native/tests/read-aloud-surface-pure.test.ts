/**
 * Spec 020-6 Phase 3E (T043, research R17 / R18): the pure pieces of the PDF and TXT read-aloud surfaces — no DOM
 * engine here (the Mobile suite runs in `node`), so the PDF text layer is a minimal node tree built by the pdf.js
 * TextLayer's own rules (a span per item with text, a `<br>` after every `hasEOL` item).
 */
import { describe, expect, it } from 'vitest'
import { segmentSectionText } from '@core'
import { buildPdfTextLayerIndex } from '../../../components/reader/renderers/pdf/pdfSearchDom'
import { pdfReadAloudPageText } from '../../../components/reader/renderers/pdf/pdfReadAloud'
import { createTxtReadAloudModel } from '../../../components/reader/renderers/txt/txtReadAloud'

type FakeNode = {
  nodeType: number
  localName?: string
  data?: string
  length?: number
  firstChild: FakeNode | null
  nextSibling: FakeNode | null
}

function element(localName: string, children: FakeNode[] = []): FakeNode {
  const node: FakeNode = { nodeType: 1, localName, firstChild: children[0] ?? null, nextSibling: null }
  children.forEach((child, i) => (child.nextSibling = children[i + 1] ?? null))
  return node
}

function text(data: string): FakeNode {
  return { nodeType: 3, data, length: data.length, firstChild: null, nextSibling: null }
}

/** A text layer as pdf.js `TextLayer` renders `items`. */
function textLayerOf(items: { str?: string; hasEOL?: boolean }[]): HTMLElement {
  const children: FakeNode[] = []
  for (const item of items) {
    if (typeof item.str !== 'string') continue // marked content: no span here (its wrapper holds the next items)
    if (item.str !== '') children.push(element('span', [text(item.str)]))
    if (item.hasEOL) children.push(element('br'))
  }
  return element('div', children) as unknown as HTMLElement
}

describe('PDF: the page text read off-screen is the text layer’s text (research R17)', () => {
  const items = [
    { str: 'Chapter One', hasEOL: true },
    { str: '' , hasEOL: true },
    { str: 'It was a bright cold day in April, ' },
    { str: 'and the clocks were striking thirteen.', hasEOL: true },
    {},
    { str: 'Winston Smith hurried in. ' },
    { str: '', hasEOL: false },
    { str: 'He shut the door.' },
  ]

  it('joins items like the layer: same string, so the same sentences and the same count', () => {
    const offscreen = pdfReadAloudPageText(items)
    const layer = buildPdfTextLayerIndex(textLayerOf(items)).text
    expect(offscreen).toBe(layer)
    expect(segmentSectionText(offscreen, 'en').map((s) => s.text)).toEqual(segmentSectionText(layer, 'en').map((s) => s.text))
  })

  it('a page with no text gives no sentence (an empty section, skipped by readers)', () => {
    const empty = pdfReadAloudPageText([{ str: '', hasEOL: true }, {}])
    expect(segmentSectionText(empty, 'en')).toEqual([])
  })
})

describe('TXT: blocks, sentences and positions (research R18)', () => {
  const paragraphs = ['First paragraph. It has two sentences.', 'Second one here.', 'Third: the last. Really.']
  const source = paragraphs.join('\n\n')
  const english = () => 'en'

  it('sentences carry absolute offsets into the text', () => {
    const model = createTxtReadAloudModel(source, english)
    expect(model.count).toBe(1)
    const section = model.section(0)!
    for (const s of section.sentences) expect(source.slice(s.start, s.end).replace(/\s+/g, ' ')).toBe(s.text)
    expect(section.sentences).toHaveLength(5)
    expect(section.sentences[1]!.text.trim()).toBe('It has two sentences.')
    expect(section.sentences[4]!.text.trim()).toBe('Really.')
    expect(model.section(1)).toBeNull()
  })

  it('a long text is several blocks; each block is a section and offsets stay absolute', () => {
    const model = createTxtReadAloudModel(source, english)
    const small = createTxtReadAloudModel(source.replace(/\n\n/g, '\n\n'), english)
    expect(small.count).toBe(model.count)
    const many = createTxtReadAloudModel(Array.from({ length: 50 }, (_, i) => `Paragraph ${i} ${'word '.repeat(40)}end.`).join('\n\n'), english)
    expect(many.count).toBeGreaterThan(1)
    const second = many.section(1)!
    expect(second.start).toBeGreaterThan(0)
    expect(second.sentences[0]!.start).toBe(second.start)
    expect(many.text.slice(second.sentences[0]!.start, second.sentences[0]!.start + 9)).toBe(many.text.slice(second.start, second.start + 9))
  })

  it('offset → its block and the first sentence that ends after it; between blocks → the next block', () => {
    const many = createTxtReadAloudModel(Array.from({ length: 200 }, (_, i) => `Paragraph ${i} ${'word '.repeat(40)}end. More ${i}.`).join('\n\n'), english)
    const block = many.section(2)!
    const secondSentence = block.sentences[1]!
    expect(many.locate(secondSentence.start)).toEqual({ block: 2, sentence: 1 })
    expect(many.locate(secondSentence.start + 1)).toEqual({ block: 2, sentence: 1 })
    expect(many.locate(block.start)).toEqual({ block: 2, sentence: 0 })
    const gap = many.section(1)!.end + 1 // inside the blank line before block 2
    expect(many.blockAt(gap)).toBe(2)
    expect(many.locate(many.text.length)).toBeNull()
  })

  it('an empty text has no section', () => {
    const model = createTxtReadAloudModel('  \n\n ', english)
    expect(model.count).toBe(0)
    expect(model.locate(0)).toBeNull()
  })
})
