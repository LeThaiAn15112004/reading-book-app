import { describe, expect, it } from 'vitest'
import { looksVietnamese, resolveRunLanguage } from '../../../src/text/words/passage-language.js'
import { scriptRuns } from '../../../src/text/words/script-runs.js'

/** Research R4: declared → book → recognised. */
function languages(text: string, context: { declared?: string; book?: string } = {}): string[] {
  return scriptRuns(text).map((run) => resolveRunLanguage(run, text, context))
}

describe('resolveRunLanguage', () => {
  it('prefers a declared span over the book language', () => {
    expect(languages('Hello there', { declared: 'en-GB', book: 'vi' })).toEqual(['en'])
  })

  it('prefers the book language over recognition', () => {
    expect(languages('Hello there', { book: 'fr' })).toEqual(['fr'])
    expect(languages('Hello there')).toEqual(['und-Latn'])
  })

  it('recognises a Han run inside declared Vietnamese as Chinese, or Japanese when it holds kana', () => {
    expect(languages('Chữ 学生 ở đây', { declared: 'vi' })).toEqual(['vi', 'zh', 'vi'])
    expect(languages('Chữ 羅生門の下 ở đây', { declared: 'vi' })).toEqual(['vi', 'ja', 'vi'])
  })

  it('keeps Han text in a Japanese book Japanese', () => {
    expect(languages('羅生門', { book: 'ja' })).toEqual(['ja'])
  })

  it('recognises undeclared Vietnamese and leaves other Latin text undetermined', () => {
    expect(languages('Trần Văn Sửu đi thăm ruộng từ hồi trưa')).toEqual(['vi'])
    expect(languages('Alice was beginning to get very tired')).toEqual(['und-Latn'])
  })

  it('uses the 20 % threshold of Vietnamese-only letters', () => {
    expect(looksVietnamese('một hai ba bốn năm')).toBe(true) // ộ, ố, ă
    expect(looksVietnamese('the château is old and the trees are tall')).toBe(false) // 1 of 9
  })

  it('maps Thai, Lao, Khmer and Myanmar scripts', () => {
    expect(languages('ภาษาไทย')).toEqual(['th'])
    expect(languages('ພາສາລາວ')).toEqual(['lo'])
    expect(languages('ភាសាខ្មែរ')).toEqual(['km'])
    expect(languages('မြန်မာဘာသာ')).toEqual(['my'])
  })

  it('maps Hangul to Korean', () => {
    expect(languages('한국어 문장')).toEqual(['ko'])
  })
})
