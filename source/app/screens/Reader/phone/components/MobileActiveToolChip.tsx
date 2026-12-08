import { useState } from 'react'
import { longPressAction, phoneTool, type PhoneToolId } from '@core'
import { useT } from '../../../../i18n'
import { withLongPress } from '../../../../platforms/longPress'
import type { SurfaceDrawing, SurfaceTxtEdit } from '../logic/readingSurface'
import { MobileReaderIcon } from './MobileReaderIcons'
import { MobileTxtSaveLine } from './MobileTxtSaveLine'
import { TOOL_LABEL, toolIcon } from './phoneToolMeta'

/**
 * The active-tool chip (spec 020-1, FR-003 / FR-003c): top centre, under the top bar while the bars show, below the
 * status bar when they hide — so it is clear of the selection column on the left edge and the gesture area at the
 * bottom. Icon + name + ✕: ✕ goes back to normal reading; a long-press on the chip, or a tap on the name, opens the
 * tool's options (when it has some). The screen hides it while a sheet or dialog covers the page.
 *
 * Spec 020-3: while a Draw tool is active, Undo and Redo sit right after it — the computer's ONE PDF history.
 * Spec 020-9: Edit (TXT) shows "Edit" + ✕ (leave editing), the text's Undo / Redo, and the save line under the chip.
 */
export function MobileActiveToolChip({
  tool,
  barsVisible,
  onOptions,
  onOff,
  drawing,
  txtEdit,
}: {
  tool: PhoneToolId
  barsVisible: boolean
  onOptions: () => void
  onOff: () => void
  /** Spec 020-3: present while a Draw tool is active (PDF); spec 020-4: the session's own history while a note is typed. */
  drawing?: Pick<SurfaceDrawing, 'undo' | 'redo' | 'canUndo' | 'canRedo'>
  /** Spec 020-9: present while Edit is active on a TXT book. */
  txtEdit?: SurfaceTxtEdit
}) {
  const t = useT()
  const name = t(TOOL_LABEL[tool])
  const hasOptions = phoneTool(tool).hasOptions
  const editing = tool === 'edit'
  const history = drawing ?? (editing ? txtEdit : undefined)
  const longPress = withLongPress<HTMLDivElement>((event) => {
    event.preventDefault()
    if (longPressAction('chip', tool) === 'open-options') onOptions()
  })

  return (
    <div
      className="fixed left-1/2 z-[320] flex -translate-x-1/2 flex-col items-center gap-1.5"
      style={{ top: barsVisible ? 'calc(var(--phone-reader-top-inset) + 8px)' : 'calc(var(--app-safe-top, env(safe-area-inset-top)) + 8px)' }}
    >
      <div
        className="flex items-center rounded-full border border-lib-border bg-lib-surface-strong p-0.5 text-lib-text-strong shadow-xl"
        style={{ WebkitTouchCallout: 'none' }}
        {...longPress}
      >
        {hasOptions ? (
          <button
            type="button"
            onClick={onOptions}
            aria-label={t('reader.phone.tools.options', { tool: name })}
            aria-haspopup="dialog"
            className="focus-ring flex min-h-[44px] items-center gap-2 rounded-full pr-2 pl-3 active:bg-lib-hint"
          >
            <MobileReaderIcon name={toolIcon(tool)} size={20} />
            <span className="text-[14px] font-semibold">{name}</span>
          </button>
        ) : (
          <span className="flex min-h-[44px] items-center gap-2 pr-2 pl-3">
            <MobileReaderIcon name={toolIcon(tool)} size={20} />
            <span className="text-[14px] font-semibold">{name}</span>
          </span>
        )}
        <button
          type="button"
          onClick={onOff}
          aria-label={editing ? t('reader.phone.edit.close') : t('reader.phone.tools.off', { tool: name })}
          className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-lib-muted active:bg-lib-hint"
        >
          <MobileReaderIcon name="close" size={20} />
        </button>
        {history ? (
          <>
            <span aria-hidden className="mx-0.5 h-6 w-px bg-lib-border" />
            <UndoRedoButtons history={history} />
          </>
        ) : null}
      </div>
      {editing && txtEdit ? <MobileTxtSaveLine edit={txtEdit} /> : null}
    </div>
  )
}

type History = Pick<SurfaceDrawing, 'undo' | 'redo' | 'canUndo' | 'canRedo'>

/** Undo / Redo of the chip. A press never takes focus (a Typewriter note being typed keeps the keyboard, spec 020-4). */
function UndoRedoButtons({ history }: { history: History }) {
  const t = useT()
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()
  return (
    <>
      <button
        type="button"
        onPointerDown={keepFocus}
        onMouseDown={keepFocus}
        onClick={history.undo}
        disabled={!history.canUndo}
        aria-label={t('common.actions.undo')}
        className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full active:bg-lib-hint disabled:opacity-35"
      >
        <MobileReaderIcon name="undo" size={20} />
      </button>
      <button
        type="button"
        onPointerDown={keepFocus}
        onMouseDown={keepFocus}
        onClick={history.redo}
        disabled={!history.canRedo}
        aria-label={t('common.actions.redo')}
        className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full active:bg-lib-hint disabled:opacity-35"
      >
        <MobileReaderIcon name="redo" size={20} />
      </button>
    </>
  )
}

/**
 * Spec 020-4: Undo / Redo alone at the chip's place — a Typewriter note opened for typing from normal reading (no tool
 * active) still offers the session's history.
 */
export function MobileUndoRedoChip({ barsVisible, history }: { barsVisible: boolean; history: History }) {
  return (
    <div
      className="fixed left-1/2 z-[320] flex -translate-x-1/2 items-center rounded-full border border-lib-border bg-lib-surface-strong p-0.5 text-lib-text-strong shadow-xl"
      style={{ top: barsVisible ? 'calc(var(--phone-reader-top-inset) + 8px)' : 'calc(var(--app-safe-top, env(safe-area-inset-top)) + 8px)' }}
    >
      <UndoRedoButtons history={history} />
    </div>
  )
}

/** Announces "{tool} on" when a tool is picked, without moving focus (parent FR-016). Always mounted. */
export function ActiveToolAnnouncer({ tool }: { tool: PhoneToolId | null }) {
  const t = useT()
  // Spec 020-7: Translate is a mode — "Translate mode on" / "Translate mode off" (the off line only right after it).
  const [previous, setPrevious] = useState(tool)
  const [translateOff, setTranslateOff] = useState(false)
  // Spec 020-9: Edit too — "Editing" / "Reading" (the off line only right after leaving it).
  const [editOff, setEditOff] = useState(false)
  if (tool !== previous) {
    setPrevious(tool)
    setTranslateOff(previous === 'translate' && tool === null)
    setEditOff(previous === 'edit' && tool === null)
  }
  const text =
    tool === 'translate'
      ? t('reader.phone.translate.modeOn')
      : tool === 'edit'
        ? t('reader.phone.edit.modeOn')
        : tool
          ? t('reader.phone.tools.on', { tool: t(TOOL_LABEL[tool]) })
          : translateOff
            ? t('reader.phone.translate.modeOff')
            : editOff
              ? t('reader.phone.edit.modeOff')
              : ''
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {text}
    </div>
  )
}
