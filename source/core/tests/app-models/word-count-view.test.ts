import { describe, expect, it } from 'vitest'
import { chapterRangeFor, toWordCountView, type WordCountStatsLike } from '../../src/app-models/word-count-view'

const ok = (patch: Partial<Extract<WordCountStatsLike, { state: 'ok' }>> = {}): WordCountStatsLike => ({
  state: 'ok',
  words: 100,
  charactersWithSpaces: 600,
  charactersNoSpaces: 500,
  lines: 10,
  nonAsianWords: 100,
  asianCharacters: 0,
  byLanguage: [{ lang: 'en', words: 100 }],
  notCounted: { count: 0, unit: 'section' },
  ...patch,
})

describe('toWordCountView (spec 020-5, T042)', () => {
  it('hides the breakdown for one language', () => {
    const view = toWordCountView(ok())
    expect(view).toMatchObject({ state: 'ok', total: 100, byLanguage: [], notCounted: null, chapter: null })
  })

  it('lists 2+ languages by words, adding up to the total, for the book and the chapter', () => {
    const view = toWordCountView(
      ok({
        words: 100,
        byLanguage: [
          { lang: 'en', words: 30 },
          { lang: 'vi', words: 70 },
        ],
        chapter: { label: 'One', words: 10, byLanguage: [{ lang: 'en', words: 4 }, { lang: 'vi', words: 6 }] },
      }),
      'en',
    )
    if (view.state !== 'ok') throw new Error(view.state)
    expect(view.byLanguage.map((r) => [r.lang, r.words])).toEqual([
      ['vi', 70],
      ['en', 30],
    ])
    expect(view.byLanguage.reduce((n, r) => n + r.words, 0)).toBe(view.total)
    expect(view.byLanguage[0]!.name).toBe('Vietnamese')
    expect(view.chapter).toMatchObject({ label: 'One', words: 10 })
    expect(view.chapter!.byLanguage.map((r) => r.lang)).toEqual(['vi', 'en'])
  })

  it('gives und-<Script> rows a script and no name', () => {
    const view = toWordCountView(ok({ byLanguage: [{ lang: 'und-Hani', words: 3 }, { lang: 'und-Zzzz', words: 2 }, { lang: 'en', words: 1 }] }))
    if (view.state !== 'ok') throw new Error(view.state)
    expect(view.byLanguage.map((r) => [r.lang, r.name, r.script])).toEqual([
      ['und-Hani', null, 'Hani'],
      ['und-Zzzz', null, 'Other'],
      ['en', 'English', null],
    ])
  })

  it('passes notCounted through (count 0 → none)', () => {
    expect(toWordCountView(ok({ notCounted: { count: 2, unit: 'page' } }))).toMatchObject({ notCounted: { count: 2, unit: 'page' } })
    expect(toWordCountView(ok({ notCounted: { count: 0, unit: 'page' } }))).toMatchObject({ notCounted: null })
  })

  it('carries the indexing progress', () => {
    expect(toWordCountView({ state: 'indexing', partsDone: 3, partsTotal: 9 })).toEqual({ state: 'indexing', partsDone: 3, partsTotal: 9 })
    expect(toWordCountView({ state: 'indexing' })).toEqual({ state: 'indexing', partsDone: null, partsTotal: null })
    expect(toWordCountView({ state: 'noText' })).toEqual({ state: 'noText' })
  })
})

describe('chapterRangeFor (R12)', () => {
  it('EPUB: the spine section', () => {
    expect(chapterRangeFor({ format: 'epub', epubSpineIndex: 4, label: 'Four' })).toEqual({ kind: 'chapter', from: 4, to: 4, label: 'Four', labelKind: 'chapter' })
    expect(chapterRangeFor({ format: 'epub', epubSpineIndex: null, label: '' })).toBeNull()
  })

  it('PDF: the outline entry’s pages, or the current page without an outline', () => {
    expect(chapterRangeFor({ format: 'pdf', pdfPage: 5, pdfPageCount: 20, pdfOutlineStarts: [0, 4, 9], label: 'B' })).toEqual({
      kind: 'chapter',
      from: 4,
      to: 8,
      label: 'B',
      labelKind: 'chapter',
    })
    expect(chapterRangeFor({ format: 'pdf', pdfPage: 12, pdfPageCount: 20, pdfOutlineStarts: [0, 4, 9], label: 'C' })).toMatchObject({ from: 9, to: 19 })
    expect(chapterRangeFor({ format: 'pdf', pdfPage: 2, pdfPageCount: 20, pdfOutlineStarts: [], label: 'Page 3' })).toEqual({
      kind: 'chapter',
      from: 2,
      to: 2,
      label: 'Page 3',
      labelKind: 'page',
    })
  })

  it('Markdown: the heading section; TXT: none', () => {
    expect(chapterRangeFor({ format: 'md', mdActiveHeading: 2, label: 'H3' })).toMatchObject({ from: 3, to: 3 })
    expect(chapterRangeFor({ format: 'md', mdActiveHeading: null, label: '' })).toMatchObject({ from: 0, to: 0 })
    expect(chapterRangeFor({ format: 'txt', label: '' })).toBeNull()
  })
})
