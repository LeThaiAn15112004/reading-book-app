import { useEffect, useLayoutEffect, useRef } from 'react'
import { useAdsStore } from '../../hooks/app/adsStore'

/** The screens that have a banner slot (spec 023 FR-006). */
export type PhoneAdSlotScreen = 'libraryHub' | 'collectionsList' | 'collectionPage'

/**
 * The reserved 320 × 50 banner slot above the phone tab bar (spec 023, `contracts/ad-placement-ui.md` "Slot"; replaces
 * spec 013's `AdSlot`). It never shows an ad itself: when the slot is reserved it is an empty, aria-hidden surface whose
 * rectangle is told to the host, which draws the native banner over it. It sits outside the scroll container, so it
 * never scrolls (spec 013 FR-024).
 *
 * Not reserved: nothing in a user build (height 0); in development the dashed layout placeholder. Its text is a
 * developer aid behind `import.meta.env.DEV` (removed by Vite), so it is NOT in the i18n catalogue: the release bundle
 * must not contain it (quickstart: `grep -c "Banner 320" web-dist/assets/*.js` = 0).
 */
export function PhoneAdSlot({ screen }: { screen: PhoneAdSlotScreen }) {
  const reserved = useAdsStore((s) => s.slotReserved)
  const ref = useRef<HTMLDivElement | null>(null)

  // Mounting sets the screen kind; unmounting sets `other`, which hides first.
  useLayoutEffect(() => {
    const store = useAdsStore.getState()
    store.setScreen(screen)
    store.requestBannerUpdate()
    return () => {
      useAdsStore.getState().setScreen('other')
    }
  }, [screen])

  useEffect(() => {
    const el = ref.current
    if (!reserved || !el) {
      useAdsStore.getState().setSlotRect(null)
      return
    }
    const measure = () => {
      const r = el.getBoundingClientRect()
      useAdsStore.getState().setSlotRect(
        r.width > 0 && r.height > 0
          ? { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }
          : null,
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    if (el.parentElement) observer?.observe(el.parentElement)
    window.addEventListener('resize', measure)
    window.addEventListener('orientationchange', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('orientationchange', measure)
      useAdsStore.getState().setSlotRect(null)
    }
  }, [reserved])

  if (reserved) return <div ref={ref} aria-hidden className="phone-ad-slot" data-ad-slot={screen} />
  if (!import.meta.env.DEV) return null
  return (
    <div className="flex shrink-0 justify-center py-1" aria-hidden>
      <div className="flex h-[50px] w-[320px] max-w-full items-center justify-center rounded-md border border-dashed border-lib-border text-[11px] text-lib-faint">
        {/* i18n-ignore: development-only layout placeholder, never shown to users */}
        Ad · Banner 320 × 50
      </div>
    </div>
  )
}
