import { useEffect, useId, useState, type FormEvent } from 'react'
import { normalizeMarkText, type TextMarkKind } from '@core'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'

/** How far the on-screen keyboard covers the bottom of the layout viewport (0 without `visualViewport`). */
function keyboardOverlap(): number {
  const viewport = window.visualViewport
  if (!viewport) return 0
  return Math.max(0, Math.round(window.innerHeight - (viewport.height + viewport.offsetTop)))
}

/** Follows the keyboard: whether the WebView resizes or the keyboard overlays it, the bar sits just above it. */
function useKeyboardOverlap(): number {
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

/**
 * The Replace / Insert input bar (spec 020-2 FR-011b, research R5; chrome layer `markText`): one field at the bottom of
 * the screen, kept above the keyboard, asking for the mark's text BEFORE the mark exists. Done (or Enter) with text
 * makes the mark; Cancel / Back make nothing. Done is disabled while the text is empty after trimming its ends.
 */
export function MobileMarkTextBar({
  kind,
  onDone,
  onCancel,
}: {
  kind: TextMarkKind
  /** Receives the normalized text (ends trimmed, never empty). */
  onDone: (text: string) => void
  onCancel: () => void
}) {
  const t = useT()
  const inputId = useId()
  const [value, setValue] = useState('')
  const overlap = useKeyboardOverlap()
  const text = normalizeMarkText(value)
  useBackClose(true, onCancel)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (text !== null) onDone(text)
  }

  return (
    <form
      onSubmit={submit}
      className="fixed inset-x-0 z-[450] flex flex-col gap-2 border-t border-lib-border bg-lib-surface-strong px-3 pt-2.5 pb-3 shadow-2xl"
      style={{
        bottom: `max(var(--app-safe-bottom, env(safe-area-inset-bottom)), ${overlap}px)`,
        paddingLeft: 'calc(env(safe-area-inset-left) + 12px)',
        paddingRight: 'calc(env(safe-area-inset-right) + 12px)',
      }}
    >
      <label htmlFor={inputId} className="text-[12px] font-bold tracking-wide text-lib-faint uppercase">
        {t(kind === 'replace' ? 'reader.annotations.edit.replaceWith' : 'reader.annotations.edit.textToInsert')}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          // The bar exists only to take this text: the keyboard opens with it.
          autoFocus
          enterKeyHint="done"
          autoComplete="off"
          // 16 px: iOS zooms the page into a smaller field on focus.
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-lib-border bg-lib-input px-3 text-[16px] text-lib-text"
        />
        <button
          type="button"
          onClick={onCancel}
          className="focus-ring min-h-[44px] min-w-[44px] shrink-0 rounded-xl border border-lib-border px-3 text-[14px] font-semibold text-lib-text-strong"
        >
          {t('reader.phone.markText.cancel')}
        </button>
        <button
          type="submit"
          disabled={text === null}
          className="focus-ring min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-lib-accent px-4 text-[14px] font-semibold text-lib-on-accent disabled:opacity-40"
        >
          {t('reader.phone.markText.done')}
        </button>
      </div>
    </form>
  )
}
