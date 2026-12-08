/**
 * Word count as both hosts' panels show it (spec 020-5, T044; data-model "WordCountView", research R12). Pure.
 *
 * - `toWordCountView`: the stats DTO → the figures the UI shows: the book's total, the current chapter, the words per
 *   language (only when there are 2 or more languages, largest first, each with its display name or script), and the
 *   parts not counted.
 * - `chapterRangeFor`: which `chapterIndex` range is "this chapter" for the open book (EPUB spine section, PDF outline
 *   entry or the page itself, Markdown heading section; none for TXT).
 */

/** Words of one language as the hosts send them (`lang` = BCP 47 tag or `und-<Script>`). */
export interface WordCountLanguage {
  lang: string
  words: number
}

export interface WordCountSkipped {
  count: number
  unit: 'page' | 'section'
}

/** The `ok` / `indexing` / failure shapes of `WordCountStatsDto` that the view reads (structural, no app import). */
export type WordCountStatsLike =
  | {
      state: 'ok'
      words: number
      charactersWithSpaces: number
      charactersNoSpaces: number
      lines: number
      nonAsianWords: number
      asianCharacters: number
      byLanguage?: readonly WordCountLanguage[]
      chapter?: { label: string; words: number; byLanguage: readonly WordCountLanguage[] }
      notCounted?: WordCountSkipped
    }
  | { state: 'indexing'; partsDone?: number; partsTotal?: number | null }
  | { state: 'unsupported' }
  | { state: 'noText' }
  | { state: 'error'; message: string }

/** Script codes the catalogues name (`und-<Script>` rows); anything else is `Other`. */
export type WordCountScript =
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
  | 'Other'

const NAMED_SCRIPTS: ReadonlySet<string> = new Set(['Latn', 'Hani', 'Jpan', 'Hang', 'Thai', 'Laoo', 'Khmr', 'Mymr', 'Cyrl', 'Grek', 'Arab', 'Hebr', 'Deva'])

export interface WordCountLanguageRow {
  lang: string
  words: number
  /** The language's name in the UI language (`Intl.DisplayNames`), when `lang` names a language. */
  name: string | null
  /** For `und-<Script>` rows (language not known): the script, for its catalogue label. */
  script: WordCountScript | null
}

export interface WordCountViewChapter {
  label: string
  words: number
  /** Empty unless the chapter has words in 2 or more languages. */
  byLanguage: WordCountLanguageRow[]
}

export type WordCountView =
  | {
      state: 'ok'
      total: number
      chapter: WordCountViewChapter | null
      /** Empty unless the book has words in 2 or more languages. */
      byLanguage: WordCountLanguageRow[]
      /** Null when nothing was skipped. */
      notCounted: WordCountSkipped | null
      characters: { withSpaces: number; noSpaces: number; lines: number; nonAsianWords: number; asianCharacters: number }
    }
  | { state: 'indexing'; partsDone: number | null; partsTotal: number | null }
  | { state: 'unsupported' }
  | { state: 'noText' }
  | { state: 'error'; message: string }

const displayNames = new Map<string, Intl.DisplayNames | null>()

function languageNames(uiLanguage: string): Intl.DisplayNames | null {
  if (!displayNames.has(uiLanguage)) {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([uiLanguage], { type: 'language' })
    } catch {
      names = null
    }
    displayNames.set(uiLanguage, names)
  }
  return displayNames.get(uiLanguage) ?? null
}

/** One row: its display name (a language) or its script (`und-<Script>`). */
export function wordCountLanguageRow(entry: WordCountLanguage, uiLanguage = 'en'): WordCountLanguageRow {
  const lang = entry.lang
  if (lang === 'und' || lang.startsWith('und-')) {
    const code = lang.slice(4)
    return { lang, words: entry.words, name: null, script: NAMED_SCRIPTS.has(code) ? (code as WordCountScript) : 'Other' }
  }
  let name: string | null = null
  try {
    name = languageNames(uiLanguage)?.of(lang) ?? null
  } catch {
    name = null
  }
  return { lang, words: entry.words, name: name && name !== lang ? name : lang, script: null }
}

