/**
 * Vietnamese words written as several syllables (spec 020-5, FR-006e, research R3): "học sinh" is ONE word.
 *
 * Forward longest match over the syllables of a phrase, up to 4 syllables, against a dictionary of multi-syllable
 * words; a sequence that matches nothing stays one word per syllable. A run of capitalised syllables is a proper name
 * and one word ("Trần Văn Sửu"): two or more inside a sentence, three or more at the start of a sentence (where a
 * capital letter alone says nothing: "Thằng Tý" is two words).
 *
 * The dictionary is in-repo data (`data/vi-compounds.ts`, CC BY-SA 4.0, see THIRD_PARTY_NOTICES.md), loaded by a lazy
 * relative import only when a Vietnamese run appears. Entries and lookups both go through `vietnameseKey`, which
 * also makes the two tone-mark placements equal ("hoà" = "hòa", "thuỷ" = "thủy").
 */

export interface VietnameseDictionary {
  has(entry: string): boolean
  /** Longest entry, in syllables (at most 4 are tried). */
  maxSyllables: number
}

export interface VietnameseSyllable {
  text: string
  /** First syllable of a sentence (paragraph start, or after `.`, `!`, `?`, `…`, `:`). */
  sentenceStart: boolean
}

const MAX_GROUP = 4
const TONE = /[̣̀́̃̉]/u
const TONES = /[̣̀́̃̉]/gu
/** oa / oe / uy without a final consonant: the syllables whose tone is placed differently by the old and new rules. */
const OLD_NEW_TONE = /^([bcdđghklmnprstvx]*)([ou])([aey])$/u

/** One syllable in its lookup form: lowercase, NFC, tone on the second vowel of oa / oe / uy ("thủy" → "thuỷ"). */
export function canonicalSyllable(syllable: string): string {
  const decomposed = syllable.toLowerCase().normalize('NFD')
  const tone = decomposed.match(TONE)?.[0]
  if (!tone) return decomposed.normalize('NFC')
  const bare = decomposed.replace(TONES, '')
  const m = OLD_NEW_TONE.exec(bare.normalize('NFC'))
  if (m && !m[1]!.endsWith('q')) return `${m[1]}${m[2]}${m[3]}${tone}`.normalize('NFC')
  return decomposed.normalize('NFC')
}

/** Lookup key of a word: its syllables in lookup form, joined by one space. */
export function vietnameseKey(syllables: readonly string[]): string {
  return syllables.map(canonicalSyllable).join(' ')
}

/** A dictionary over multi-syllable entries ("học sinh"); single syllables are ignored. */
export function createVietnameseDictionary(entries: Iterable<string>): VietnameseDictionary {
  const keys = new Set<string>()
  let maxSyllables = 1
  for (const entry of entries) {
    const syllables = entry.trim().split(/\s+/)
    if (syllables.length < 2) continue
    keys.add(vietnameseKey(syllables))
    if (syllables.length > maxSyllables) maxSyllables = syllables.length
  }
  return { has: (entry) => keys.has(entry), maxSyllables: Math.min(maxSyllables, MAX_GROUP) }
}

const CAPITAL = /^\p{Lu}/u

function capitalised(syllable: VietnameseSyllable): boolean {
  return CAPITAL.test(syllable.text)
}

/**
 * Group the syllables of one phrase (syllables separated only by spaces) into words. Returns the size of each word,
 * in order; the sizes add up to `syllables.length`.
 */
export function groupSyllables(syllables: readonly VietnameseSyllable[], dict?: VietnameseDictionary): number[] {
  const sizes: number[] = []
  const longest = Math.min(dict?.maxSyllables ?? 1, MAX_GROUP)
  let i = 0
  while (i < syllables.length) {
    const first = syllables[i]!
    if (capitalised(first)) {
      let j = i + 1
      while (j < syllables.length && capitalised(syllables[j]!)) j++
      const run = j - i
      if (run >= (first.sentenceStart ? 3 : 2)) {
        sizes.push(run)
        i = j
        continue
      }
    }
    let size = 1
    if (dict) {
      for (let k = Math.min(longest, syllables.length - i); k >= 2; k--) {
        if (dict.has(vietnameseKey(syllables.slice(i, i + k).map((s) => s.text)))) {
          size = k
          break
        }
      }
    }
    sizes.push(size)
    i += size
  }
  return sizes
}

let dictionaryPromise: Promise<VietnameseDictionary> | null = null

/** The bundled dictionary (CC BY-SA 4.0 data), loaded once, on first use. */
export function loadVietnameseDictionary(): Promise<VietnameseDictionary> {
  dictionaryPromise ??= import('./data/vi-compounds.js').then((m) => createVietnameseDictionary(m.VI_COMPOUNDS))
  return dictionaryPromise
}
