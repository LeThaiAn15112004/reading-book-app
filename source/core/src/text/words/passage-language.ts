/**
 * The language of a run of text (spec 020-5, FR-006e, research R4), in this order:
 *
 *   1. the language the book declares for that passage (EPUB `lang` / `xml:lang`, PDF `/Lang`);
 *   2. the book's own language (OPF `dc:language`, PDF catalog `/Lang`);
 *   3. the language recognised from the text — also when the run's script is not the script of 1 / 2 (a Han run
 *      inside Vietnamese text is Chinese, not Vietnamese).
 *
 * Recognition only separates the languages whose word splitting differs: Han + kana → `ja`, Han → `zh`, Hangul →
 * `ko`, Thai / Lao / Khmer / Myanmar → `th` / `lo` / `km` / `my`, Latin with Vietnamese letters in at least 20 % of
 * its syllables → `vi`, any other run → `und-<Script>`. Language tags are reduced to their primary subtag, lower case.
 */
import type { ScriptCode, ScriptRun } from './script-runs.js'

export interface RunLanguageContext {
  /** The declared language covering the run's start (already chosen by the caller). */
  declared?: string
  /** The book's language. */
  book?: string
}

/** Primary language subtag, lower case (`vi-VN` → `vi`); undefined for an empty / unknown tag. */
export function primaryLanguage(tag: string | undefined | null): string | undefined {
  const primary = tag?.trim().split(/[-_]/)[0]?.toLowerCase()
  if (!primary || primary === 'und' || primary === 'mul' || primary === 'zxx' || !/^[a-z]{2,3}$/.test(primary)) {
    return undefined
  }
  return primary
}

const LANGUAGE_SCRIPT: Readonly<Record<string, ScriptCode>> = {
  zh: 'Hani',
  ja: 'Jpan',
  ko: 'Hang',
  th: 'Thai',
  lo: 'Laoo',
  km: 'Khmr',
  my: 'Mymr',
  ru: 'Cyrl',
  uk: 'Cyrl',
  be: 'Cyrl',
  bg: 'Cyrl',
  sr: 'Cyrl',
  mk: 'Cyrl',
  kk: 'Cyrl',
  mn: 'Cyrl',
  el: 'Grek',
  ar: 'Arab',
  fa: 'Arab',
  ur: 'Arab',
  ps: 'Arab',
  he: 'Hebr',
  yi: 'Hebr',
  hi: 'Deva',
  mr: 'Deva',
  ne: 'Deva',
  sa: 'Deva',
}

/** The script a language is written in (Latin unless listed). */
export function scriptOfLanguage(lang: string): ScriptCode {
  return LANGUAGE_SCRIPT[lang] ?? 'Latn'
}

/** Whether a language may be applied to a run of this script. */
function fits(lang: string, script: ScriptCode): boolean {
  if (script === 'Zyyy') return true // digits / punctuation only: any language
  const expected = scriptOfLanguage(lang)
  if (expected === script) return true
  // Japanese is written with Han characters too; Chinese never with kana.
  return expected === 'Jpan' && script === 'Hani'
}

/** Letters only Vietnamese uses among Latin languages, or a vowel carrying two marks (a hat / horn and a tone). */
const VIETNAMESE_LETTER = /[ăâđêôơưĂÂĐÊÔƠƯ]|[ạảấầẩẫậắằẳẵặẹẻếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu
const LATIN_SYLLABLE = /[\p{L}\p{M}]+/gu

/** True when at least 20 % of the Latin syllables carry a Vietnamese-only letter or a stacked tone mark. */
export function looksVietnamese(text: string): boolean {
  const syllables = text.normalize('NFC').match(LATIN_SYLLABLE) ?? []
  if (syllables.length === 0) return false
  let vietnamese = 0
  for (const syllable of syllables) if (VIETNAMESE_LETTER.test(syllable)) vietnamese++
  return vietnamese / syllables.length >= 0.2
}

const RECOGNISED: Partial<Record<ScriptCode, string>> = {
  Hani: 'zh',
  Jpan: 'ja',
  Hang: 'ko',
  Thai: 'th',
  Laoo: 'lo',
  Khmr: 'km',
  Mymr: 'my',
}

/** Language of a run when nothing declared applies to it. */
export function recogniseRunLanguage(text: string, script: ScriptCode): string {
  const known = RECOGNISED[script]
  if (known) return known
  if (script === 'Latn') return looksVietnamese(text) ? 'vi' : 'und-Latn'
  return `und-${script}`
}

/** R4: declared → book → recognised (recognised also when the run's script differs). */
export function resolveRunLanguage(run: ScriptRun, text: string, context: RunLanguageContext = {}): string {
  const declared = primaryLanguage(context.declared)
  if (declared && fits(declared, run.script)) return declared
  const book = primaryLanguage(context.book)
  if (book && fits(book, run.script)) return book
  return recogniseRunLanguage(text.slice(run.start, run.end), run.script)
}
