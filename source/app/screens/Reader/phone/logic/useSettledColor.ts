import { useEffect, useState } from 'react'

/**
 * A colour that is saved once it stops changing (the picker reports every drag step): the screen shows it at once,
 * the store gets ONE change — one save and one undo step for a selected stroke or shape (spec 020-3).
 */
export function useSettledColor(value: string, commit: (hex: string) => void, delayMs = 400): [string, (hex: string) => void] {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => {
    if (draft === null) return
    const id = window.setTimeout(() => {
      commit(draft)
      setDraft(null)
    }, delayMs)
    return () => window.clearTimeout(id)
    // `commit` is re-created by the caller every render; the draft alone decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, delayMs])
  return [draft ?? value, setDraft]
}
