import { useEffect, useRef, useState } from 'react'
import type { BookSearchMatch } from '../../../../bridge'
import { useFormat, useT, uiText } from '../../../../i18n'
import { useBookSearchStore } from '../../logic/search/bookSearchStore'
import type { SurfaceSearch } from '../logic/readingSurface'
import { useKeyboardOverlap } from '../logic/useKeyboardOverlap'
import { MobileReaderIcon } from './MobileReaderIcons'
import { MobileSheet } from './MobileSheet'

/**
 * Search in the book on the phone (spec 020-5, T037; contracts §5): the computer's `bookSearchStore` — the same
 * matcher, totals and numbering — in a bottom sheet (layer `search`; Back closes it, `MobileSheet` registers it).
 *
 * The query field sits at the top and Enter (`enterKeyHint="search"`) or the Search button submits; the sheet grows
 * above the keyboard. A tap on a result moves the book there, closes the sheet and leaves the match bar
 * (`MobileSearchMatchBar`) to step through the others.
 */
export function MobileSearchSheet({ search, onClose }: { search: SurfaceSearch; onClose: () => void }) {
  const t = useT()
  const format = useFormat()
  const keyboard = useKeyboardOverlap()
  const storedQuery = useBookSearchStore((s) => s.query)
  const status = useBookSearchStore((s) => s.status)
  const busy = useBookSearchStore((s) => s.busy)
  const options = useBookSearchStore((s) => s.options)
  const setOptions = useBookSearchStore((s) => s.setOptions)
  const matches = useBookSearchStore((s) => s.matches)
  const totalMatches = useBookSearchStore((s) => s.totalMatches)
  const hasMore = useBookSearchStore((s) => s.hasMore)
  const loadingMore = useBookSearchStore((s) => s.loadingMore)
  const loadMore = useBookSearchStore((s) => s.loadMore)
  const activeIndex = useBookSearchStore((s) => s.activeIndex)
  const goTo = useBookSearchStore((s) => s.goTo)
  const chapterLabels = useBookSearchStore((s) => s.chapterLabels)
  const indexProgress = useBookSearchStore((s) => s.indexProgress)
  const indexPaused = useBookSearchStore((s) => s.indexPaused)
  const notSearched = useBookSearchStore((s) => s.notSearched)
  const searching = useBookSearchStore((s) => s.searching)
  const stop = useBookSearchStore((s) => s.stop)
  const errorMessage = useBookSearchStore((s) => s.errorMessage)

  const [query, setQuery] = useState(storedQuery)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // A new search opens with the keyboard; reopening with results shows the results first.
    if (!storedQuery) inputRef.current?.focus()
  }, [storedQuery])

  const submit = () => {
    if (!query.trim()) return
    inputRef.current?.blur()
    search.submit(query)
  }
  const open = (index: number) => {
    goTo(index)
    onClose()
  }

  const showResults = status === 'ready' || status === 'stopped'
  const statusLines: string[] = []
  if (indexProgress) {
    const left = indexProgress.partsTotal !== null ? Math.max(0, indexProgress.partsTotal - indexProgress.partsDone) : null
    if (indexPaused) {
      statusLines.push(
        left !== null && left > 0 ? t('reader.phone.search.pausedLowMemory', { count: left }) : t('reader.phone.search.pausedLowMemoryUnknown'),
      )
    } else {
      statusLines.push(
        indexProgress.partsTotal !== null
          ? t('reader.phone.search.indexing', { done: format.number(indexProgress.partsDone), total: format.number(indexProgress.partsTotal) })
          : t('reader.phone.search.indexingUnknown', { done: format.number(indexProgress.partsDone) }),
      )
    }
  }
  if (showResults && notSearched) {
    statusLines.push(
      notSearched.unit === 'page'
        ? t('reader.phone.search.notSearchedPages', { count: notSearched.count })
        : t('reader.phone.search.notSearchedSections', { count: notSearched.count }),
    )
  }

  let headline: string | null = null
  if (status === 'searching' || status === 'indexing') headline = busy || status === 'indexing' ? t('reader.phone.search.searching') : null
  else if (status === 'noText') headline = t('reader.phone.search.noText')
  else if (status === 'unsupported') headline = t('reader.phone.search.unsupported')
  else if (status === 'error') headline = errorMessage ? uiText(t, errorMessage) : t('reader.phone.search.failed')
  else if (showResults && totalMatches === 0 && !searching) headline = t('reader.phone.search.noResults', { query: storedQuery })
  else if (showResults) {
    headline = t('reader.phone.search.results', { count: totalMatches })
    if (status === 'stopped') headline = `${headline} · ${t('reader.phone.search.stopped')}`
  }

  const toggles = [
    { key: 'matchCase', label: t('reader.phone.search.matchCase') },
    { key: 'matchDiacritics', label: t('reader.phone.search.matchDiacritics') },
    { key: 'wholeWords', label: t('reader.phone.search.wholeWords') },
  ] as const

  return (
    <MobileSheet title={t('reader.phone.search.title')} onClose={onClose} maxHeight={`calc(85% - ${keyboard}px)`}>
      <div className="flex flex-col" style={{ paddingBottom: keyboard }}>
        <form
          className="flex items-center gap-2 px-4 pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('reader.phone.search.placeholder')}
            aria-label={t('reader.phone.search.placeholder')}
            className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-lib-border bg-lib-surface px-3 text-[15px] text-lib-text-strong outline-none focus:border-lib-accent"
          />
          <button
            type="submit"
            aria-label={t('reader.phone.search.submit')}
            className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-lib-accent px-3 text-[14px] font-semibold text-white disabled:opacity-50"
            disabled={!query.trim()}
          >
            <MobileReaderIcon name="search" />
          </button>
        </form>

        <div className="flex flex-wrap gap-2 px-4 pt-2" role="group">
          {toggles.map((toggle) => (
            <button
              key={toggle.key}
              type="button"
              aria-pressed={options[toggle.key]}
              onClick={() => setOptions({ [toggle.key]: !options[toggle.key] })}
              className={`focus-ring min-h-[44px] rounded-full border px-3 text-[13px] ${
                options[toggle.key]
                  ? 'border-lib-accent bg-lib-accent-soft font-semibold text-lib-text-strong'
                  : 'border-lib-border text-lib-text'
              }`}
            >
              {toggle.label}
            </button>
          ))}
        </div>

        {headline || statusLines.length > 0 || searching ? (
          <div role="status" aria-live="polite" className="flex items-start gap-2 px-4 pt-3 text-[13px] text-lib-text">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {headline ? <span className="font-semibold text-lib-text-strong">{headline}</span> : null}
              {statusLines.map((line) => (
                <span key={line} className="text-lib-muted">
                  {line}
                </span>
              ))}
            </div>
            {searching ? (
              <button
                type="button"
                onClick={stop}
                className="focus-ring min-h-[44px] shrink-0 rounded-lg border border-lib-border px-3 text-[13px] font-semibold text-lib-text-strong"
              >
                {t('reader.phone.search.stop')}
              </button>
            ) : null}
          </div>
        ) : null}

        {showResults && matches.length > 0 ? (
          <ul className="m-0 mt-2 list-none p-0" aria-label={t('reader.phone.search.title')}>
            {matches.map((match, index) => (
              <ResultRow
                key={`${match.chunkIndex}-${match.occurrence}-${index}`}
                match={match}
                label={chapterLabels[match.chapterIndex]}
                active={index === activeIndex}
                onOpen={() => open(index)}
              />
            ))}
          </ul>
        ) : null}
        {showResults && hasMore ? (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="focus-ring mx-4 my-3 min-h-[44px] rounded-lg border border-lib-border text-[14px] font-semibold text-lib-text-strong disabled:opacity-50"
          >
            {t('reader.phone.search.loadMore')}
          </button>
        ) : null}
        <div className="h-3" />
      </div>
    </MobileSheet>
  )
}

function ResultRow({
  match,
  label,
  active,
  onOpen,
}: {
  match: BookSearchMatch
  label: string | undefined
  active: boolean
  onOpen: () => void
}) {
  return (
    // `content-visibility` keeps a long list cheap: rows off screen are not laid out or painted.
    <li style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 64px' }}>
      <button
        type="button"
        aria-current={active || undefined}
        onClick={onOpen}
        className={`block min-h-[44px] w-full px-4 py-2 text-left ${active ? 'bg-lib-accent-soft' : 'active:bg-lib-hint'}`}
      >
        <span className="flex items-baseline justify-between gap-2 text-[12px] text-lib-muted">
          <span className="min-w-0 truncate">{label ?? ''}</span>
          <span className="shrink-0 tabular-nums">#{match.occurrence}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 text-[14px] leading-snug text-lib-text">
          {match.snippet.before}
          <strong className="font-bold text-lib-text-strong">{match.snippet.match}</strong>
          {match.snippet.after}
        </span>
      </button>
    </li>
  )
}
