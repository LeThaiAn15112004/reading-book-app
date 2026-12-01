import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'
import type { SurfaceSelection } from '../logic/readingSurface'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { hex6 } from './markColor'
import { MobileReaderIcon } from './MobileReaderIcons'

/** Keeps the native selection alive: a tap on a button must not collapse it before the action reads it. */
const keepSelection = (event: ReactPointerEvent) => event.preventDefault()

const iconButton =
  'focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-lib-text-strong active:bg-lib-hint'

/**
 * The selection bar, ONE step (spec 019, FR-015, SC-006): shown as soon as a selection is finished, as a vertical
 * column on the left edge of the screen — colour, highlight, underline, strike, note, copy, close. The colour is ONE
 * button (a swatch of the current colour) that opens a hex picker beside the column; highlight / underline / strike /
 * note use that colour, so a mark is still one tap. The colour is the format's ONE current mark colour (spec 020-1
 * FR-003d), shared with the Mark text tools' options. Back closes the picker first, then clears the selection (FR-001).
 */
export function MobileSelectionBar({
  selection,
  lastColorHex,
  onColorChange,
  onCopy,
}: {
  selection: SurfaceSelection
  lastColorHex: string
  onColorChange: (hex: string) => void
  onCopy: (text: string) => void
}) {
  const t = useT()
  const color = hex6(lastColorHex)
  const [pickerOpen, setPickerOpen] = useState(false)
  useBackClose(true, selection.close)
  useBackClose(pickerOpen, () => setPickerOpen(false))

  return (
    <div
      className="fixed top-1/2 left-0 z-[350] flex -translate-y-1/2 items-center gap-2"
      style={{ paddingLeft: 'calc(env(safe-area-inset-left) + 8px)' }}
    >
      <div
        role="toolbar"
        aria-orientation="vertical"
        aria-label={t('reader.phone.selection.aria')}
        className="flex max-h-[calc(100dvh-96px)] flex-col items-center gap-0.5 overflow-y-auto rounded-2xl border border-lib-border bg-lib-surface-strong p-1 shadow-2xl"
      >
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => setPickerOpen((open) => !open)}
          aria-label={t('reader.phone.selection.pickColor', { color })}
          aria-expanded={pickerOpen}
          aria-haspopup="dialog"
        >
          <span
            aria-hidden
            className="block h-7 w-7 rounded-full border-2 border-lib-surface-strong"
            style={{ background: color, boxShadow: '0 0 0 1.5px var(--color-lib-border)' }}
          />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => selection.mark('highlight', color)}
          aria-label={t('reader.phone.selection.highlight')}
        >
          <span aria-hidden className="relative flex flex-col items-center">
            <MobileReaderIcon name="edit" />
            <span className="mt-0.5 block h-1 w-5 rounded-full" style={{ background: color }} />
          </span>
        </button>
        <span aria-hidden className="my-0.5 h-px w-6 shrink-0 bg-lib-border" />
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => selection.mark('underline', color)}
          aria-label={t('reader.phone.selection.underline')}
        >
          <MobileReaderIcon name="underline" />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => selection.mark('strikethrough', color)}
          aria-label={t('reader.phone.selection.strike')}
        >
          <MobileReaderIcon name="strike" />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => selection.note(color)}
          aria-label={t('reader.phone.selection.note')}
        >
          <MobileReaderIcon name="note" />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => {
            onCopy(selection.text)
            selection.close()
          }}
          aria-label={t('reader.phone.selection.copy')}
        >
          <MobileReaderIcon name="copy" />
        </button>
        <span aria-hidden className="my-0.5 h-px w-6 shrink-0 bg-lib-border" />
        <button type="button" className={`${iconButton} text-lib-muted`} onClick={selection.close} aria-label={t('reader.phone.selection.close')}>
          <MobileReaderIcon name="close" />
        </button>
      </div>

      {pickerOpen ? (
        <div
          role="dialog"
          aria-label={t('reader.phone.selection.colorPicker')}
          className="w-[212px] rounded-2xl border border-lib-border bg-lib-surface-strong p-3 shadow-2xl"
        >
          <MobileHexColorPicker value={color} onChange={onColorChange} />
        </div>
      ) : null}
    </div>
  )
}
