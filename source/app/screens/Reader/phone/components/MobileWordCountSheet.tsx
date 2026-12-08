import { useState } from 'react'
import { useFormat, useT, useUiLanguage, uiText } from '../../../../i18n'
import { useWordCount } from '../../logic/hooks/useWordCount'
import { labelledWordCountLanguages } from '../../logic/wordCount/wordCountLabels'
import type { SurfaceWordCountRange } from '../logic/readingSurface'
import { MobileSheet } from './MobileSheet'

/**
 * Word count on the phone (spec 020-5, T049): the computer's `wordCountStore` (same figures, same word rule) in a
 * bottom sheet (layer `wordCount`; Back closes it). The book total and "this chapter" in large type, the "By language"
 * disclosure (only with 2 or more languages), "Still counting… n / m" while the index is written (live, from the
 * `bookIndex:status` broadcast) and the parts not counted.
 */
export function MobileWordCountSheet({
  bookId,
  range,
  onClose,
}: {
  bookId: string | undefined
  range: SurfaceWordCountRange | null
  onClose: () => void
}) {
  const t = useT()
  const format = useFormat()
  const uiLanguage = useUiLanguage()
  const { status, stats, details, indexProgress, errorMessage } = useWordCount({
    bookId,
    open: true,
    range: range ? { kind: 'chapter', from: range.from, to: range.to, label: range.label } : null,
  })
  const [languagesOpen, setLanguagesOpen] = useState(false)
  const bookLanguages = labelledWordCountLanguages(details.byLanguage, uiLanguage, t)
  const chapterLanguages = labelledWordCountLanguages(details.chapter?.byLanguage, uiLanguage, t)

  let body
  if (status === 'idle' || status === 'loading') {
    body = <p className="m-0 px-4 py-4 text-[14px] text-lib-muted">{t('reader.phone.wordCount.loading')}</p>
  } else if (status === 'indexing') {
    body = (
      <p role="status" aria-live="polite" className="m-0 px-4 py-4 text-[14px] text-lib-muted">
        {indexProgress?.partsTotal
          ? t('reader.phone.wordCount.counting', { done: format.number(indexProgress.partsDone), total: format.number(indexProgress.partsTotal) })
          : t('reader.phone.wordCount.countingUnknown', { done: format.number(indexProgress?.partsDone ?? 0) })}
      </p>
    )
  } else if (status === 'noText') {
    body = <p className="m-0 px-4 py-4 text-[14px] text-lib-muted">{t('reader.phone.wordCount.noText')}</p>
  } else if (status === 'unsupported') {
    body = <p className="m-0 px-4 py-4 text-[14px] text-lib-muted">{t('reader.phone.wordCount.unsupported')}</p>
  } else if (status === 'error') {
    body = (
      <p className="m-0 px-4 py-4 text-[14px] text-lib-muted">
        {errorMessage ? uiText(t, errorMessage) : t('reader.phone.wordCount.failed')}
      </p>
    )
  } else {
    const chapterTitle = range?.labelKind === 'page' ? t('reader.phone.wordCount.page') : t('reader.phone.wordCount.chapter')
    body = (
      <div className="flex flex-col gap-3 px-4 py-3">
        <Figure label={t('reader.phone.wordCount.book')} value={t('reader.phone.wordCount.words', { count: stats.words })} />
        {details.chapter ? (
          <Figure
            label={details.chapter.label ? `${chapterTitle} — ${details.chapter.label}` : chapterTitle}
            value={t('reader.phone.wordCount.words', { count: details.chapter.words })}
          />
        ) : null}
        {bookLanguages.length > 0 ? (
          <div>
            <button
              type="button"
              aria-expanded={languagesOpen}
              onClick={() => setLanguagesOpen((open) => !open)}
              className="focus-ring flex min-h-[44px] w-full items-center justify-between rounded-lg text-left text-[14px] font-semibold text-lib-text-strong"
            >
              {t('reader.phone.wordCount.byLanguage')}
              <span aria-hidden className={`transition-transform ${languagesOpen ? 'rotate-90' : ''}`}>
                ›
              </span>
            </button>
            {languagesOpen ? (
              <div className="flex flex-col gap-2">
                <LanguageList title={t('reader.phone.wordCount.book')} rows={bookLanguages} />
                {chapterLanguages.length > 0 ? <LanguageList title={chapterTitle} rows={chapterLanguages} /> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {details.notCounted ? (
          <p className="m-0 text-[13px] text-lib-muted">
            {details.notCounted.unit === 'page'
              ? t('reader.phone.wordCount.notCountedPages', { count: details.notCounted.count })
              : t('reader.phone.wordCount.notCountedSections', { count: details.notCounted.count })}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <MobileSheet title={t('reader.phone.wordCount.title')} onClose={onClose}>
      {body}
    </MobileSheet>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="truncate text-[13px] text-lib-muted">{label}</span>
      <span className="text-[24px] font-semibold tabular-nums text-lib-text-strong">{value}</span>
    </div>
  )
}

function LanguageList({ title, rows }: { title: string; rows: { lang: string; words: number; label: string }[] }) {
  const format = useFormat()
  return (
    <div>
      <div className="pb-1 text-[12px] font-semibold text-lib-muted">{title}</div>
      <ul className="m-0 list-none p-0">
        {rows.map((row) => (
          <li key={row.lang} className="flex min-h-[36px] items-center justify-between border-b border-lib-border text-[14px] last:border-b-0">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="tabular-nums font-semibold text-lib-text-strong">{format.number(row.words)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