/** Rows largest first (ties by tag), only when there are 2 or more languages with words. */
export function wordCountLanguageRows(entries: readonly WordCountLanguage[] | undefined, uiLanguage = 'en'): WordCountLanguageRow[] {
  const rows = (entries ?? []).filter((e) => e.words > 0)
  if (rows.length < 2) return []
  return [...rows]
    .sort((a, b) => b.words - a.words || a.lang.localeCompare(b.lang))
    .map((entry) => wordCountLanguageRow(entry, uiLanguage))
}

export function toWordCountView(dto: WordCountStatsLike, uiLanguage = 'en'): WordCountView {
  switch (dto.state) {
    case 'ok':
      return {
        state: 'ok',
        total: dto.words,
        chapter: dto.chapter
          ? { label: dto.chapter.label, words: dto.chapter.words, byLanguage: wordCountLanguageRows(dto.chapter.byLanguage, uiLanguage) }
          : null,
        byLanguage: wordCountLanguageRows(dto.byLanguage, uiLanguage),
        notCounted: dto.notCounted && dto.notCounted.count > 0 ? { count: dto.notCounted.count, unit: dto.notCounted.unit } : null,
        characters: {
          withSpaces: dto.charactersWithSpaces,
          noSpaces: dto.charactersNoSpaces,
          lines: dto.lines,
          nonAsianWords: dto.nonAsianWords,
          asianCharacters: dto.asianCharacters,
        },
      }
    case 'indexing':
      return { state: 'indexing', partsDone: dto.partsDone ?? null, partsTotal: dto.partsTotal ?? null }
    case 'error':
      return { state: 'error', message: dto.message }
    default:
      return { state: dto.state }
  }
}

// ── "This chapter" (R12) ───────────────────────────────────────────────────────────────────────────────────────

export interface ChapterRangeInputs {
  format: 'epub' | 'pdf' | 'txt' | 'md' | null
  /** EPUB: the current spine index. */
  epubSpineIndex?: number | null
  /** PDF: the current 0-based page, the page count and the outline entries' 0-based start pages. */
  pdfPage?: number | null
  pdfPageCount?: number
  pdfOutlineStarts?: readonly number[]
  /** Markdown: the heading the reader is in (index among all headings), null before the first one. */
  mdActiveHeading?: number | null
  /** The chapter's name as the reader shows it ('' when the book names nothing here). */
  label: string
}

export interface ChapterRange {
  kind: 'chapter'
  /** `chapterIndex` range, inclusive. */
  from: number
  to: number
  label: string
  /** `page`: a PDF without an outline counts the current page ("This page"). */
  labelKind: 'chapter' | 'page'
}

/** The current chapter's `chapterIndex` range, or null (TXT: one flow; a place not known yet). */
export function chapterRangeFor(inputs: ChapterRangeInputs): ChapterRange | null {
  switch (inputs.format) {
    case 'epub': {
      const i = inputs.epubSpineIndex
      return i === null || i === undefined || i < 0 ? null : { kind: 'chapter', from: i, to: i, label: inputs.label, labelKind: 'chapter' }
    }
    case 'md': {
      // Heading `h` opens section `h + 1`; before the first heading is section 0.
      const h = inputs.mdActiveHeading
      const section = h === null || h === undefined ? 0 : h + 1
      return { kind: 'chapter', from: section, to: section, label: inputs.label, labelKind: 'chapter' }
    }
    case 'pdf': {
      const page = inputs.pdfPage
      if (page === null || page === undefined || page < 0) return null
      const starts = [...new Set((inputs.pdfOutlineStarts ?? []).filter((p) => Number.isInteger(p) && p >= 0))].sort((a, b) => a - b)
      const at = starts.filter((p) => p <= page).pop()
      if (at === undefined) return { kind: 'chapter', from: page, to: page, label: inputs.label, labelKind: 'page' }
      const next = starts.find((p) => p > at)
      const last = Math.max(page, (inputs.pdfPageCount ?? page + 1) - 1)
      return { kind: 'chapter', from: at, to: next === undefined ? last : next - 1, label: inputs.label, labelKind: 'chapter' }
    }
    default:
      return null
  }
}
