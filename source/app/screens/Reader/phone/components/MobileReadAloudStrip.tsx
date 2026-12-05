import { useLayoutEffect, useState } from 'react'
import { useFormat, useT } from '../../../../i18n'
import type { SurfaceReadAloud } from '../logic/readingSurface'
import { MobileReaderIcon } from './MobileReaderIcons'

/** The strip's height + its gap: the reading area keeps this much clear at the bottom while it shows. */
export const READ_ALOUD_STRIP_INSET_PX = 64

/**
 * Spec 020-6 (T023): the Read Aloud controls while reading aloud — play / pause, speed, stop. A small floating strip at
 * the bottom, above the bottom bar when that shows, so the page and the rest of the chrome stay usable (FR-019e).
 * Every control is ≥ 44 px and named for screen readers.
 */
export function MobileReadAloudStrip({ readAloud, barsVisible }: { readAloud: SurfaceReadAloud; barsVisible: boolean }) {
  const t = useT()
  const format = useFormat()
  const bottomBarHeight = useBottomBarHeight(barsVisible)
  const playing = readAloud.status === 'playing' || readAloud.status === 'starting'
  const rate = `${format.number(readAloud.rate, 2)}×`

  return (
    <div
      role="toolbar"
      aria-label={t('reader.phone.readAloud.strip')}
      data-phone-read-aloud-strip=""
      className="fixed left-1/2 z-[310] flex -translate-x-1/2 items-center gap-1 rounded-full border border-lib-border bg-lib-surface-strong p-1 text-lib-text-strong shadow-xl"
      style={{
        bottom: barsVisible && bottomBarHeight > 0 ? `${bottomBarHeight + 8}px` : 'calc(var(--app-safe-bottom, env(safe-area-inset-bottom)) + 8px)',
      }}
    >
      <button
        type="button"
        aria-label={t(playing ? 'reader.phone.readAloud.pause' : 'reader.phone.readAloud.play')}
        aria-pressed={playing}
        aria-busy={readAloud.status === 'starting' || undefined}
        onClick={readAloud.togglePlayPause}
        className="focus-ring flex size-11 items-center justify-center rounded-full bg-lib-accent text-lib-on-accent"
      >
        <MobileReaderIcon name={playing ? 'pause' : 'play'} size={20} />
      </button>
      <button
        type="button"
        aria-label={t('reader.phone.readAloud.speed', { rate })}
        onClick={readAloud.cycleRate}
        className="focus-ring flex h-11 min-w-[56px] items-center justify-center rounded-full px-3 text-[14px] font-semibold tabular-nums"
      >
        {rate}
      </button>
      <button
        type="button"
        aria-label={t('reader.phone.readAloud.stop')}
        onClick={readAloud.stop}
        className="focus-ring flex size-11 items-center justify-center rounded-full"
      >
        <MobileReaderIcon name="close" size={20} />
      </button>
    </div>
  )
}

/** The bottom bar's height (0 while hidden): the strip sits just above it. */
function useBottomBarHeight(barsVisible: boolean): number {
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLElement>('[data-phone-bottom-bar]')
    if (!bar || !barsVisible) {
      setHeight(0)
      return
    }
    const measure = () => setHeight(bar.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [barsVisible])
  return height
}
