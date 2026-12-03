import { forwardRef, type ReactNode } from 'react'
import { familyHasItalic, nextTypewriterAlign, type TypewriterAlign } from '@core'
import { useT } from '../../../../i18n'
import type { TypewriterFormatValues } from '../../components/rightPanel/TypewriterFormatControls'
import { useKeyboardOverlap } from '../logic/useKeyboardOverlap'
import { MobileReaderIcon } from './MobileReaderIcons'
import { ALIGN_ICON, ALIGN_LABEL, TYPEWRITER_FLAGS, ptOf, type TypewriterFlagKey } from './typewriterStyleMeta'

/**
 * Pressing a format button must neither close the keyboard nor take the selection from the box / field: the press is
 * cancelled, the click still fires.
 */
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()

const button =
  'focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-lib-text-strong active:bg-lib-hint disabled:opacity-35'

/**
 * The Typewriter format row (spec 020-4, FR-007c, clarification 3): ONE row fixed just above the keyboard while a note
 * is being typed — Bold · Italic · Underline · Strikethrough (toggles; "mixed" = not pressed, dashed) · Colour (swatch) ·
 * Size (current pt) · Alignment (cycles left → centre → right → justified; its icon is the current one) · "Aa" (the full
 * panel) · Done. Every control is ≥ 44 × 44, named, and keeps focus in the editor / field (no keyboard close). The
 * text field of the input-mode fallback, when used, sits right above the row (`field`).
 */
export const MobileTypewriterFormatRow = forwardRef<
  HTMLDivElement,
  {
    values: TypewriterFormatValues
    onFlag: (key: TypewriterFlagKey) => void
    onAlign: (align: TypewriterAlign) => void
    onColour: () => void
    onSize: () => void
    onMore: () => void
    onDone: () => void
    /** The text field of the fallback input mode (research R2), shown above the row. */
    field?: ReactNode
  }
>(function MobileTypewriterFormatRow({ values, onFlag, onAlign, onColour, onSize, onMore, onDone, field }, ref) {
  const t = useT()
  const overlap = useKeyboardOverlap()
  const { style, mixed, align } = values
  const italicOk = familyHasItalic(style.family)
  const currentAlign: TypewriterAlign = align === 'mixed' ? 'left' : align
  const alignName = align === 'mixed' ? t('reader.sidebar.typewriter.mixed') : t(ALIGN_LABEL[align])

  return (
    <div
      ref={ref}
      data-tw-format-row=""
      className="fixed inset-x-0 z-[450] flex flex-col gap-2 border-t border-lib-border bg-lib-surface-strong pt-2 pb-2 shadow-2xl"
      style={{
        bottom: `max(var(--app-safe-bottom, env(safe-area-inset-bottom)), ${overlap}px)`,
        paddingLeft: 'calc(env(safe-area-inset-left) + 8px)',
        paddingRight: 'calc(env(safe-area-inset-right) + 8px)',
      }}
    >
      {field ? <div className="px-1">{field}</div> : null}
      <div role="toolbar" aria-label={t('reader.phone.typewriter.formatRow')} className="flex items-center gap-0.5 overflow-x-auto overscroll-contain">
        {TYPEWRITER_FLAGS.map((flag) => {
          const disabled = flag.key === 'italic' && !italicOk
          const isMixed = mixed.has(flag.key)
          const on = style[flag.key] && !isMixed
          return (
            <button
              key={flag.key}
              type="button"
              aria-label={t(flag.label)}
              aria-pressed={isMixed ? 'mixed' : on}
              disabled={disabled}
              title={disabled ? t('reader.sidebar.typewriter.noItalic') : undefined}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => onFlag(flag.key)}
              className={`${button} ${on ? 'bg-lib-hint text-lib-accent' : ''} ${isMixed ? 'outline outline-1 outline-dashed outline-lib-border' : ''}`}
            >
              <MobileReaderIcon name={flag.icon} size={20} />
            </button>
          )
        })}
        <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-lib-border" />
        <button
          type="button"
          aria-label={t('reader.phone.typewriter.colour')}
          aria-haspopup="dialog"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={onColour}
          className={button}
        >
          <span
            aria-hidden
            className="block h-6 w-6 rounded-full"
            style={{
              background: mixed.has('color') ? 'conic-gradient(#e53935, #fdd835, #43a047, #1e88e5, #8e24aa, #e53935)' : style.color,
              boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.2)',
            }}
          />
        </button>
        <button
          type="button"
          aria-label={`${t('reader.phone.typewriter.size')}: ${mixed.has('size') ? t('reader.sidebar.typewriter.mixed') : t('reader.phone.typewriter.sizePt', { size: ptOf(style.size) })}`}
          aria-haspopup="dialog"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={onSize}
          className={`${button} px-1.5 text-[14px] font-semibold tabular-nums`}
        >
          {mixed.has('size') ? '–' : ptOf(style.size)}
        </button>
        <button
          type="button"
          aria-label={t('reader.phone.typewriter.alignNext', { align: alignName })}
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={() => onAlign(nextTypewriterAlign(currentAlign))}
          className={button}
        >
          <MobileReaderIcon name={ALIGN_ICON[currentAlign]} size={20} />
        </button>
        <button
          type="button"
          aria-label={t('reader.phone.typewriter.more')}
          aria-haspopup="dialog"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={onMore}
          className={button}
        >
          <MobileReaderIcon name="formatMore" size={22} />
        </button>
        <span className="min-w-1 flex-1" />
        <button
          type="button"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={onDone}
          className="focus-ring min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-lib-accent px-4 text-[14px] font-semibold text-lib-on-accent"
        >
          {t('reader.phone.typewriter.done')}
        </button>
      </div>
    </div>
  )
})
