/**
 * THE word rule of the app (spec 020-5, FR-006d – FR-006f, research R2): what a "word" is for Word count, for the
 * search index and for "Whole words". Both hosts run this same code, so the same text gives the same count.
 *
 * Per paragraph:
 *   1. runs of one script (`script-runs.ts`), each with its language (`passage-language.ts`, R4);
 *   2. protected tokens first, one word each: URL, e-mail address, number ("2026", "3,5", "1.000.000", "-4");
 *   3. spaced scripts: split at white space and punctuation, keeping inner `-` / `'` / `’` ("well-known", "don't");
 *      Vietnamese syllables are then grouped into words (`vietnamese-compounds.ts`, R3);
 *   4. unspaced scripts (Chinese, Japanese, Thai, Lao, Khmer, Burmese): `Intl.Segmenter` word segments, brought to
 *      the dictionary unit of SC-502: Japanese segments re-joined so a verb or adjective keeps its inflection ending
 *      ("待って", "書いた"); Chinese 的 / 了 / 着 and a measure word after a numeral split off ("我的", "一個"); Thai
 *      segments joined into the words of the Thai list (`thai-words.ts`: "รวม" + "ถึง" → "รวมถึง");
 *   5. a script with no splitter (or no `Intl.Segmenter` at all): one word per letter.
 * Stand-alone punctuation, symbols and emoji never count.
 *
 * Changing what this returns changes stored counts: raise `WORD_RULE_VERSION`, which re-indexes every book.
 */
import { resolveRunLanguage } from './passage-language.js'
import { SPACED_SCRIPTS, UNSPACED_SCRIPTS, scriptRuns, type ScriptCode, type ScriptRun } from './script-runs.js'
import { joinThaiWords, loadThaiDictionary, type ThaiDictionary } from './thai-words.js'
import {
  groupSyllables,
  loadVietnameseDictionary,
  type VietnameseDictionary,
  type VietnameseSyllable,
} from './vietnamese-compounds.js'

export const WORD_RULE_VERSION = 1

/** A declared language over `[start, end)` of a paragraph (EPUB `lang` / `xml:lang`, PDF `/Lang`). */
export interface LangSpan {
  start: number
  end: number
  lang: string
}

export interface WordContext {
  declaredLangs?: readonly LangSpan[]
  bookLang?: string
}

/** The word lists the rule uses when given (loaded lazily, `loadWordDictionaries`). */
export interface WordDictionaries {
  vi?: VietnameseDictionary
  th?: ThaiDictionary
}

export type WordDictionaryLanguage = keyof WordDictionaries

/** One word: half-open UTF-16 offsets into the paragraph, its language (BCP 47 primary tag or `und-<Script>`). */
export interface WordSpan {
  start: number
  end: number
  lang: string
  script: string
}

// ---------------------------------------------------------------------------------------------------------------
// Protected tokens
// ---------------------------------------------------------------------------------------------------------------

