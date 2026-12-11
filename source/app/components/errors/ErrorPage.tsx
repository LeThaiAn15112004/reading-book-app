import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { adviceFor, isLibraryPath, type CaughtError, type ErrorAction, type MessageKey } from '@core'
import { appApi } from '../../bridge'
import { useBackClose } from '../../hooks/app/useBackClose'
import { useT } from '../../i18n'
import { ErrorDetails } from './ErrorDetails'

export type SaveOutcome = 'saved' | 'notSaved' | null

const ACTION_LABEL: Record<ErrorAction, MessageKey> = {
  retry: 'errors.actions.retry',
  back: 'errors.actions.back',
  library: 'errors.actions.library',
  reopenBook: 'errors.actions.reopenBook',
  restart: 'errors.actions.restart',
}

/**
 * Spec 024 FR-002 / FR-004 / FR-005 / FR-022: the centred error page of a failed screen. The first action is primary
 * and takes the focus. On the phone (phone.css) the buttons stack full-width, the tab bar stays visible, and the system
 * Back acts as "Go back" (the Library when there is no previous screen).
 */
export function ErrorPage({
  caught,
  retryCount,
  onRetry,
  onReopen,
  saved,
}: {
  caught: CaughtError | null
  retryCount: number
  onRetry: () => void
  /** A fresh open of the same screen (retry count back to 0). */
  onReopen: () => void
  saved: SaveOutcome
}) {
  const t = useT()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const bookOpen = pathname.startsWith('/reader/')
  const canGoBack = window.history.length > 1
  const advice = adviceFor({ size: 'page', pathname, retryCount, bookOpen, canGoBack })
  const primary = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    primary.current?.focus({ preventScroll: true })
  }, [])

  const goBack = () => {
    if (canGoBack) navigate(-1)
    else navigate('/library', { replace: true })
  }
  useBackClose(true, goBack)

  const run: Record<ErrorAction, () => void> = {
    retry: onRetry,
    back: goBack,
    library: () => navigate('/library'),
    reopenBook: onReopen,
    restart: () => void appApi.relaunch(),
  }

  const body = advice.retriesExhausted
    ? t('errors.page.exhausted')
    : isLibraryPath(pathname)
      ? t('errors.page.libraryBody')
      : t('errors.page.body')

  return (
    <div className="error-page" role="alert">
      <div className="error-page__card">
        <h1 className="error-page__title">{t('errors.page.title')}</h1>
        <p className="error-page__body">{body}</p>
        {saved ? (
          <p className="error-page__saved">{saved === 'saved' ? t('errors.page.savedLatest') : t('errors.page.notSavedLatest')}</p>
        ) : null}
        <div className="error-page__actions">
          {advice.actions.map((action, i) => (
            <button
              key={action}
              ref={i === 0 ? primary : undefined}
              type="button"
              className={`error-button focus-ring${i === 0 ? ' error-button--primary' : ''}`}
              onClick={run[action]}
            >
              {t(ACTION_LABEL[action])}
            </button>
          ))}
        </div>
        <ErrorDetails caught={caught} />
      </div>
    </div>
  )
}
