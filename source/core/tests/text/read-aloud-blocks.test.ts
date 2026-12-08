import { describe, expect, it } from 'vitest'
import { READ_ALOUD_BLOCK_MAX_CHARS, readAloudBlocks } from '../../src/text/read-aloud-blocks'

const para = (word: string, n: number) => Array.from({ length: n }, () => word).join(' ')

describe('readAloudBlocks (spec 020-6 research R16)', () => {
  it('empty or blank-only text has no block', () => {
    expect(readAloudBlocks('')).toEqual([])
    expect(readAloudBlocks(' \n\n \t\n')).toEqual([])
  })

  it('groups whole paragraphs in order, every paragraph once, within the limit', () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) => para(`p${i}`, 20))
    const text = paragraphs.join('\n\n')
    const blocks = readAloudBlocks(text, 200)
    expect(blocks.length).toBeGreaterThan(1)
    for (const b of blocks) expect(b.end - b.start).toBeLessThanOrEqual(200)
    // In order, no overlap, and every paragraph falls inside exactly one block.
    for (let i = 1; i < blocks.length; i++) expect(blocks[i]!.start).toBeGreaterThanOrEqual(blocks[i - 1]!.end)
    let at = 0
    for (const p of paragraphs) {
      const start = text.indexOf(p, at)
      at = start + p.length
      expect(blocks.filter((b) => b.start <= start && at <= b.end)).toHaveLength(1)
    }
    // Blocks start and end on paragraph text, never on the blank line between.
    for (const b of blocks) {
      expect(text[b.start]).not.toMatch(/\s/)
      expect(text[b.end - 1]).not.toMatch(/\s/)
    }
  })

  it('a paragraph longer than the limit is a block of its own', () => {
    const long = para('long', 100)
    const text = ['short one', long, 'short two'].join('\n\n')
    const blocks = readAloudBlocks(text, 100)
    expect(blocks.map((b) => text.slice(b.start, b.end))).toEqual(['short one', long, 'short two'])
  })

  it('offsets are UTF-16 indices into the input (surrogate pairs counted as two)', () => {
    const text = '😀 first.\n\n𝒜 second.'
    const blocks = readAloudBlocks(text, 10)
    expect(blocks.map((b) => text.slice(b.start, b.end))).toEqual(['😀 first.', '𝒜 second.'])
    expect(blocks[1]!.start).toBe('😀 first.\n\n'.length)
  })

  it('text with no blank line splits at line breaks (as the book index does)', () => {
    const text = 'line one\nline two\nline three'
    expect(readAloudBlocks(text, 9).map((b) => text.slice(b.start, b.end))).toEqual(['line one', 'line two', 'line three'])
    expect(readAloudBlocks(text).map((b) => text.slice(b.start, b.end))).toEqual([text])
  })

  it('defaults to 8 000 characters', () => {
    expect(READ_ALOUD_BLOCK_MAX_CHARS).toBe(8000)
    const text = Array.from({ length: 30 }, () => para('word', 100)).join('\n\n')
    for (const b of readAloudBlocks(text)) expect(b.end - b.start).toBeLessThanOrEqual(8000)
  })
})
