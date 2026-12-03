import { useEffect, useLayoutEffect, useRef } from 'react'
import { normalizeTypewriterText } from '@core'
import { useT } from '../../../../i18n'
import { useTypewriterEditorStore } from '../../logic/pdfTypewriter/typewriterEditorStore'
import { fieldInputEdit } from '../logic/typewriterFieldEdit'

/**
 * The Typewriter text field (spec 020-4, the IME-proof fallback of research R2): a real `<textarea>` whose value is the
 * open session's text. The browser does ALL the keyboard work — composition (Vietnamese Telex / VNI), predictions,
 * autocorrect, paste — and each `input` becomes one model edit (`fieldInputEdit`); its selection drives the session's
 * selection, so the format row acts on the text selected here exactly as it would on the page. The box on the page
 * paints the session live. Undo / redo / formatting change the store; the field follows (its value and selection are
 * rewritten from the store, never while the keyboard is composing).
 */
export function MobileTypewriterTextField({ autoFocus = true, className = '' }: { autoFocus?: boolean; className?: string }) {
  const t = useT()
  const ref = useRef<HTMLTextAreaElement>(null)
  const composingRef = useRef(false)
  const session = useTypewriterEditorStore((s) => s.session)
  const text = session?.text ?? ''
  const selection = session?.selection
  const epoch = session?.epoch ?? 0

  // Store → field: a change made elsewhere (undo / redo, truncation) rewrites the value; a selection set elsewhere is
  // restored. Skipped while the keyboard composes (the browser owns the field then) and when they already agree.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || composingRef.current) return
    if (normalizeTypewriterText(el.value) !== text) el.value = text
    if (selection && document.activeElement === el && (el.selectionStart !== selection.start || el.selectionEnd !== selection.end)) {
      el.setSelectionRange(selection.start, selection.end)
    }
  }, [text, selection])

  // A rebuild (a sheet closed, undo) brings the keyboard back to the field.
  useEffect(() => {
    const el = ref.current
    if (!el || !autoFocus) return
    el.focus({ preventScroll: true })
    const s = useTypewriterEditorStore.getState().session?.selection
    if (s) el.setSelectionRange(s.start, s.end)
  }, [epoch, autoFocus])

  const pushSelection = () => {
    const el = ref.current
    if (!el || composingRef.current) return
    useTypewriterEditorStore.getState().select({ start: el.selectionStart, end: el.selectionEnd })
  }
  useEffect(() => {
    const onChange = () => {
      if (document.activeElement === ref.current) pushSelection()
    }
    document.addEventListener('selectionchange', onChange)
    return () => document.removeEventListener('selectionchange', onChange)
  }, [])

  return (
    <textarea
      ref={ref}
      aria-label={t('reader.phone.typewriter.fieldLabel')}
      defaultValue={text}
      rows={2}
      autoCapitalize="sentences"
      className={`block max-h-[30vh] min-h-[44px] w-full resize-none rounded-xl border border-lib-border bg-lib-input px-3 py-2 text-[16px] text-lib-text ${className}`}
      onInput={(event) => {
        const el = event.currentTarget
        const store = useTypewriterEditorStore.getState()
        const current = store.session
        if (!current) return
        const next = fieldInputEdit(current, el.value, { start: el.selectionStart, end: el.selectionEnd })
        if (next) store.change(next)
      }}
      // Only to know when NOT to rewrite the field (the browser composes); the edit itself always comes from `input`.
      onCompositionStart={() => {
        composingRef.current = true
      }}
      onCompositionEnd={() => {
        composingRef.current = false
        pushSelection()
      }}
      onSelect={pushSelection}
    />
  )
}
