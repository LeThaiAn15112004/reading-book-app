import { describe, expect, it } from 'vitest'
import {
  createBlankLineDetector,
  createPartPlanner,
  createPlainTextSplitter,
  hasBlankLine,
  planParts,
  plainTextParagraphs,
  type TextParagraph,
} from '../../src/text/index'

/** The computer's rule before spec 020-5 moved it to core (extract-book-text.ts), kept here as the reference. */
function* reference(normalised: string): Generator<TextParagraph> {
  const separator = /\n[ \t]*\n/.test(normalised) ? /\n[ \t]*\n+/g : /\n+/g
  let cursor = 0
  for (const match of normalised.matchAll(separator)) {
    const end = match.index ?? 0
    const slice = normalised.slice(cursor, end)
    if (slice.trim()) yield { chapterIndex: 0, offset: cursor, text: slice }
    cursor = end + match[0].length
  }
  const tail = normalised.slice(cursor)
  if (tail.trim()) yield { chapterIndex: 0, offset: cursor, text: tail }
}

/** Every way of cutting `text` into pieces of `size` characters. */
function streamed(text: string, size: number): TextParagraph[] {
  const splitter = createPlainTextSplitter(hasBlankLine(text) ? 'blank' : 'line')
  const out: TextParagraph[] = []
  for (let i = 0; i < text.length; i += size) out.push(...splitter.push(text.slice(i, i + size)))
  out.push(...splitter.finish())
  return out
}

const SAMPLES = [
  'one\n\ntwo\n \n\nthree\n\t\nfour',
  'hard\nwrapped\nlines\nonly\n',
  '\n\n  lead\n\n\n\ntrail  \n\n',
  'a\n \n \nb\n\n\n\nc',
  'x',
  '',
  'para one line one\npara one line two\n\npara two\n\n\n',
]

describe('plainTextParagraphs (spec 020-5, the TXT rule of both hosts)', () => {
  it('is the computer’s former rule', () => {
    for (const text of SAMPLES) expect(plainTextParagraphs(text)).toEqual([...reference(text)])
  })

  it('gives the same paragraphs however the text is cut into pieces', () => {
    for (const text of SAMPLES) {
      for (const size of [1, 2, 3, 5, 7, 64]) expect(streamed(text, size)).toEqual([...reference(text)])
    }
  })

  it('finds a blank line that straddles two pieces', () => {
    const detector = createBlankLineDetector()
    expect(detector.push('abc\n  ')).toBe(false)
    expect(detector.push('\t')).toBe(false)
    expect(detector.push('\ndef')).toBe(true)
    expect(detector.found).toBe(true)

    const none = createBlankLineDetector()
    for (const piece of ['a\n', 'b\n', 'c x\n', 'd']) none.push(piece)
    expect(none.found).toBe(false)
  })
})

describe('createPartPlanner (the streaming form of planParts)', () => {
  const paragraphs: TextParagraph[] = [
    { chapterIndex: 0, offset: 0, text: 'a'.repeat(40) },
    { chapterIndex: 0, offset: 42, text: 'b'.repeat(70) },
    { chapterIndex: 0, offset: 114, text: '   ' },
    { chapterIndex: 1, offset: 0, text: 'c'.repeat(10) },
    { chapterIndex: 1, offset: 12, text: 'Long one. Two here. ' + 'd'.repeat(150) },
    { chapterIndex: 3, offset: 0, text: 'e' },
  ]

  it('yields exactly the parts planParts returns, each once it can no longer grow', () => {
    const planner = createPartPlanner(100, 5)
    const streamedParts = []
    for (const p of paragraphs) streamedParts.push(...planner.push(p))
    streamedParts.push(...planner.finish())
    expect(streamedParts).toEqual(planParts(paragraphs, 100, 5))
    expect(planner.partsOpened).toBe(streamedParts.length)
  })

  it('numbers on after finish() (the phone closes a part at the end of each chapter)', () => {
    const planner = createPartPlanner(100)
    const parts = [...planner.push(paragraphs[0]!), ...planner.finish(), ...planner.push(paragraphs[3]!), ...planner.finish()]
    expect(parts.map((p) => p.partIndex)).toEqual([0, 1])
    expect(parts.map((p) => p.chapterIndex)).toEqual([0, 1])
  })
})
