/**
 * In-book full-text search primitives, shared by both hosts and by the renderer (spec 020-5, research R6):
 *
 * - candidates: `toTrigramMatchExpression` builds the FTS5 `trigram` phrase over the NFKC-folded chunk text written by
 *   the indexer (`foldForSearch`); a query under 3 folded characters returns `null` and the host scans the chunks;
 * - exact match: `createTextMatcher` runs on the ORIGINAL text through the `foldForSearch` offset map, so offsets are
 *   offsets into the original string. By default a match is found anywhere ("学" in "学生", "ook" in "book");
 *   "Whole words" asks both ends to be word-rule boundaries (`wordBoundaries`, R2).
 *
 * Query tokens are still runs of letters, numbers, combining marks and private-use characters; tokens of a query are
 * matched in order, separated in the text by any run of other characters.
 */
import { wordBoundaries } from '../text/words/word-rule.js'

/** Same token classes as FTS5 `unicode61` (`L* N* Co`, plus combining marks, which it keeps in-token). */
const WORD_CHAR = '[\\p{L}\\p{N}\\p{M}\\p{Co}]'
const NON_WORD_CHAR = '[^\\p{L}\\p{N}\\p{M}\\p{Co}]'
const WORD_RUN = new RegExp(`${WORD_CHAR}+`, 'gu')
/** A base character plus the combining marks that follow it (or stray marks). */
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu
const MARKS = /\p{M}+/gu
const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\/]/g
/** Inside `[...]` (`u` flag): only these need a backslash — and `\-` is only legal in here. */
const CLASS_SPECIALS = /[\\\]^-]/g

/** Longer queries are cut (FTS5 phrase cost and regex size both grow with token count). */
export const TEXT_SEARCH_MAX_TOKENS = 32
/**
 * A trailing token shorter than this is matched as a whole word, never as a prefix: `a*` would
 * expand to every indexed term starting with "a" in the whole library (the FTS5 `prefix='2 3'`
 * indexes only cover 2- and 3-character prefixes).
 */
export const TEXT_SEARCH_MIN_PREFIX_CHARS = 2

export interface TextSearchOptions {
  /** "Hello" does not match "hello". */
  matchCase: boolean
  /** "viet" does not match "Việt". Off by default — FTS5 folds diacritics in the index. */
  matchDiacritics: boolean
  /** "read" does not match "reader". Off: the query is found anywhere, also inside a word. */
  wholeWords: boolean
}

export const DEFAULT_TEXT_SEARCH_OPTIONS: Readonly<TextSearchOptions> = Object.freeze({
  matchCase: false,
  matchDiacritics: false,
  wholeWords: false,
})

/** A parsed, non-empty query. Build it once, reuse for FTS and for every chunk / section. */
export interface TextSearchQuery {
  /** Query words in order (unicode61 tokens of the raw input, NFC). */
  tokens: readonly string[]
  /** True when the last token also matches longer words (search-as-you-type friendly). */
  prefixLast: boolean
  options: Readonly<TextSearchOptions>
}

/** Half-open `[start, end)` UTF-16 offsets into the searched text. */
export interface TextMatch {
  start: number
  end: number
}

export interface TextMatcher {
  readonly query: TextSearchQuery
  /** Every match in `text`, in order, non-overlapping. */
  find(text: string): TextMatch[]
}

/** unicode61-compatible word tokens of `text`. */
export function searchTokens(text: string): string[] {
  return text.match(WORD_RUN) ?? []
}

/**
 * Number of words starting before `end` (default: the whole text) — the unit of
 * `book_chunks.word_count`, and, for a match start, the 0-based index of the matched word.
 */
export function countSearchWords(text: string, end = text.length): number {
  let count = 0
  const re = new RegExp(WORD_RUN.source, 'gu')
  for (let word = re.exec(text); word && word.index < end; word = re.exec(text)) count += 1
  return count
}

/** Parse raw user input. Returns null when it holds no searchable word. */
export function parseTextSearchQuery(
  raw: string,
  options: Partial<TextSearchOptions> = {},
): TextSearchQuery | null {
  const merged: TextSearchOptions = { ...DEFAULT_TEXT_SEARCH_OPTIONS, ...options }
  const tokens = searchTokens(raw.normalize('NFKC')).slice(0, TEXT_SEARCH_MAX_TOKENS)
  const last = tokens[tokens.length - 1]
  if (last === undefined) return null
  return {
    tokens,
    prefixLast: !merged.wholeWords && Array.from(last).length >= TEXT_SEARCH_MIN_PREFIX_CHARS,
    options: merged,
  }
}

