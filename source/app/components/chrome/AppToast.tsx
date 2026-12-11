import { useAppToastStore } from '../../hooks/app/appToastStore'
import { useT } from '../../i18n'

/**
 * Spec 020-7 (research R9, `contracts/phone-translate-ui.md` §4): the app-wide message, mounted once in `App.tsx` above
 * every route. Polite live region; it never takes focus and never blocks a touch on the page around it.
 *
 * - Computer: bottom centre, above the mini player (spec 018).
 * - Phone (`[data-mobile-host]` rules in `styles/phone.css`): above the tab bar / the reader bars and the ad slot, below
 *   the sheets.
 *
 * Spec 024 (FR-006): an error message may carry ✕ and at most one action button.
 */
export function AppToast() {
  const t = useT()
  const message = useAppToastStore((s) => s.message)
  const dismiss = useAppToastStore((s) => s.dismiss)
  return (
    <div className="app-toast-region" role="status" aria-live="polite">
      {message ? (
        <div key={message.id} className={message.action || message.dismissible ? 'app-toast app-toast--actions' : 'app-toast'}>
          <span>{t(message.key, message.params)}</span>
          {message.action ? (
            <button
              type="button"
              className="app-toast__action focus-ring"
              onClick={() => {
                const run = message.action!.run
                dismiss()
                run()
              }}
            >
              {t(message.action.labelKey)}
            </button>
          ) : null}
          {message.dismissible ? (
            <button type="button" className="app-toast__close focus-ring" aria-label={t('errors.actions.close')} onClick={dismiss}>
              ✕
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
