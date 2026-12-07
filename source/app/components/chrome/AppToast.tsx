import { useAppToastStore } from '../../hooks/app/appToastStore'
import { useT } from '../../i18n'

/**
 * Spec 020-7 (research R9, `contracts/phone-translate-ui.md` §4): the app-wide message, mounted once in `App.tsx` above
 * every route. Polite live region; it never takes focus and never blocks a touch on the page around it.
 *
 * - Computer: bottom centre, above the mini player (spec 018).
 * - Phone (`[data-mobile-host]` rules in `styles/phone.css`): above the tab bar / the reader bars and the ad slot, below
 *   the sheets.
 */
export function AppToast() {
  const t = useT()
  const message = useAppToastStore((s) => s.message)
  return (
    <div className="app-toast-region" role="status" aria-live="polite">
      {message ? (
        <p key={message.id} className="app-toast">
          {t(message.key, message.params)}
        </p>
      ) : null}
    </div>
  )
}
