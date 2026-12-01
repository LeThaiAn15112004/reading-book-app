import { useState } from 'react'
import type { ToolAvailability } from '@core'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'

type Unavailable = Extract<ToolAvailability, { status: 'unavailable' }>

/**
 * "Fix it" for a tool that cannot run right now (spec 020-1 FR-002): the reason, the fix (download a model, install a
 * voice — supplied by the tool's sub-feature) and Cancel. Its own layer, so Back closes it before the Tools panel.
 * A fix that succeeds closes the dialog; the panel below then lists the tool as ready (the surface reports it).
 */
export function MobileToolFixDialog({
  toolName,
  availability,
  onClose,
}: {
  toolName: string
  availability: Unavailable
  onClose: () => void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useBackClose(true, onClose)
  const fix = availability.fix

  const run = () => {
    if (!fix || busy) return
    setBusy(true)
    setFailed(false)
    void fix
      .run()
      .catch(() => false)
      .then((fixed) => {
        setBusy(false)
        if (fixed) onClose()
        else setFailed(true)
      })
  }

  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center p-6" role="presentation">
      <button type="button" aria-label={t('reader.phone.tools.cancel')} className="absolute inset-0 bg-black/50" onClick={onClose} />
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="phone-tool-fix-title"
        aria-describedby="phone-tool-fix-reason"
        className="relative w-full max-w-[360px] rounded-2xl border border-lib-border bg-lib-surface-strong p-5 text-lib-text shadow-2xl"
      >
        <h2 id="phone-tool-fix-title" className="m-0 text-[16px] font-semibold text-lib-text-strong">
          {toolName}
        </h2>
        <p id="phone-tool-fix-reason" className="mt-2 mb-1 text-[14px] text-lib-muted">
          {t(availability.reasonKey, availability.reasonParams)}
        </p>
        <p role="status" className="mt-0 mb-3 min-h-[20px] text-[13px] text-[var(--lib-danger,#dc2626)]">
          {failed ? t('reader.phone.tools.fixFailed') : ''}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="focus-ring min-h-[48px] flex-1 rounded-xl border border-lib-border text-[14px] font-semibold text-lib-text-strong"
          >
            {t('reader.phone.tools.cancel')}
          </button>
          {fix ? (
            <button
              type="button"
              onClick={run}
              disabled={busy}
              aria-busy={busy || undefined}
              className="focus-ring min-h-[48px] flex-1 rounded-xl bg-lib-accent text-[14px] font-semibold text-lib-on-accent disabled:opacity-60"
            >
              {t(fix.labelKey)}
            </button>
          ) : null}
        </div>
      </section>
    </div>
  )
}
