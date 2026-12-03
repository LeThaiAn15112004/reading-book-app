import { describe, expect, it } from 'vitest'
import { diffTextEdit, nextTypewriterAlign, scrollToRevealCaret } from '../../src/app-models/typewriter-phone.js'

describe('scrollToRevealCaret (spec 020-4, research R3)', () => {
  const visible = { top: 0, bottom: 500 }

  it('scrolls down so a caret below the visible band sits above it, with the margin', () => {
    expect(scrollToRevealCaret({ top: 700, bottom: 720 }, visible, 16)).toBe(236)
  })

  it('does nothing when the caret line is already inside the band', () => {
    expect(scrollToRevealCaret({ top: 100, bottom: 120 }, visible, 16)).toBe(0)
  })

  it('scrolls up (negative) for a caret above the band', () => {
    expect(scrollToRevealCaret({ top: -40, bottom: -20 }, visible, 16)).toBe(-56)
  })

  it('keeps the top of a caret taller than the band in view', () => {
    expect(scrollToRevealCaret({ top: 100, bottom: 700 }, { top: 0, bottom: 300 }, 16)).toBe(84)
  })
})

describe('diffTextEdit (spec 020-4, the text-field fallback)', () => {
  it('finds one insert', () => {
    expect(diffTextEdit('abc', 'abXc')).toEqual({ start: 2, end: 2, insert: 'X' })
  })

  it('finds one delete', () => {
    expect(diffTextEdit('abc', 'ac')).toEqual({ start: 1, end: 2, insert: '' })
  })

  it('turns a Vietnamese mark change into one replace of the changed span', () => {
    expect(diffTextEdit('hoa', 'hòa')).toEqual({ start: 1, end: 2, insert: 'ò' })
  })

  it('takes the common prefix first (a repeated letter is inserted at the end)', () => {
    expect(diffTextEdit('aaa', 'aaaa')).toEqual({ start: 3, end: 3, insert: 'a' })
  })

  it('answers null when nothing changed', () => {
    expect(diffTextEdit('x', 'x')).toBeNull()
  })

  it('handles a whole replacement and an emptied field', () => {
    expect(diffTextEdit('abc', 'xyz')).toEqual({ start: 0, end: 3, insert: 'xyz' })
    expect(diffTextEdit('abc', '')).toEqual({ start: 0, end: 3, insert: '' })
    expect(diffTextEdit('', 'Ghi chú')).toEqual({ start: 0, end: 0, insert: 'Ghi chú' })
  })

  it('never splits a surrogate pair', () => {
    // '😀' and '😃' share their high surrogate: the edit must cover the whole character.
    expect(diffTextEdit('a😀b', 'a😃b')).toEqual({ start: 1, end: 3, insert: '😃' })
  })
})

describe('nextTypewriterAlign', () => {
  it('cycles left → center → right → justify → left', () => {
    expect(nextTypewriterAlign('left')).toBe('center')
    expect(nextTypewriterAlign('center')).toBe('right')
    expect(nextTypewriterAlign('right')).toBe('justify')
    expect(nextTypewriterAlign('justify')).toBe('left')
  })
})
