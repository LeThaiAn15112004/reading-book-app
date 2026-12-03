/**
 * The phone's Typewriter glue rules (spec 020-4, `specs/020-phone-reader-tools/020-4-typewriter/contracts/typewriter.md`):
 * keeping the caret above the keyboard, turning a text field's change into one model edit (the IME-proof fallback,
 * research R2) and the format row's alignment button. Pure: the screen reads the DOM and applies the answers.
 */
import { TYPEWRITER_ALIGNS, type TypewriterAlign } from '../typewriter/index.js'

/** A vertical span in client pixels (top < bottom). */
export interface VerticalSpan {
  top: number
  bottom: number
}

/**
 * The vertical scroll that brings the caret line inside `visible` with `margin` around it; 0 when it is already inside.
 * Positive = scroll the page down (the caret is below the band, e.g. under the keyboard); negative = scroll up. A caret
 * taller than the band keeps its top in view.
 */
export function scrollToRevealCaret(caret: VerticalSpan, visible: VerticalSpan, margin: number): number {
  const top = visible.top + margin
  const bottom = visible.bottom - margin
  if (caret.top < top) return caret.top - top
  if (caret.bottom > bottom) return Math.min(caret.bottom - bottom, caret.top - top)
  return 0
}

/** One text change, in UTF-16 offsets of `before`. */
export interface FieldTextEdit {
  start: number
  end: number
  insert: string
}

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff

/**
 * The text-field fallback: ONE edit from the field's old and new value (common prefix, then common suffix — the prefix
 * is taken first, so typing a repeated letter inserts at the end). Never splits a surrogate pair. Null when equal.
 */
export function diffTextEdit(before: string, after: string): FieldTextEdit | null {
  if (before === after) return null
  const max = Math.min(before.length, after.length)
  let prefix = 0
  while (prefix < max && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++
  // Back off a high surrogate whose low half differs.
  if (prefix > 0 && isHigh(before.charCodeAt(prefix - 1))) prefix--
  let suffix = 0
  const room = max - prefix
  while (suffix < room && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix++
  // Never start the kept suffix on a low surrogate whose high half is in the edit.
  if (suffix > 0 && isLow(before.charCodeAt(before.length - suffix))) suffix--
  return { start: prefix, end: before.length - suffix, insert: after.slice(prefix, after.length - suffix) }
}

/** The format row's alignment button: left → center → right → justify → left. */
export function nextTypewriterAlign(align: TypewriterAlign): TypewriterAlign {
  const at = TYPEWRITER_ALIGNS.indexOf(align)
  return TYPEWRITER_ALIGNS[(at + 1) % TYPEWRITER_ALIGNS.length] ?? 'left'
}
