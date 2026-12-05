/**
 * Thai words written as several dictionary pieces (spec 020-5, research R2 update 2026-12-04): ICU splits Thai finer
 * than the dictionary unit of SC-502 ("รวม" + "ถึง", "พระ" + "ราช" + "บัญญัติ"). Adjacent ICU segments are joined by
 * forward longest match (up to 4 segments) when the joined text is a word of the list; `ๆ` (mai yamok) joins the word
 * it repeats ("ใด ๆ").
 *
 * The list is in-repo data (`data/th-words.ts`, CC BY-SA 4.0, see THIRD_PARTY_NOTICES.md), loaded by a lazy relative
 * import only when a Thai run appears.
 */

export interface ThaiDictionary {
  has(word: string): boolean
}

interface Span {
  start: number
  end: number
}

const MAX_JOIN = 4
const MAI_YAMOK = 'ๆ'

export function createThaiDictionary(entries: Iterable<string>): ThaiDictionary {
  const words = new Set<string>()
  for (const entry of entries) {
    const word = entry.trim().normalize('NFC')
    if (word) words.add(word)
  }
  return { has: (word) => words.has(word.normalize('NFC')) }
}

/** Join ICU word segments of a Thai run (`words` in order, offsets into `text`). */
export function joinThaiWords(text: string, words: readonly Span[], dict?: ThaiDictionary): Span[] {
  const out: Span[] = []
  let i = 0
  while (i < words.length) {
    const word = words[i]!
    if (text.slice(word.start, word.end) === MAI_YAMOK && out.length > 0 && /^\s*$/u.test(text.slice(out[out.length - 1]!.end, word.start))) {
      out[out.length - 1]!.end = word.end
      i++
      continue
    }
    let size = 1
    if (dict) {
      for (let k = Math.min(MAX_JOIN, words.length - i); k >= 2; k--) {
        let adjacent = true
        for (let j = i + 1; j < i + k; j++) if (words[j]!.start !== words[j - 1]!.end) adjacent = false
        if (adjacent && dict.has(text.slice(word.start, words[i + k - 1]!.end))) {
          size = k
          break
        }
      }
    }
    out.push({ start: word.start, end: words[i + size - 1]!.end })
    i += size
  }
  return out
}

let dictionaryPromise: Promise<ThaiDictionary> | null = null

/** The bundled list (CC BY-SA 4.0 data), loaded once, on first use. */
export function loadThaiDictionary(): Promise<ThaiDictionary> {
  dictionaryPromise ??= import('./data/th-words.js').then((m) => createThaiDictionary(m.TH_WORDS))
  return dictionaryPromise
}
