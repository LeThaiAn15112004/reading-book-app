import { describe, expect, it } from 'vitest'
import {
  createTextMatcher,
  foldForSearch,
  parseTextSearchQuery,
  toTrigramMatchExpression,
  type TextSearchOptions,
} from '../../src/search/text-search.js'
import { createVietnameseDictionary } from '../../src/text/words/vietnamese-compounds.js'
import { wordBoundaries } from '../../src/text/words/word-rule.js'

/** contracts/book-index.md §1 "Matcher guarantees" (FR-006g, FR-006h). */
function find(text: string, raw: string, options: Partial<TextSearchOptions> = {}, boundaries?: (t: string) => ReadonlySet<number>) {
  const query = parseTextSearchQuery(raw, options)
  if (!query) throw new Error(`no query for ${raw}`)
  return createTextMatcher(query, boundaries)
    .find(text)
    .map((m) => text.slice(m.start, m.end))
}

const vi = createVietnameseDictionary(['học sinh'])
const viBoundaries = (t: string) => wordBoundaries(t, { bookLang: 'vi' }, { vi })
const zhBoundaries = (t: string) => wordBoundaries(t, { bookLang: 'zh' })

describe('foldForSearch', () => {
  it('folds NFKC compatibility forms and maps each folded position back', () => {
    const text = 'ＡＢＣ ﬁ é'
    const { folded, map } = foldForSearch(text)
    expect(folded.toLowerCase()).toBe('abc fi é')
    expect(map.length).toBe(folded.length + 1)
    expect(map[0]).toBe(0)
    expect(map[1]).toBe(1) // Ｂ
    expect(map[4]).toBe(4) // f of ﬁ
    expect(map[5]).toBe(4) // i of ﬁ: same original character
    expect(map[folded.length]).toBe(text.length)
  })
})

describe('toTrigramMatchExpression', () => {
  it('returns null under 3 folded characters', () => {
    expect(toTrigramMatchExpression(parseTextSearchQuery('学生')!)).toBeNull()
    expect(toTrigramMatchExpression(parseTextSearchQuery('ở')!)).toBeNull()
  })

  it('returns one quoted phrase otherwise', () => {
    expect(toTrigramMatchExpression(parseTextSearchQuery('hoc sinh')!)).toBe('"hoc sinh"')
    expect(toTrigramMatchExpression(parseTextSearchQuery('ＡＢＣ')!)).toBe('"ABC"')
  })
})

describe('createTextMatcher', () => {
  it('finds the text anywhere by default', () => {
    expect(find('学生们在学习', '学')).toEqual(['学', '学'])
    expect(find('a book', 'ook')).toEqual(['ook'])
  })

  it('with Whole words, uses the word rule boundaries', () => {
    expect(find('học sinh đi học', 'học', { wholeWords: true }, viBoundaries)).toEqual(['học', 'học'])
    expect(find('họcx', 'học', { wholeWords: true }, viBoundaries)).toEqual([])
    expect(find('学生', '学', { wholeWords: true }, zhBoundaries)).toEqual([])
    expect(find('a book', 'ook', { wholeWords: true })).toEqual([])
    expect(find('a book', 'book', { wholeWords: true })).toEqual(['book'])
  })

  it('never folds hiragana into katakana, nor simplified into traditional characters', () => {
    expect(find('ア', 'あ')).toEqual([])
    expect(find('書', '书')).toEqual([])
  })

  it('has Match case and Match diacritics off by default', () => {
    expect(find('Học sinh', 'hoc sinh')).toEqual(['Học sinh'])
    expect(find('Học sinh', 'hoc sinh', { matchDiacritics: true })).toEqual([])
    expect(find('Học sinh', 'học sinh', { matchCase: true })).toEqual([])
  })

  it('treats NFC and NFD as the same text', () => {
    const nfc = 'Việt Nam'
    const nfd = nfc.normalize('NFD')
    expect(find(nfd, nfc)).toEqual([nfd])
    expect(find(nfc, nfd)).toEqual([nfc])
    expect(find(nfd, 'Việt', { matchDiacritics: true })).toEqual(['Việt'.normalize('NFD')])
  })

  it('treats full-width and compatibility forms as the same text, with offsets into the original', () => {
    expect(find('ＡＢＣ', 'abc')).toEqual(['ＡＢＣ'])
    expect(find('the ﬁnal word', 'final')).toEqual(['ﬁnal'])
  })
})
