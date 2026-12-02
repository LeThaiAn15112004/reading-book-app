import { describe, expect, it } from 'vitest'
import {
  INSERT_MARK_COLOR,
  LINE_MARK_KINDS,
  TEXT_MARK_KINDS,
  insertShapeFor,
  isLineMarkKind,
  isTextMarkKind,
  mdInsertContextAtEnd,
  normalizeMarkText,
  pdfInsertPointAtSelectionEnd,
} from '../../src/app-models/phone-text-marks.js'

describe('phone text marks (spec 020-2)', () => {
  it('lists the four line kinds and the two text kinds in toolbar order', () => {
    expect(LINE_MARK_KINDS).toEqual(['highlight', 'underline', 'squiggly', 'strikethrough'])
    expect(TEXT_MARK_KINDS).toEqual(['replace', 'insert'])
  })

  it('tells a line kind from a text kind, and neither for any other kind', () => {
    for (const kind of LINE_MARK_KINDS) {
      expect(isLineMarkKind(kind)).toBe(true)
      expect(isTextMarkKind(kind)).toBe(false)
    }
    for (const kind of TEXT_MARK_KINDS) {
      expect(isTextMarkKind(kind)).toBe(true)
      expect(isLineMarkKind(kind)).toBe(false)
    }
    for (const kind of ['textbox', 'typewriter', 'rectangle', '']) {
      expect(isLineMarkKind(kind)).toBe(false)
      expect(isTextMarkKind(kind)).toBe(false)
    }
  })

  it('normalizes the mark text: ends trimmed, inside untouched, nothing left = null (FR-011b)', () => {
    expect(normalizeMarkText('  a b  ')).toBe('a b')
    expect(normalizeMarkText('a\n b')).toBe('a\n b')
    expect(normalizeMarkText('   ')).toBeNull()
    expect(normalizeMarkText('\n\t')).toBeNull()
    expect(normalizeMarkText('\n')).toBeNull()
    expect(normalizeMarkText('')).toBeNull()
  })

  it('makes the computer’s Insert per format: a caret in PDF and Markdown, a range in EPUB and TXT (FR-011e)', () => {
    expect(insertShapeFor('pdf')).toBe('caret')
    expect(insertShapeFor('md')).toBe('caret')
    expect(insertShapeFor('epub')).toBe('range')
    expect(insertShapeFor('txt')).toBe('range')
  })

  it('uses the computer’s caret pink for Insert (FR-011d)', () => {
    // Equal by value to `INSERT_CARET_COLOR` (pdfHighlightsStore) and `MD_INSERT_CARET_COLOR` (mdHighlightsStore).
    expect(INSERT_MARK_COLOR).toBe('#ec407a')
  })
})

describe('pdfInsertPointAtSelectionEnd', () => {
  it('puts the point at the right edge of a one-rect selection, on its bottom, with its height', () => {
    expect(pdfInsertPointAtSelectionEnd([{ page: 3, x: 0.1, y: 0.2, width: 0.3, height: 0.02 }], 0.7)).toEqual({
      page: 3,
      x: expect.closeTo(0.4, 10),
      lineBottom: expect.closeTo(0.22, 10),
      lineHeight: 0.02,
      aspect: 0.7,
    })
  })

  it('uses the last rect of the last page of a longer selection', () => {
    const point = pdfInsertPointAtSelectionEnd(
      [
        { page: 2, x: 0.1, y: 0.8, width: 0.8, height: 0.02 },
        { page: 3, x: 0.1, y: 0.1, width: 0.8, height: 0.02 },
        { page: 3, x: 0.1, y: 0.13, width: 0.25, height: 0.03 },
        { page: 2, x: 0.1, y: 0.9, width: 0.5, height: 0.02 },
      ],
      0.75,
    )
    expect(point?.page).toBe(3)
    expect(point?.x).toBeCloseTo(0.35, 10)
    expect(point?.lineBottom).toBeCloseTo(0.16, 10)
    expect(point?.lineHeight).toBe(0.03)
  })

  it('has no point without rects or without a page aspect', () => {
    expect(pdfInsertPointAtSelectionEnd([], 0.7)).toBeNull()
    expect(pdfInsertPointAtSelectionEnd([{ page: 1, x: 0, y: 0, width: 0.1, height: 0.1 }], 0)).toBeNull()
    expect(pdfInsertPointAtSelectionEnd([{ page: 1, x: 0, y: 0, width: 0.1, height: 0.1 }], -1)).toBeNull()
    expect(pdfInsertPointAtSelectionEnd([{ page: 1, x: 0, y: 0, width: 0.1, height: 0.1 }], Number.NaN)).toBeNull()
  })
})

describe('mdInsertContextAtEnd', () => {
  it('keeps 32 characters on each side of the selection’s end', () => {
    expect(mdInsertContextAtEnd({ before: 'x'.repeat(40), text: 'abc', after: 'y'.repeat(40) })).toEqual({
      before: ('x'.repeat(40) + 'abc').slice(-32),
      after: 'y'.repeat(32),
    })
  })

  it('keeps short context whole', () => {
    expect(mdInsertContextAtEnd({ before: 'one ', text: 'two', after: ' three' })).toEqual({ before: 'one two', after: ' three' })
  })
})
