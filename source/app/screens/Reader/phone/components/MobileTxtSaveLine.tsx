import type { MessageKey } from '@core'
import { useT } from '../../../../i18n'
import type { SurfaceTxtEdit } from '../logic/readingSurface'

const LABEL: Record<Exclude<SurfaceTxtEdit['saveStatus'], 'error'>, MessageKey> = {
  saved: 'reader.tools.txtSave.saved',
  dirty: 'reader.tools.txtSave.dirty',
  saving: 'reader.tools.txtSave.saving',
}

/**
 * Spec 020-9 (`contracts/phone-txt-edit-ui.md`): the save state of the text being edited, one line under the Edit chip.
 * The computer's rule (`TxtSaveStatus`): "Saved" only once a commit has succeeded with nothing left to save; on a failure
 * the reason and Retry. Its own live region: a status normally, an alert once it fails. Retry never takes focus, so the
 * keyboard stays open.
 */
export function MobileTxtSaveLine({ edit }: { edit: Pick<SurfaceTxtEdit, 'saveStatus' | 'saveError' | 'retrySave'> }) {
  const t = useT()
  const status = edit.saveStatus
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()
  return (
    <div
      className="flex max-w-[min(360px,86vw)] items-center gap-2 rounded-full border border-lib-border bg-lib-surface-strong px-3 text-[13px] font-semibold text-lib-text shadow-md"
      data-txt-save-status={status}
      role={status === 'error' ? 'alert' : 'status'}
      aria-live={status === 'error' ? 'assertive' : 'polite'}
    >
      <span
        aria-hidden
        className={`size-2 shrink-0 rounded-full ${status === 'error' ? 'bg-rose-400' : status === 'saved' ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}`}
      />
      <span className="min-w-0 py-1.5 leading-snug">
        {status === 'error'
          ? edit.saveError
            ? t('reader.tools.txtSave.failedWithReason', { reason: edit.saveError })
            : t('reader.tools.txtSave.failed')
          : t(LABEL[status])}
      </span>
      {status === 'error' ? (
        <button
          type="button"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={edit.retrySave}
          className="focus-ring -mr-2 flex min-h-[44px] shrink-0 items-center rounded-full px-3 font-bold text-lib-text-strong active:bg-lib-hint"
        >
          {t('common.actions.retry')}
        </button>
      ) : null}
    </div>
  )
}