const URL_TOKEN = /\b(?:https?:\/\/|www\.)[^\s<>"'“”‘’()[\]{}]+/giu
const EMAIL_TOKEN = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu
/** A number not glued to letters: "2026", "3,5", "1.000.000", "-4", "๒๕๓๗". */
const NUMBER_TOKEN = /(?<![\p{L}\p{N}\p{M}])(?:[-+−](?=\p{N}))?\p{N}+(?:[.,]\p{N}+)*(?![\p{L}\p{N}\p{M}])/gu
const TRAILING_URL_PUNCTUATION = /[.,;:!?…]+$/u
/** A Thai abbreviation: groups of 1 – 3 consonants each closed by a full stop ("พ.ศ.", "ก.พ."). */
const THAI_ABBREVIATION = /(?<![ก-๎])(?:[ก-ฮ]{1,3}\.){2,}/gu

interface Span {
  start: number
  end: number
}

function protectedTokens(text: string): Span[] {
  const found: Span[] = []
  const add = (start: number, end: number) => {
    if (end > start && !found.some((s) => start < s.end && end > s.start)) found.push({ start, end })
  }
  for (const m of text.matchAll(URL_TOKEN)) {
    const trimmed = m[0].replace(TRAILING_URL_PUNCTUATION, '')
    add(m.index, m.index + trimmed.length)
  }
  for (const m of text.matchAll(EMAIL_TOKEN)) add(m.index, m.index + m[0].length)
  for (const m of text.matchAll(THAI_ABBREVIATION)) add(m.index, m.index + m[0].length)
  for (const m of text.matchAll(NUMBER_TOKEN)) add(m.index, m.index + m[0].length)
  return found.sort((a, b) => a.start - b.start)
}

// ---------------------------------------------------------------------------------------------------------------
// Spaced scripts and Vietnamese
// ---------------------------------------------------------------------------------------------------------------

const SPACED_WORD = /[\p{L}\p{N}\p{M}]+(?:['’‐‑-][\p{L}\p{N}\p{M}]+)*/gu
const SENTENCE_END = /[.!?…:;。！？]/u
const HAS_LETTER_OR_NUMBER = /[\p{L}\p{N}]/u

function spacedWords(text: string, start: number, end: number, out: Span[]): void {
  const slice = text.slice(start, end)
  for (const m of slice.matchAll(SPACED_WORD)) out.push({ start: start + m.index, end: start + m.index + m[0].length })
}

/**
 * Vietnamese: syllables as for spaced scripts, then grouped into words. Only syllables separated by white space alone
 * form a phrase; punctuation (or the end of a range) closes it.
 */
function vietnameseWords(text: string, start: number, end: number, dict: VietnameseDictionary | undefined, out: Span[]): void {
  const syllables: Span[] = []
  spacedWords(text, start, end, syllables)
  let phrase: Span[] = []
  let phraseStarts: boolean[] = []
  const flush = () => {
    if (phrase.length === 0) return
    const items: VietnameseSyllable[] = phrase.map((s, i) => ({ text: text.slice(s.start, s.end), sentenceStart: phraseStarts[i]! }))
    let i = 0
    for (const size of groupSyllables(items, dict)) {
      out.push({ start: phrase[i]!.start, end: phrase[i + size - 1]!.end })
      i += size
    }
    phrase = []
    phraseStarts = []
  }
  let previousEnd = -1
  for (const syllable of syllables) {
    // What separates this syllable from the previous letter / digit of the paragraph (or the paragraph start).
    let back = syllable.start
    while (back > 0 && !HAS_LETTER_OR_NUMBER.test(text[back - 1]!)) back--
    const gap = text.slice(back, syllable.start)
    const sentenceStart = back === 0 || SENTENCE_END.test(gap)
    if (previousEnd >= 0 && (back !== previousEnd || !/^\s+$/u.test(gap))) flush()
    phrase.push(syllable)
    phraseStarts.push(sentenceStart)
    previousEnd = syllable.end
  }
  flush()
}

// ---------------------------------------------------------------------------------------------------------------
// Unspaced scripts
// ---------------------------------------------------------------------------------------------------------------

interface WordSegmenter {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>
}

const segmenters = new Map<string, WordSegmenter | null>()

function wordSegmenter(lang: string): WordSegmenter | null {
  if (segmenters.has(lang)) return segmenters.get(lang)!
  let segmenter: WordSegmenter | null = null
  const Segmenter = (Intl as unknown as { Segmenter?: new (lang: string, options: { granularity: 'word' }) => WordSegmenter }).Segmenter
  if (typeof Segmenter === 'function') {
    try {
      segmenter = new Segmenter(lang, { granularity: 'word' })
    } catch {
      segmenter = null
    }
  }
  segmenters.set(lang, segmenter)
  return segmenter
}

/** Language whose segmenter splits a run of this script (the run's own language when it is written in it). */
const SEGMENTER_LANGUAGE: Partial<Record<ScriptCode, string>> = { Hani: 'zh', Jpan: 'ja', Thai: 'th', Laoo: 'lo', Khmr: 'km', Mymr: 'my' }

function characterWords(text: string, start: number, end: number, out: Span[]): void {
  let index = start
  for (const char of text.slice(start, end)) {
    if (HAS_LETTER_OR_NUMBER.test(char)) out.push({ start: index, end: index + char.length })
    index += char.length
  }
}

const HIRAGANA_START = /^[\p{Script=Hiragana}ー]/u
const ENDS_WITH_HAN = /\p{Script=Han}$/u
const ENDS_WITH_HIRAGANA = /[\p{Script=Hiragana}]$/u
/** Particles: never part of the word before them. */
const JA_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'で', 'と', 'も', 'の', 'へ', 'や', 'か', 'から', 'まで', 'より', 'さえ', 'でも', 'ばかり',
  'ほど', 'など', 'だけ', 'とか', 'ので', 'のに', 'ても', 'でも', 'ながら', 'けれど', 'けれども', 'しか', 'こそ', 'ね', 'よ',
  'ば', 'には', 'では', 'とは', 'へは', 'にも', 'とも', 'という', 'として', 'とすれば', 'による', 'について',
])
/** Inflection endings joined to the kana before them ("い" + "た" → "いた"). */
const JA_ENDINGS = new Set(['て', 'た', 'たり', 'って', 'った'])
/** Endings joined only after a sound-changed stem ("選ん" + "で", "泳い" + "だ"). */
const JA_VOICED_ENDINGS = new Set(['で', 'だ', 'だり', 'んで', 'んだ'])

/**
 * Japanese segments re-joined to the spec's unit (SC-502 convention: a verb or adjective with its inflection ending
 * is one word, particles and auxiliaries are separate): kana that continues a Han stem ("待" + "って") and an
 * inflection ending after kana ("い" + "た") join the word before them; particles never do.
 */
function joinJapaneseInflections(text: string, words: Span[]): Span[] {
  const out: Span[] = []
  for (const word of words) {
    const previous = out[out.length - 1]
    const segment = text.slice(word.start, word.end)
    if (previous && previous.end === word.start && HIRAGANA_START.test(segment) && !JA_PARTICLES.has(segment)) {
      const before = text.slice(previous.start, previous.end)
      const joins =
        ENDS_WITH_HAN.test(before) ||
        (ENDS_WITH_HIRAGANA.test(before) && JA_ENDINGS.has(segment)) ||
        (/[んい]$/u.test(before) && JA_VOICED_ENDINGS.has(segment))
      if (joins) {
        previous.end = word.end
        continue
      }
    }
    out.push({ ...word })
  }
  return out
}

function unspacedWords(text: string, start: number, end: number, script: ScriptCode, lang: string, dicts: WordDictionaries, out: Span[]): void {
  const segmenterLang = lang.startsWith('und-') ? SEGMENTER_LANGUAGE[script] : lang
  const segmenter = segmenterLang ? wordSegmenter(segmenterLang) : null
  if (!segmenter) {
    characterWords(text, start, end, out)
    return
  }
  const words: Span[] = []
  for (const s of segmenter.segment(text.slice(start, end))) {
    if (s.isWordLike !== false && HAS_LETTER_OR_NUMBER.test(s.segment)) {
      words.push({ start: start + s.index, end: start + s.index + s.segment.length })
    }
  }
  if (script === 'Jpan' || segmenterLang === 'ja') out.push(...joinJapaneseInflections(text, words))
  else if (segmenterLang === 'zh') out.push(...splitChineseFunctionWords(text, words))
  else if (segmenterLang === 'th') out.push(...joinThaiWords(text, words, dicts.th))
  else out.push(...words)
}

const ZH_NUMERAL = /^[一二三四五六七八九十兩两幾几半百千萬万]$/u
const ZH_MEASURE = new Set([...'個个碗天句隻只匹條条本張张件位次年夥伙腳脚眼段歲岁塊块口頭头回趟遍種种樣样點点層层步聲声封把間间'])
const ZH_PARTICLE = new Set(['的', '了', '着', '著'])
/** Dictionary words that end in one of those characters. */
const ZH_PARTICLE_WORDS = new Set([
  '目的', '似的', '有的', '別的', '别的', '為了', '为了', '除了', '罷了', '罢了', '算了',
  '沿着', '接着', '跟着', '隨着', '随着', '向着', '對着', '对着', '朝着', '睡着', '顯著', '显著', '土著',
])

/**
 * Chinese segments split to the spec's unit (SC-502 convention, after 《現代漢語詞典》): the aspect particles 了 / 着
 * and 的 are separate words ("我的" → "我" + "的"), and so is a measure word after a one-character numeral
 * ("一個" → "一" + "個"); dictionary words that end in those characters stay whole.
 */
function splitChineseFunctionWords(text: string, words: Span[]): Span[] {
  const out: Span[] = []
  for (const word of words) {
    const segment = text.slice(word.start, word.end)
    const chars = [...segment]
    if (chars.length < 2) {
      out.push(word)
      continue
    }
    const cuts = new Set<number>()
    if (ZH_NUMERAL.test(chars[0]!) && ZH_MEASURE.has(chars[1]!)) cuts.add(chars[0]!.length)
    if (ZH_PARTICLE.has(chars[chars.length - 1]!) && !ZH_PARTICLE_WORDS.has(segment)) {
      cuts.add(segment.length - chars[chars.length - 1]!.length)
    }
    let from = word.start
    for (const cut of [...cuts].sort((a, b) => a - b)) {
      out.push({ start: from, end: word.start + cut })
      from = word.start + cut
    }
    out.push({ start: from, end: word.end })
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------------------------

function declaredAt(spans: readonly LangSpan[] | undefined, offset: number): string | undefined {
  if (!spans) return undefined
  let found: string | undefined
  for (const span of spans) if (offset >= span.start && offset < span.end) found = span.lang // innermost = last
  return found
}

/** A run that crosses the edge of a declared-language span is cut there, so each part gets its own language. */
function splitAtDeclaredLangs(runs: ScriptRun[], spans: readonly LangSpan[] | undefined): ScriptRun[] {
  if (!spans || spans.length === 0) return runs
  const edges = [...new Set(spans.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b)
  const out: ScriptRun[] = []
  for (const run of runs) {
    let from = run.start
    for (const edge of edges) {
      if (edge > from && edge < run.end) {
        out.push({ ...run, start: from, end: edge })
        from = edge
      }
    }
    out.push({ ...run, start: from, end: run.end })
  }
  return out
}

function wordsOfRange(text: string, start: number, end: number, run: ScriptRun, lang: string, dicts: WordDictionaries, out: Span[]): void {
  if (end <= start) return
  if (UNSPACED_SCRIPTS.has(run.script)) unspacedWords(text, start, end, run.script, lang, dicts, out)
  else if (run.script === 'Latn' && lang === 'vi') vietnameseWords(text, start, end, dicts.vi, out)
  else if (SPACED_SCRIPTS.has(run.script) || run.script === 'Zyyy') spacedWords(text, start, end, out)
  else characterWords(text, start, end, out)
}

/** Every word of one paragraph, in order. */
export function wordSpans(paragraph: string, context: WordContext = {}, dicts: WordDictionaries = {}): WordSpan[] {
  const result: WordSpan[] = []
  if (!paragraph) return result
  const tokens = protectedTokens(paragraph)
  for (const run of splitAtDeclaredLangs(scriptRuns(paragraph), context.declaredLangs)) {
    const lang = resolveRunLanguage(run, paragraph, { declared: declaredAt(context.declaredLangs, run.start), book: context.bookLang })
    const spans: Span[] = []
    let cursor = run.start
    for (const token of tokens) {
      if (token.end <= cursor || token.start >= run.end) continue
      if (token.start >= run.start) {
        wordsOfRange(paragraph, cursor, token.start, run, lang, dicts, spans)
        spans.push({ start: token.start, end: token.end })
      }
      cursor = Math.max(cursor, token.end)
    }
    wordsOfRange(paragraph, cursor, run.end, run, lang, dicts, spans)
    for (const span of spans) result.push({ start: span.start, end: span.end, lang, script: run.script })
  }
  return result.sort((a, b) => a.start - b.start)
}

/** Number of words of a paragraph, and per language (the values add up to `total`). */
export function countWords(paragraph: string, context: WordContext = {}, dicts: WordDictionaries = {}): { total: number; byLang: Record<string, number> } {
  const byLang: Record<string, number> = {}
  const spans = wordSpans(paragraph, context, dicts)
  for (const span of spans) byLang[span.lang] = (byLang[span.lang] ?? 0) + 1
  return { total: spans.length, byLang }
}

/**
 * Offsets where a "Whole words" match may start or end: both ends of every word, and inside Vietnamese text every
 * syllable boundary too ("học" is whole in "học sinh").
 */
export function wordBoundaries(text: string, context: WordContext = {}, dicts: WordDictionaries = {}): ReadonlySet<number> {
  const boundaries = new Set<number>()
  for (const span of wordSpans(text, context, dicts)) {
    boundaries.add(span.start)
    boundaries.add(span.end)
    if (span.lang === 'vi') {
      for (const m of text.slice(span.start, span.end).matchAll(/\s+/gu)) {
        boundaries.add(span.start + m.index)
        boundaries.add(span.start + m.index + m[0].length)
      }
    }
  }
  return boundaries
}

/** The word lists a paragraph needs: `vi` when it holds a Vietnamese run, `th` when it holds a Thai one. */
export function dictionariesNeeded(paragraph: string, context: WordContext = {}): Set<WordDictionaryLanguage> {
  const needed = new Set<WordDictionaryLanguage>()
  for (const run of splitAtDeclaredLangs(scriptRuns(paragraph), context.declaredLangs)) {
    if (run.script === 'Thai') needed.add('th')
    else if (run.script === 'Latn' && !needed.has('vi')) {
      const lang = resolveRunLanguage(run, paragraph, { declared: declaredAt(context.declaredLangs, run.start), book: context.bookLang })
      if (lang === 'vi') needed.add('vi')
    }
  }
  return needed
}

/** Load the word lists of `languages` (each once per process / worker; relative lazy imports). */
export async function loadWordDictionaries(languages: Iterable<WordDictionaryLanguage>, into: WordDictionaries = {}): Promise<WordDictionaries> {
  for (const lang of languages) {
    if (lang === 'vi') into.vi ??= await loadVietnameseDictionary()
    else if (lang === 'th') into.th ??= await loadThaiDictionary()
  }
  return into
}
