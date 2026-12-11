import { useState } from 'react'
import type { CaughtError } from '@core'
import { useFormat, useT } from '../../i18n'

/** Spec 024 FR-014: collapsed by default; only the short code and the time, with Copy. Never a path or user content. */
export function ErrorDetails({ caught }: { caught: CaughtError | null }) {
  const t = useT()
  const format = useFormat()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!caught) return null
  const code = t('errors.details.code', { code: caught.code })
  const time = t('errors.details.time', { time: format.dateTime(caught.at) })
  return (
    <div className="error-details">
      <button type="button" className="error-details__toggle focus-ring" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? t('errors.details.hide') : t('errors.details.show')}
      </button>
      {open ? (
        <div className="error-details__body">
          <span>{code}</span>
          <span>{time}</span>
          <button
            type="button"
            className="error-details__copy focus-ring"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(`${caught.layer} ${caught.place} ${caught.code} ${new Date(caught.at).toISOString()}`)
                .then(() => setCopied(true))
                .catch(() => {})
            }}
          >
            {copied ? t('errors.details.copied') : t('errors.details.copy')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
