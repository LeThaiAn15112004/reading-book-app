import { useEffect, useState } from 'react'

/** How far the on-screen keyboard covers the bottom of the layout viewport (0 without `visualViewport`). */
export function keyboardOverlap(): number {
  const viewport = window.visualViewport
  if (!viewport) return 0
  return Math.max(0, Math.round(window.innerHeight - (viewport.height + viewport.offsetTop)))
}

/**
 * Follows the keyboard (spec 020-2 input bar, spec 020-4 Typewriter format row): whether the WebView resizes or the
 * keyboard overlays it, a bar placed `overlap` px above the bottom sits just above it.
 */
export function useKeyboardOverlap(): number {
  const [overlap, setOverlap] = useState(keyboardOverlap)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => setOverlap(keyboardOverlap())
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    update()
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])
  return overlap
}
