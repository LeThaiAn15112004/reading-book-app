/**
 * Spec 021 (FR-011, FR-015, research R10): the one short notice about the connection, mounted once in `App.tsx`.
 *
 * The polite live region is always in the page (so the change is announced) and never takes focus; the text appears
 * only while `connectivityNoticeStore` holds a notice (6 s, or until Close). The close button is 44 × 44 on the phone.
 */
import { useConnectivityNoticeStore } from '../../hooks/app/connectivityNoticeStore'
import { useT } from '../../i18n'

export function ConnectivityNotice() {
  const t = useT()
  const current = useConnectivityNoticeStore((s) => s.current)
  const dismiss = useConnectivityNoticeStore((s) => s.dismiss)
  return (
    <div role="status" aria-live="polite" className="connectivity-notice-region">
      {current ? (
        <div key={current.id} className="connectivity-notice">
          <p className="connectivity-notice-text">{t(current.message.key as never, current.message.params as never)}</p>
          <button
            type="button"
            className="connectivity-notice-close focus-ring"
            aria-label={t('network.notice.closeLabel')}
            onClick={dismiss}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className="size-4">
              <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  )
}
