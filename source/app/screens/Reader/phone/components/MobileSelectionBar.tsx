import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { MessageKey, TextMarkKind } from '@core'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'
import type { MarkKind, SurfaceSelection } from '../logic/readingSurface'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { hex6 } from './markColor'
import { MobileReaderIcon, type MobileReaderIconName } from './MobileReaderIcons'

/** Keeps the native selection alive: a tap on a button must not collapse it before the action reads it. */
const keepSelection = (event: ReactPointerEvent) => event.preventDefault()

const iconButton =
  'focus-ring flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-lib-text-strong active:bg-lib-hint'

/** Spec 020-2 FR-011: the line kinds behind the ONE line-style button, in the computer's toolbar order. */
const LINE_STYLES: readonly { kind: Exclude<MarkKind, 'highlight'>; label: MessageKey; icon: MobileReaderIconName }[] = [
  { kind: 'underline', label: 'reader.phone.selection.underline', icon: 'underline' },
  { kind: 'squiggly', label: 'reader.phone.selection.squiggly', icon: 'squiggly' },
  { kind: 'strikethrough', label: 'reader.phone.selection.strike', icon: 'strike' },
]

/** At most one popover beside the column. */
type Popover = 'color' | 'line' | null

/**
 * The selection bar, ONE step (spec 019, FR-015, SC-006): shown as soon as a selection is finished, as a vertical
 * column on the left edge of the screen — colour, highlight, line style, replace, insert, note, copy, close (spec 020-2
 * FR-011). The colour is ONE button (a swatch of the current colour) that opens a hex picker beside the column; the
 * line-style button opens Underline / Squiggly / Strikethrough beside it (one tap marks and closes). Highlight, the
 * line kinds, Replace and note use the current colour, so a mark is still one or two taps. Replace / Insert ask for
 * their text first (`onTextMark` → the input bar). The colour is the format's ONE current mark colour (spec 020-1
 * FR-003d), shared with the Mark text tools' options. Back closes an open popover first, then clears the selection
 * (FR-001).
 */
export function MobileSelectionBar({
  selection,
  lastColorHex,
  onColorChange,
  onCopy,
  onTextMark,
  onTranslate,
}: {
  selection: SurfaceSelection
  lastColorHex: string
  onColorChange: (hex: string) => void
  onCopy: (text: string) => void
  /** Spec 020-2: Replace / Insert — the screen snapshots the selection and opens the input bar. */
  onTextMark: (kind: TextMarkKind) => void
  /** Spec 020-7 FR-018d: Translate the selection (the sheet opens; the selection is cleared). */
  onTranslate: (text: string, lang: string) => void
}) {
  const t = useT()
  const color = hex6(lastColorHex)
  const [popover, setPopover] = useState<Popover>(null)
  const toggle = (which: Exclude<Popover, null>) => setPopover((open) => (open === which ? null : which))
  useBackClose(true, selection.close)
  useBackClose(popover !== null, () => setPopover(null))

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
          onClick={() => toggle('color')}
          aria-label={t('reader.phone.selection.pickColor', { color })}
          aria-expanded={popover === 'color'}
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
          className={`${iconButton} ${popover === 'line' ? 'bg-lib-hint' : ''}`}
          onPointerDown={keepSelection}
          onClick={() => toggle('line')}
          aria-label={t('reader.phone.selection.lineStyle')}
          aria-expanded={popover === 'line'}
          aria-haspopup="menu"
        >
          <MobileReaderIcon name="underline" />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => onTextMark('replace')}
          aria-label={t('reader.phone.selection.replace')}
        >
          <MobileReaderIcon name="replace" />
        </button>
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => onTextMark('insert')}
          aria-label={t('reader.phone.selection.insert')}
        >
          <MobileReaderIcon name="insert" />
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
        <button
          type="button"
          className={iconButton}
          onPointerDown={keepSelection}
          onClick={() => {
            onTranslate(selection.text, selection.lang)
            selection.close()
          }}
          aria-label={t('reader.phone.translate.action')}
        >
          <MobileReaderIcon name="translate" />
        </button>
        <span aria-hidden className="my-0.5 h-px w-6 shrink-0 bg-lib-border" />
        <button type="button" className={`${iconButton} text-lib-muted`} onClick={selection.close} aria-label={t('reader.phone.selection.close')}>
          <MobileReaderIcon name="close" />
        </button>
      </div>

      {popover === 'color' ? (
        <div
          role="dialog"
          aria-label={t('reader.phone.selection.colorPicker')}
          className="w-[212px] rounded-2xl border border-lib-border bg-lib-surface-strong p-3 shadow-2xl"
        >
          <MobileHexColorPicker value={color} onChange={onColorChange} />
        </div>
      ) : null}

      {popover === 'line' ? (
        <div
          role="menu"
          aria-label={t('reader.phone.selection.lineStyle')}
          className="flex flex-col gap-0.5 rounded-2xl border border-lib-border bg-lib-surface-strong p-1 shadow-2xl"
        >
          {LINE_STYLES.map((style) => (
            <button
              key={style.kind}
              type="button"
              role="menuitem"
              className="focus-ring flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 text-[14px] font-semibold text-lib-text-strong active:bg-lib-hint"
              onPointerDown={keepSelection}
              onClick={() => {
                setPopover(null)
                selection.mark(style.kind, color)
              }}
            >
              <MobileReaderIcon name={style.icon} />
              {t(style.label)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
