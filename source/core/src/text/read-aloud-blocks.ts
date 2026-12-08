/**
 * TXT → Read Aloud sections (spec 020-6 research R16 / R18): a block is a run of WHOLE paragraphs of at most `maxChars`
 * characters; a longer paragraph is a block of its own. Paragraphs are the book index's (`plainTextParagraphs`: they
 * end at a blank line, or at every line break when the text has no blank line), so a block never starts or ends inside
 * one. Offsets are UTF-16 indices into the canonical text (BOM stripped, `\n`) — the offsets TXT marks use. Blocks keep
 * one call's work bounded (one sentence segmentation of a few thousand characters) and stay stable for a text revision.
 */
import { plainTextParagraphs } from './plain-text-paragraphs.js'

export const READ_ALOUD_BLOCK_MAX_CHARS = 8000

export interface ReadAloudBlock {
  /** First character of the block's first paragraph. */
  start: number
  /** Just after the last character of its last paragraph. */
  end: number
}

export function readAloudBlocks(text: string, maxChars: number = READ_ALOUD_BLOCK_MAX_CHARS): ReadAloudBlock[] {
  const blocks: ReadAloudBlock[] = []
  let current: ReadAloudBlock | null = null
  for (const paragraph of plainTextParagraphs(text)) {
    const start = paragraph.offset
    const end = start + paragraph.text.length
    if (current && end - current.start <= maxChars) {
      current.end = end
      continue
    }
    current = { start, end }
    blocks.push(current)
  }
  return blocks
}
