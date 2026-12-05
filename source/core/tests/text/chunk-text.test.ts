import { describe, expect, it } from 'vitest'
import {
  CHUNK_MAX_WORDS,
  CHUNK_TARGET_WORDS,
  chunkParagraphs,
  planParts,
  textOffsetLocationJson,
  type TextParagraph,
} from '../../src/text/chunk-text.js'
import { createVietnameseDictionary } from '../../src/text/words/vietnamese-compounds.js'

const words = (n: number, word = 'lorem') => Array.from({ length: n }, () => word).join(' ')
const wordCount = (text: string) => text.trim().split(/\s+/).length

describe('chunkParagraphs', () => {
  it('yields nothing for empty or blank input', () => {
    expect([...chunkParagraphs([])]).toEqual([])
    expect([...chunkParagraphs([{ chapterIndex: 0, offset: 0, text: '   ' }])]).toEqual([])
  })

  it('packs small paragraphs of one chapter into a single chunk', () => {
    const chunks = [
      ...chunkParagraphs([
        { chapterIndex: 0, offset: 0, text: 'First paragraph.' },
        { chapterIndex: 0, offset: 20, text: 'Second paragraph.' },
      ]),
    ]
    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toEqual({
      chunkIndex: 0,
      content: 'First paragraph.\n\nSecond paragraph.',
      locationStart: textOffsetLocationJson(0, 0),
      locationEnd: textOffsetLocationJson(0, 20 + 'Second paragraph.'.length),
      wordCount: 4,
      wordLangs: { 'und-Latn': 4 },
      partIndex: 0,
    })
  })

  it('never lets a chunk cross a chapter boundary', () => {
    const chunks = [
      ...chunkParagraphs([
        { chapterIndex: 0, offset: 0, text: 'Chapter one.' },
        { chapterIndex: 1, offset: 0, text: 'Chapter two.' },
      ]),
    ]
    expect(chunks.map((c) => JSON.parse(c.locationStart).chapterIndex)).toEqual([0, 1])
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1])
  })

  it('splits an oversized paragraph so no chunk exceeds the max word count', () => {
    const sentence = `${words(50)}. `
    const paragraph: TextParagraph = { chapterIndex: 2, offset: 100, text: sentence.repeat(30) }
    const chunks = [...chunkParagraphs([paragraph])]

    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(wordCount(chunk.content)).toBeLessThanOrEqual(CHUNK_MAX_WORDS)
    }
    const total = chunks.reduce((sum, c) => sum + wordCount(c.content), 0)
    expect(total).toBe(50 * 30)
  })

  it('hard-splits a single sentence longer than a chunk', () => {
    const chunks = [...chunkParagraphs([{ chapterIndex: 0, offset: 0, text: words(CHUNK_TARGET_WORDS * 3) }])]
    expect(chunks).toHaveLength(3)
    expect(chunks.every((c) => wordCount(c.content) === CHUNK_TARGET_WORDS)).toBe(true)
  })

  it('keeps offsets pointing into the source paragraph text', () => {
    const text = `${words(300, 'alpha')}. ${words(300, 'beta')}.`
    const [, second] = [...chunkParagraphs([{ chapterIndex: 0, offset: 1000, text }])]
    const start = JSON.parse(second!.locationStart).offset as number
    expect(text.slice(start - 1000).startsWith('beta')).toBe(true)
  })

  it('counts words by the word rule, per language, adding up to wordCount', () => {
    const vi = createVietnameseDictionary(['học sinh'])
    const [chunk] = [
      ...chunkParagraphs(
        [{ chapterIndex: 0, offset: 0, text: 'học sinh đi học 学生们在学习', langs: [{ start: 0, end: 15, lang: 'vi' }] }],
        { dicts: { vi } },
      ),
    ]
    expect(chunk!.wordLangs.vi).toBe(3)
    expect(chunk!.wordLangs.zh).toBeGreaterThan(1)
    expect(Object.values(chunk!.wordLangs).reduce((a, b) => a + b, 0)).toBe(chunk!.wordCount)
  })

  it('never lets a chunk cross a part', () => {
    const chunks = [
      ...chunkParagraphs([
        { chapterIndex: 0, offset: 0, text: 'Part zero.', partIndex: 0 },
        { chapterIndex: 0, offset: 20, text: 'Part one.', partIndex: 1 },
      ]),
    ]
    expect(chunks.map((c) => c.partIndex)).toEqual([0, 1])
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1])
  })

  it('keeps the language spans of a split paragraph on its pieces', () => {
    const text = `${words(300, 'alpha')}. ${words(300, 'beta')}.`
    const chunks = [...chunkParagraphs([{ chapterIndex: 0, offset: 0, text, langs: [{ start: 0, end: text.length, lang: 'en' }] }])]
    expect(chunks.length).toBe(2)
    for (const chunk of chunks) expect(Object.keys(chunk.wordLangs)).toEqual(['en'])
  })
})

describe('planParts', () => {
  it('gives one part per chapter', () => {
    const parts = planParts([
      { chapterIndex: 0, offset: 0, text: 'a' },
      { chapterIndex: 0, offset: 5, text: 'b' },
      { chapterIndex: 1, offset: 0, text: 'c' },
    ])
    expect(parts.map((p) => [p.partIndex, p.chapterIndex, p.paragraphs.length])).toEqual([
      [0, 0, 2],
      [1, 1, 1],
    ])
    expect(parts[1]!.paragraphs[0]!.partIndex).toBe(1)
  })

  it('splits a chapter larger than maxChars at paragraph boundaries', () => {
    const parts = planParts(
      [
        { chapterIndex: 0, offset: 0, text: 'x'.repeat(6) },
        { chapterIndex: 0, offset: 10, text: 'y'.repeat(6) },
      ],
      10,
    )
    expect(parts.map((p) => p.paragraphs.map((q) => q.text))).toEqual([['xxxxxx'], ['yyyyyy']])
    expect(parts.every((p) => p.chapterIndex === 0)).toBe(true)
  })

  it('splits a single larger paragraph at sentence boundaries, keeping offsets', () => {
    const text = 'One two. Three four. Five six.'
    const parts = planParts([{ chapterIndex: 2, offset: 100, text }], 12, 5)
    const pieces = parts.flatMap((p) => p.paragraphs)
    expect(pieces.map((p) => p.text)).toEqual(['One two.', 'Three four.', 'Five six.'])
    for (const piece of pieces) expect(text.slice(piece.offset - 100).startsWith(piece.text)).toBe(true)
    expect(parts[0]!.partIndex).toBe(5)
    expect(parts.every((p) => p.paragraphs.reduce((n, q) => n + q.text.length, 0) <= 12)).toBe(true)
  })
})