/**
 * FTS5 `MATCH` expression for the query: one phrase (tokens must be adjacent, in order), with a
 * prefix star on the last token when `prefixLast`. Tokens only ever contain word characters, so
 * wrapping them in double quotes can't be broken out of — no FTS5 syntax injection (`OR`, `NEAR`,
 * column filters, stray quotes are all impossible).
 */
export function toFts5MatchExpression(query: TextSearchQuery): string {
  return `"${query.tokens.join(' ')}"${query.prefixLast ? '*' : ''}`
}

/** Shorter folded queries cannot use the `trigram` index: the host scans the chunks in reading order instead. */
export const TRIGRAM_MIN_CHARS = 3

/**
 * NFKC per code point, with a map from each folded UTF-16 position back to the original position of the character
 * that produced it (`map[folded.length] = text.length`). Full-width forms, ligatures and other compatibility forms
 * fold ("Ａ" → "A", "ﬁ" → "fi", "①" → "1"); hiragana / katakana and simplified / traditional Chinese stay distinct.
 * Combining sequences are not composed, so NFD text stays NFD (the matcher accepts both forms).
 */
export function foldForSearch(text: string): { folded: string; map: Uint32Array } {
  const parts: string[] = []
  const starts: number[] = []
  let index = 0
  for (const char of text) {
    const folded = char.normalize('NFKC')
    parts.push(folded)
    for (let i = 0; i < folded.length; i++) starts.push(index)
    index += char.length
  }
  const map = new Uint32Array(starts.length + 1)
  map.set(starts)
  map[starts.length] = text.length
  return { folded: parts.join(''), map }
}

/**
 * FTS5 `trigram` phrase for the query (its tokens, NFKC, joined by one space), or `null` when that phrase has fewer
 * than `TRIGRAM_MIN_CHARS` characters. A `"` would be doubled; tokens never contain one, so no FTS5 syntax (`OR`,
 * `NEAR`, column filters) can be injected.
 */
export function toTrigramMatchExpression(query: TextSearchQuery): string | null {
  const phrase = query.tokens.join(' ').normalize('NFKC')
  if (Array.from(phrase).length < TRIGRAM_MIN_CHARS) return null
  return `"${phrase.replace(/"/g, '""')}"`
}

// ---------------------------------------------------------------------------------------------
// Matching. Case / diacritic variants are compiled INTO the regex; the searched text is never
// rewritten, so a match's offsets are offsets into the original string (no folding pass over the
// book, no offset map) and the scan runs at native regex speed.
// ---------------------------------------------------------------------------------------------

/**
 * Code points scanned to learn which characters fold together: Latin (incl. Vietnamese, Latin
 * Extended Additional), Greek, Cyrillic, Hebrew, Arabic, Indic scripts, kana… Hangul syllables
 * (U+AC00+) decompose into several jamo rather than base + marks, so they never fold to one char.
 */
const FOLD_SCAN_END = 0x3100

/** `base char -> every char that folds to it`, per case mode. Built lazily, once per process. */
const variantTables = new Map<boolean, Map<string, string[]>>()

function stripDiacritics(text: string, matchCase: boolean): string {
  const base = text.normalize('NFD').replace(MARKS, '')
  return matchCase ? base : base.toLowerCase()
}

function variantTable(matchCase: boolean): Map<string, string[]> {
  let table = variantTables.get(matchCase)
  if (table) return table
  table = new Map()
  const letterOrNumber = /[\p{L}\p{N}]/u
  for (let code = 0; code < FOLD_SCAN_END; code += 1) {
    const char = String.fromCharCode(code)
    if (!letterOrNumber.test(char)) continue
    const folded = stripDiacritics(char, matchCase)
    if (folded.length !== 1) continue
    const variants = table.get(folded)
    if (variants) variants.push(char)
    else table.set(folded, [char])
  }
  variantTables.set(matchCase, table)
  return table
}

