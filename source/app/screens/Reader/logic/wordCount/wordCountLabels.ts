import { wordCountLanguageRows, type Translator, type WordCountLanguage, type WordCountLanguageRow } from '@core'

/**
 * Spec 020-5: the "By language" rows both hosts' Word count panels show — core `wordCountLanguageRows` (2+ languages,
 * largest first) with each row's label: the language's own name in the UI language, or its script's catalogue name
 * for words whose language is not known (`und-<Script>`).
 */
export function wordCountLanguageLabel(row: WordCountLanguageRow, t: Translator): string {
  if (row.script) return t(`reader.chrome.wordCount.scripts.${row.script}`)
  return row.name ?? row.lang
}

export function labelledWordCountLanguages(
  entries: readonly WordCountLanguage[] | undefined,
  uiLanguage: string,
  t: Translator,
): { lang: string; words: number; label: string }[] {
  return wordCountLanguageRows(entries, uiLanguage).map((row) => ({ lang: row.lang, words: row.words, label: wordCountLanguageLabel(row, t) }))
}
