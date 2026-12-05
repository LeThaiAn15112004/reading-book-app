/**
 * Plain text (TXT) → paragraphs for the book text index (spec 020-5, research R5 / R13): the ONE rule both hosts use,
 * so the computer and the phone count the same words.
 *
 * The text is the reader's text: BOM stripped, line breaks `\n` (`normalizeTxtText`). A paragraph ends at a blank
 * line (`\n` + spaces / tabs + `\n`); a text with no blank line anywhere is split at every line break instead
 * (hard-wrapped or single-block files). Offsets are into that whole text.
 *
 * The phone decodes a TXT file range by range and never holds it whole (research R9), so the splitter is streamable:
 * `createPlainTextSplitter(mode)` fed the text in any number of pieces yields exactly what `plainTextParagraphs` yields
 * on the whole text. The mode needs the whole text (`hasBlankLine`); `createBlankLineDetector` finds it piece by piece.
 */
import type { TextParagraph } from './chunk-text.js'

export type PlainTextSplitMode = 'blank' | 'line'

const BLANK_LINE = /\n[ \t]*\n/

/** Whether the text has a blank line anywhere (then paragraphs end at blank lines, else at every line break). */
export function hasBlankLine(text: string): boolean {
  return BLANK_LINE.test(text)
}

/** `hasBlankLine` over a text given in pieces (a blank line may straddle two pieces). */
export function createBlankLineDetector(): { push(text: string): boolean; readonly found: boolean } {
  let found = false
  let carry = ''
  return {
    get found() {
      return found
    },
    push(text) {
      if (found) return true
      const joined = carry + text
      if (BLANK_LINE.test(joined)) {
        found = true
        carry = ''
        return true
      }
      // Only a last line break followed by nothing but spaces / tabs can start a blank line in the next piece.
      const lastBreak = joined.lastIndexOf('\n')
      carry = lastBreak >= 0 && /^[ \t]*$/.test(joined.slice(lastBreak + 1)) ? joined.slice(lastBreak) : ''
      return false
    },
  }
}

function separatorOf(mode: PlainTextSplitMode): RegExp {
  return mode === 'blank' ? /\n[ \t]*\n+/g : /\n+/g
}

export interface PlainTextSplitter {
  /** The paragraphs that can no longer change once `text` (the next piece) is appended. */
  push(text: string): TextParagraph[]
  /** The rest. */
  finish(): TextParagraph[]
}

/**
 * Paragraphs of a normalised text given in pieces. A separator that touches the end of what was given so far may
 * still grow, so the text from the last such point is kept for the next piece; every earlier separator is final (a
 * leftmost match that ends before the end cannot change when text is appended).
 */
export function createPlainTextSplitter(mode: PlainTextSplitMode): PlainTextSplitter {
  let buffer = ''
  let base = 0
  const take = (final: boolean): TextParagraph[] => {
    const out: TextParagraph[] = []
    let cursor = 0
    for (const match of buffer.matchAll(separatorOf(mode))) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (!final && end >= buffer.length) break
      const slice = buffer.slice(cursor, start)
      if (slice.trim()) out.push({ chapterIndex: 0, offset: base + cursor, text: slice })
      cursor = end
    }
    if (final) {
      const tail = buffer.slice(cursor)
      if (tail.trim()) out.push({ chapterIndex: 0, offset: base + cursor, text: tail })
      base += buffer.length
      buffer = ''
    } else {
      buffer = buffer.slice(cursor)
      base += cursor
    }
    return out
  }
  return {
    push(text) {
      buffer += text
      return take(false)
    },
    finish() {
      return take(true)
    },
  }
}

/** The paragraphs of a whole normalised text (chapter 0). */
export function plainTextParagraphs(text: string): TextParagraph[] {
  const splitter = createPlainTextSplitter(hasBlankLine(text) ? 'blank' : 'line')
  return [...splitter.push(text), ...splitter.finish()]
}