function escapeRegExp(text: string): string {
  return text.replace(REGEXP_SPECIALS, '\\$&')
}

function escapeClassChar(char: string): string {
  return char.replace(CLASS_SPECIALS, '\\$&')
}

/**
 * Diacritic-insensitive pattern for one query character: every character that folds to the same
 * base ("e" -> [eèéẹẻẽêềếệểễ…]), then `\p{M}*` so decomposed text ("e" + U+0323 + U+0302) is
 * covered too and the match spans the whole letter.
 */
function foldedCharPattern(char: string, matchCase: boolean): string {
  const folded = stripDiacritics(char, matchCase)
  if (folded.length === 0) return '' // a lone combining mark in the query — ignored, like FTS5
  const variants = folded.length === 1 ? variantTable(matchCase).get(folded) : undefined
  const body =
    variants && variants.length > 1
      ? `[${variants.map(escapeClassChar).join('')}]`
      : escapeRegExp(folded.length === 1 ? folded : char)
  return `${body}\\p{M}*`
}

/**
 * Diacritic-sensitive pattern for one query cluster: its precomposed or decomposed spelling, and
 * no further combining mark after it ("e" must not match the "e" of a decomposed "é").
 */
function exactClusterPattern(cluster: string): string {
  const composed = cluster.normalize('NFC')
  const decomposed = cluster.normalize('NFD')
  const body =
    composed === decomposed
      ? escapeRegExp(composed)
      : `(?:${escapeRegExp(composed)}|${escapeRegExp(decomposed)})`
  return `${body}(?!\\p{M})`
}

function tokenPattern(token: string, options: Readonly<TextSearchOptions>): string {
  if (options.matchDiacritics) {
    return (token.match(CLUSTER) ?? []).map(exactClusterPattern).join('')
  }
  return Array.from(token)
    .map((char) => foldedCharPattern(char, options.matchCase))
    .join('')
}

/** Original end offset of a folded end position: the end of the source character when it falls inside its expansion. */
function originalEnd(map: Uint32Array, foldedEnd: number): number {
  const last = map.length - 1
  if (foldedEnd >= last) return map[last]!
  if (foldedEnd === 0 || map[foldedEnd] !== map[foldedEnd - 1]) return map[foldedEnd]!
  let i = foldedEnd
  while (i < last && map[i] === map[foldedEnd - 1]) i++
  return map[i]!
}

/**
 * Exact matcher for a query: tokens in order, separated in the text by any run of non-word characters (so "old man"
 * matches "old, man"). The regex runs on `foldForSearch(text)` and matches are mapped back to original offsets.
 *
 * Without `wholeWords` a match may start and end anywhere. With it, both ends must be in `boundaries(text)` (default:
 * the word rule without a language context; hosts pass the chunk's context, R2 / R6).
 */
export function createTextMatcher(
  query: TextSearchQuery,
  boundaries: (text: string) => ReadonlySet<number> = (text) => wordBoundaries(text),
): TextMatcher {
  const parts = query.tokens
    .map((token) => tokenPattern(token, query.options))
    .filter((part) => part.length > 0)

  const pattern =
    parts.length === 0 ? null : new RegExp(parts.join(`${NON_WORD_CHAR}+`), query.options.matchCase ? 'gu' : 'giu')

  return {
    query,
    find(text: string): TextMatch[] {
      if (!pattern || !text) return []
      const { folded, map } = foldForSearch(text)
      const re = new RegExp(pattern) // own lastIndex: find() is re-entrant
      const matches: TextMatch[] = []
      let edges: ReadonlySet<number> | null = null
      for (let found = re.exec(folded); found; found = re.exec(folded)) {
        const start = map[found.index]!
        const end = originalEnd(map, found.index + found[0].length)
        let rejected = found[0].length === 0
        if (!rejected && query.options.wholeWords) {
          edges ??= boundaries(text)
          rejected = !edges.has(start) || !edges.has(end)
        }
        if (rejected) {
          // Retry one code point later — a real match may start inside the rejected span. (Stepping into a surrogate
          // pair would make a `u` regex back up to the same spot forever.)
          re.lastIndex = found.index + ((folded.codePointAt(found.index) ?? 0) > 0xffff ? 2 : 1)
          continue
        }
        matches.push({ start, end })
      }
      return matches
    },
  }
}
