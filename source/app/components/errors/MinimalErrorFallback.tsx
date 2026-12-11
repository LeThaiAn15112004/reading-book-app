import { getT } from '../../i18n'

/**
 * Spec 024 FR-017: shown when an error UI itself fails. No theme, no hooks, no animation — plain text and Reload.
 */
export function MinimalErrorFallback() {
  let message = 'Something went wrong. Reload to continue.' // i18n-ignore: last-resort text when translation itself may be broken
  let reload = 'Reload' // i18n-ignore: last-resort text when translation itself may be broken
  try {
    const t = getT()
    message = t('errors.minimal.message')
    reload = t('errors.actions.reload')
  } catch {
    // keep the English fallback
  }
  return (
    <div role="alert" style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <p>{message}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {reload}
      </button>
    </div>
  )
}
