import type { PointerEvent as ReactPointerEvent } from 'react'
import { HexColorInput, HexColorPicker } from 'react-colorful'
import { useT } from '../../../../i18n'
import { hex6 } from './markColor'

/**
 * Keeps a native text selection alive while the picker is dragged, but only for a finger: a mouse needs its `mousedown`
 * (react-colorful listens to `mousedown` / `touchstart`, and cancelling a mouse `pointerdown` would swallow it).
 */
const keepSelectionOnTouch = (event: ReactPointerEvent) => {
  if (event.pointerType !== 'mouse') event.preventDefault()
}

/**
 * The phone's ONE colour picker (spec 020-1 FR-003d): a saturation / hue area and a hex field. Used by the selection
 * bar's colour button and by the Mark text tools' options sheet, both bound to the format's current mark colour.
 */
export function MobileHexColorPicker({
  value,
  onChange,
  className = '',
}: {
  value: string
  onChange: (hex: string) => void
  className?: string
}) {
  const t = useT()
  const color = hex6(value)
  return (
    <div className={`flex flex-col gap-3 ${className}`} onPointerDown={keepSelectionOnTouch}>
      <HexColorPicker color={color} onChange={onChange} style={{ width: '100%', height: 168 }} />
      <label className="flex items-center gap-2">
        <span
          aria-hidden
          className="block h-9 w-9 shrink-0 rounded-lg"
          style={{ background: color, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.12)' }}
        />
        <span className="sr-only">{t('reader.phone.selection.hex')}</span>
        <span aria-hidden className="text-[16px] text-lib-muted">
          #
        </span>
        <HexColorInput
          color={color}
          onChange={onChange}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          // 16 px: iOS zooms the page into a smaller field on focus.
          className="h-11 min-w-0 flex-1 rounded-lg border border-lib-border bg-lib-input px-2 font-mono text-[16px] text-lib-text uppercase"
        />
      </label>
    </div>
  )
}
