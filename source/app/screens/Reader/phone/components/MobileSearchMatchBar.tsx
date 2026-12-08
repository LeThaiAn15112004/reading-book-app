import { useFormat, useT } from '../../../../i18n'
import { useBookSearchStore } from '../../logic/search/bookSearchStore'
import { MobileReaderIcon } from './MobileReaderIcons'

/**
 * The search match bar (spec 020-5, T038): while the search has results and its sheet is closed, "n of N" with
 * Previous / Next (the computer's store steps, numbering and jumps), a tap on the count to reopen the sheet with the
 * same results, and ✕ to clear the search (the hits are unpainted). Not a layer: the page keeps turning under it.
 *
 * Top centre, under the active-tool chip when one shows (`belowChip`), so it covers no more of the top tap zone than
 * the chip does.
 */
export function MobileSearchMatchBar({
  barsVisible,
  belowChip,
  onReopen,
  onClear,
}: {
  barsVisible: boolean
  belowChip: boolean
  onReopen: () => void
  onClear: () => void
}) {
  const t = useT()
  const format = useFormat()
  const totalMatches = useBookSearchStore((s) => s.totalMatches)
  const active = useBookSearchStore((s) => s.matches[s.activeIndex])
  const next = useBookSearchStore((s) => s.next)
  const previous = useBookSearchStore((s) => s.previous)

  const top = barsVisible ? 'var(--phone-reader-top-inset)' : 'var(--app-safe-top, env(safe-area-inset-top))'
  const count = active
    ? t('reader.phone.search.matchOf', { index: format.number(active.occurrence), total: format.number(totalMatches) })
    : t('reader.phone.search.results', { count: totalMatches })
  const button = 'focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full active:bg-lib-hint disabled:opacity-40'

  return (
    <div
      role="toolbar"
      aria-label={t('reader.phone.search.title')}
      className="fixed left-1/2 z-[310] flex -translate-x-1/2 items-center rounded-full border border-lib-border bg-lib-surface-strong p-0.5 text-lib-text-strong shadow-xl"
      style={{ top: `calc(${top} + ${belowChip ? 64 : 8}px)` }}
    >
      <button type="button" className={button} aria-label={t('reader.phone.search.previous')} disabled={totalMatches === 0} onClick={previous}>
        <MobileReaderIcon name="previous" size={20} />
      </button>
      <button
        type="button"
        onClick={onReopen}
        aria-label={t('reader.phone.search.reopen')}
        className="focus-ring min-h-[44px] rounded-full px-2 text-[14px] font-semibold tabular-nums active:bg-lib-hint"
      >
        {count}
      </button>
      <button
        type="button"
        className={button}
        aria-label={t('reader.phone.search.next')}
        disabled={totalMatches === 0}
        onClick={() => void next()}
      >
        <MobileReaderIcon name="next" size={20} />
      </button>
      <button type="button" className={button} aria-label={t('reader.phone.search.clear')} onClick={onClear}>
        <MobileReaderIcon name="close" size={20} />
      </button>
    </div>
  )
}
