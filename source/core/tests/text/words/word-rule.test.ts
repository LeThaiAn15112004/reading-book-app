import { describe, expect, it } from 'vitest'
import { createThaiDictionary } from '../../../src/text/words/thai-words.js'
import { createVietnameseDictionary } from '../../../src/text/words/vietnamese-compounds.js'
import { countWords, wordBoundaries, wordSpans } from '../../../src/text/words/word-rule.js'

/** contracts/book-index.md §1 "Word rule guarantees". */
const dicts = { vi: createVietnameseDictionary(['học sinh', 'thủy tinh']) }

describe('word rule guarantees', () => {
  it('counts a Vietnamese compound once', () => {
    expect(countWords('học sinh đi học', { bookLang: 'vi' }, dicts).total).toBe(3)
  })

  it('matches a compound whatever its tone placement', () => {
    expect(countWords('thuỷ tinh', { bookLang: 'vi' }, dicts).total).toBe(1)
    expect(countWords('thủy tinh', { bookLang: 'vi' }, dicts).total).toBe(1)
  })

  it('splits Chinese into words: never one run, never one word per character', () => {
    const { total } = countWords('学生们在学习', { bookLang: 'zh' })
    expect(total).toBeGreaterThan(1)
    expect(total).toBeLessThan(6)
  })

  it.each(['well-known', "don't", 'don’t', '2026', '3,5', '1.000.000', '-4', 'https://a.b/c', 'x@y.vn'])('counts %s as one word', (token) => {
    expect(countWords(token, { bookLang: 'en' }).total).toBe(1)
  })

  it('keeps a URL at the end of a sentence as one word, without the full stop', () => {
    const spans = wordSpans('See https://a.b/c.', { bookLang: 'en' })
    expect(spans.map((s) => 'See https://a.b/c.'.slice(s.start, s.end))).toEqual(['See', 'https://a.b/c'])
  })

  it.each(['—', ',', '!', '…', '😀', '©', '∑'])('never counts a stand-alone %s', (mark) => {
    expect(countWords(mark, { bookLang: 'en' }).total).toBe(0)
    expect(countWords(`a ${mark} b`, { bookLang: 'en' }).total).toBe(2)
  })

  it('joins Thai segments into the words of the Thai list and keeps ๆ with its word', () => {
    const th = createThaiDictionary(['รวมถึง'])
    expect(countWords('รวมถึง', { bookLang: 'th' }, { th }).total).toBe(1)
    expect(countWords('อย่างใด ๆ', { bookLang: 'th' }).total).toBe(countWords('อย่างใด', { bookLang: 'th' }).total)
  })

  it('counts a Thai abbreviation as one word', () => {
    expect(countWords('พ.ศ.', { bookLang: 'th' }).total).toBe(1)
  })

  it('splits Chinese 的 and a measure word after a numeral', () => {
    const text = '我的一個朋友'
    const words = wordSpans(text, { bookLang: 'zh' }).map((s) => text.slice(s.start, s.end))
    expect(words).toContain('的')
    expect(words).toContain('一')
  })

  it('keeps a Japanese verb with its て / た ending', () => {
    const text = '雨やみを待っていた。'
    const words = wordSpans(text, { bookLang: 'ja' }).map((s) => text.slice(s.start, s.end))
    expect(words).toContain('待って')
    expect(words).not.toContain('待')
  })

  it('counts one word per character in a script without a splitter (Ol Chiki)', () => {
    const olChiki = 'ᱥᱟᱱᱛᱟᱲᱤ'
    expect(countWords(olChiki, {}).total).toBe([...olChiki].length)
  })

  it('splits spaced text at white space and punctuation', () => {
    expect(countWords('Alice was beginning to get very tired; then—she slept.', { bookLang: 'en' }).total).toBe(10)
  })

  it('gives byLang values that add up to the total', () => {
    const text = 'Học sinh đọc 学生们在学习 and English words, 2026.'
    const { total, byLang } = countWords(text, { bookLang: 'vi' }, dicts)
    expect(Object.values(byLang).reduce((a, b) => a + b, 0)).toBe(total)
    expect(byLang.zh).toBeGreaterThan(0)
  })

  it('uses the declared language of a span over the book language', () => {
    const text = 'học sinh study hard'
    const english = countWords(text, { bookLang: 'vi', declaredLangs: [{ start: 9, end: text.length, lang: 'en' }] }, dicts)
    expect(english.byLang).toEqual({ vi: 1, en: 2 })
  })
})

describe('wordBoundaries', () => {
  it('holds both ends of every word', () => {
    const text = 'well-known words'
    const boundaries = wordBoundaries(text, { bookLang: 'en' })
    for (const span of wordSpans(text, { bookLang: 'en' })) {
      expect(boundaries.has(span.start)).toBe(true)
      expect(boundaries.has(span.end)).toBe(true)
    }
    expect(boundaries.has(4)).toBe(false) // inside "well-known"
  })

  it('also holds every syllable boundary inside Vietnamese text', () => {
    const text = 'học sinh đi học'
    const boundaries = wordBoundaries(text, { bookLang: 'vi' }, dicts)
    expect([...boundaries].sort((a, b) => a - b)).toEqual([0, 3, 4, 8, 9, 11, 12, 15])
  })
})
