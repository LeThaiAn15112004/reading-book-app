import { useEffect } from 'react'
import { useAdsStore } from './adsStore'

/**
 * Spec 023 (`contracts/ad-placement-ui.md`): a layer that is not in `useBackCloseStore` (a menu, a toast, the expanded
 * import card) hides the banner while it is shown. Hide-first: `addBlocker` sends the hide synchronously. On Desktop
 * the store does nothing.
 */
export function useAdBlocker(active: boolean): void {
  useEffect(() => {
    if (!active) return
    useAdsStore.getState().addBlocker()
    return () => useAdsStore.getState().removeBlocker()
  }, [active])
}
