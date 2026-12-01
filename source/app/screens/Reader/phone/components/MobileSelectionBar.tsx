import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import { HexColorInput, HexColorPicker } from 'react-colorful'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'
import type { SurfaceSelection } from '../logic/readingSurface'
import { MobileReaderIcon } from './MobileReaderIcons'

/** Keeps the native selection alive: a tap on a button must not collapse it before the action reads it. */
const keepSelection = (event: ReactPointerEvent) => event.preventDefault()

/**
 * The same for the colour picker, but only for a finger: a mouse needs its `mousedown` (react-colorful listens to
 * `mousedown` / `touchstart`, and cancelling a mouse `pointerdown` would swallow the `mousedown`).
 */
const keepSelectionOnTouch = (event: ReactPointerEvent) => {
  if (event.pointerType !== 'mouse') event.preventDefault()
}

const iconButton =
  'focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-lib-text-strong active:bg-lib-hint'

/** `#RRGGBB` of a stored colour (a custom mark may carry an alpha byte: `#RRGGBBAA`). */
const hex6 = (hex: string) => (/^#[0-9a-f]{6}/i.test(hex) ? hex.slice(0, 7) : '#FFEB3B')

/**
 * The selection bar, ONE step (spec 019, FR-015, SC-006): shown as soon as a selection is finished, as a vertical
 * column on the left edge of the screen — colour, highlight, underline, strike, note, copy, close. The colour is ONE
 * button (a swatch of the current colour) that opens a hex picker beside the column; highlight / underline / strike /
 * note use that colour, so a mark is still one tap. It starts from the last colour used. Back closes the picker first,
 * then clears the selection (FR-001).
 */
export function MobileSelectionBar({
  selection,
  lastColorHex,
  onCopy,
}: {
  selection: SurfaceSelection
  lastColorHex: string
  onCopy: (text: string) => void
}) {
  const t = useT()
  const [color, setColor] = useState(() => hex6(lastColorHex))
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
          className="flex w-[212px] flex-col gap-3 rounded-2xl border border-lib-border bg-lib-surface-strong p-3 shadow-2xl"
          onPointerDown={keepSelectionOnTouch}
        >
          <HexColorPicker color={color} onChange={setColor} style={{ width: '100%', height: 168 }} />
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
              onChange={setColor}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              // 16 px: iOS zooms the page into a smaller field on focus.
              className="h-11 min-w-0 flex-1 rounded-lg border border-lib-border bg-lib-input px-2 font-mono text-[16px] text-lib-text uppercase"
            />
          </label>
        </div>
      ) : null}
    </div>
  )
}
