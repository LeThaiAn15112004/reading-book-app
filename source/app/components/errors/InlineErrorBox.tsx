import { useEffect, useRef } from 'react'
import { adviceFor, type CaughtError } from '@core'
import { useT } from '../../i18n'
import { ErrorDetails } from './ErrorDetails'

/** Spec 024 FR-002: a failed panel / dialog / card is replaced by this compact box only (icon, one sentence, Try again). */
export function InlineErrorBox({
  caught,
  retryCount,
  onRetry,
}: {
  caught: CaughtError | null
  retryCount: number
  onRetry: () => void
}) {
  const t = useT()
  const advice = adviceFor({ size: 'inline', pathname: '', retryCount })
  const primary = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    primary.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="error-inline" role="alert">
      <span className="error-inline__icon" aria-hidden="true">
        ⚠
      </span>
      <p className="error-inline__text">{advice.retriesExhausted ? t('errors.inline.exhausted') : t('errors.inline.message')}</p>
      {advice.actions.includes('retry') ? (
        <button ref={primary} type="button" className="error-button error-button--primary focus-ring" onClick={onRetry}>
          {t('errors.actions.retry')}
        </button>
      ) : null}
      <ErrorDetails caught={caught} />
    </div>
  )
}
