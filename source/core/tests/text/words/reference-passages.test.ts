import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadVietnameseDictionary, vietnameseKey } from '../../../src/text/words/vietnamese-compounds.js'
import { countWords, loadWordDictionaries, wordSpans } from '../../../src/text/words/word-rule.js'

/**
 * SC-502: for each reference passage (tests/fixtures/word-count, hand split by the conventions of its README), the
 * word rule's count differs from the hand count by at most 5 %.
 */
/** The first test loads the two word lists (~800 kB of source): slow under a full parallel run. */
const LOAD_TIMEOUT_MS = 60_000

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../fixtures/word-count/${name}`, import.meta.url)), 'utf8').replace(/\r\n?/g, '\n')

const paragraphs = (lang: string) => fixture(`${lang}.txt`).split('\n').filter((p) => p.trim())
const handWords = (lang: string) => fixture(`${lang}.words.txt`).split('\n').filter((w) => w.trim())

describe('reference passages (SC-502)', () => {
  it.each(['vi', 'en', 'zh', 'ja', 'th'])('%s is within 5 % of the hand count', async (lang) => {
    const dicts = await loadWordDictionaries(['vi', 'th'])
    const counted = paragraphs(lang).reduce((sum, p) => sum + countWords(p, { bookLang: lang }, dicts).total, 0)
    const hand = handWords(lang).length
    expect(Math.abs(counted - hand) / hand, `${lang}: counted ${counted}, hand ${hand}`).toBeLessThanOrEqual(0.05)
  }, LOAD_TIMEOUT_MS)

  it('never counts a Vietnamese dictionary compound of the hand split as two words', async () => {
    const dict = await loadVietnameseDictionary()
    const compounds = new Set(handWords('vi').filter((w) => w.split(' ').length === 2 && dict.has(vietnameseKey(w.split(' ')))))
    expect(compounds.size).toBeGreaterThan(0)
    for (const p of paragraphs('vi')) {
      const words = wordSpans(p, { bookLang: 'vi' }, { vi: dict }).map((s) => p.slice(s.start, s.end).toLowerCase())
      const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`)
      for (const pair of pairs) expect(compounds.has(pair), `"${pair}" counted as two words`).toBe(false)
    }
  }, LOAD_TIMEOUT_MS)
})
