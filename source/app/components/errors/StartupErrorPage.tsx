import { getT } from '../../i18n'

/**
 * Spec 024 FR-018: shown instead of a blank window when the app fails before its screens exist. No router, no theme
 * providers — only the stored / system interface language (getT), else English.
 */
export function StartupErrorPage() {
  let title = 'Readmate couldn’t start' // i18n-ignore: last-resort text when translation itself may be broken
  let body = 'Your books and notes are safe. Try again; if it keeps happening, restart your device.' // i18n-ignore: last-resort text
  let retry = 'Try again' // i18n-ignore: last-resort text when translation itself may be broken
  try {
    const t = getT()
    title = t('errors.startup.title')
    body = t('errors.startup.body')
    retry = t('errors.actions.retry')
  } catch {
    // keep English
  }
  return (
    <div className="error-page error-page--startup" role="alert">
      <div className="error-page__card">
        <h1 className="error-page__title">{title}</h1>
        <p className="error-page__body">{body}</p>
        <div className="error-page__actions">
          <button
            type="button"
            autoFocus
            className="error-button error-button--primary focus-ring"
            onClick={() => window.location.reload()}
          >
            {retry}
          </button>
        </div>
      </div>
    </div>
  )
}
