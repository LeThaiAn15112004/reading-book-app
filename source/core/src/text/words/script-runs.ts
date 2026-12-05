/**
 * Split a paragraph into runs of one writing system (spec 020-5, research R2 / R4). Pure: Unicode property regexes
 * only (ES2018), no DOM / Node.
 *
 * Scripts are ISO 15924 codes, so a run without a language can be tagged `und-<Script>`. Han, Hiragana and Katakana
 * form ONE run (Japanese mixes them inside a word); the run is `Jpan` when it holds any kana, else `Hani`. Common and
 * Inherited characters (spaces, punctuation, digits, combining marks) join the previous run, or the next one at the
 * start of the paragraph.
 */

export type ScriptCode =
  | 'Latn'
  | 'Hani'
  | 'Jpan'
  | 'Hang'
  | 'Thai'
  | 'Laoo'
  | 'Khmr'
  | 'Mymr'
  | 'Cyrl'
  | 'Grek'
  | 'Arab'
  | 'Hebr'
  | 'Deva'
  /** Common / Inherited only (digits, punctuation, spaces). */
  | 'Zyyy'
  /** Any other script: no splitter, one word per character (FR-006e). */
  | 'Zzzz'

export interface ScriptRun {
  /** Half-open UTF-16 offsets into the paragraph. */
  start: number
  end: number
  script: ScriptCode
}

/** Scripts whose words are separated by spaces (split at white space and punctuation). */
export const SPACED_SCRIPTS: ReadonlySet<ScriptCode> = new Set(['Latn', 'Hang', 'Cyrl', 'Grek', 'Arab', 'Hebr', 'Deva'])

/** Scripts written without spaces that `Intl.Segmenter` splits into words. */
export const UNSPACED_SCRIPTS: ReadonlySet<ScriptCode> = new Set(['Hani', 'Jpan', 'Thai', 'Laoo', 'Khmr', 'Mymr'])

type CharClass = Exclude<ScriptCode, 'Jpan' | 'Zyyy'> | 'Kana' | 'Common'

const CLASSES: ReadonlyArray<readonly [CharClass, RegExp]> = [
  ['Latn', /\p{Script=Latin}/u],
  ['Hani', /\p{Script=Han}/u],
  ['Kana', /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u],
  ['Hang', /\p{Script=Hangul}/u],
  ['Thai', /\p{Script=Thai}/u],
  ['Laoo', /\p{Script=Lao}/u],
  ['Khmr', /\p{Script=Khmer}/u],
  ['Mymr', /\p{Script=Myanmar}/u],
  ['Cyrl', /\p{Script=Cyrillic}/u],
  ['Grek', /\p{Script=Greek}/u],
  ['Arab', /\p{Script=Arabic}/u],
  ['Hebr', /\p{Script=Hebrew}/u],
  ['Deva', /\p{Script=Devanagari}/u],
]

const COMMON = /[\p{Script=Common}\p{Script=Inherited}]/u

function classOf(char: string): CharClass {
  // The prolonged sound mark ー is Common, but it only ever appears inside Japanese words.
  if (char === 'ー') return 'Kana'
  if (COMMON.test(char)) return 'Common'
  for (const [name, re] of CLASSES) if (re.test(char)) return name
  return 'Zzzz'
}

/** Han and kana share a run; the run's script is decided once it is complete. */
function groupOf(cls: CharClass): string {
  return cls === 'Hani' || cls === 'Kana' ? 'CJ' : cls
}

export function scriptRuns(text: string): ScriptRun[] {
  const runs: { start: number; end: number; group: string; hasKana: boolean }[] = []
  let index = 0
  for (const char of text) {
    const cls = classOf(char)
    const next = index + char.length
    if (cls === 'Common') {
      const last = runs[runs.length - 1]
      if (last) last.end = next // leading Common characters join the first run (its start is 0)
    } else {
      const group = groupOf(cls)
      const last = runs[runs.length - 1]
      if (last && last.group === group) {
        last.end = next
      } else {
        runs.push({ start: runs.length === 0 ? 0 : index, end: next, group, hasKana: false })
      }
      const run = runs[runs.length - 1]!
      if (cls === 'Kana') run.hasKana = true
    }
    index = next
  }
  if (runs.length === 0) return text.length > 0 ? [{ start: 0, end: text.length, script: 'Zyyy' }] : []
  return runs.map((r) => ({
    start: r.start,
    end: r.end,
    script: r.group === 'CJ' ? (r.hasKana ? 'Jpan' : 'Hani') : (r.group as ScriptCode),
  }))
}
