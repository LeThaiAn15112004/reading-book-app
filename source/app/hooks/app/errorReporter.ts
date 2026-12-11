import { createNoticeDedupe, toCaughtError, type CaughtError, type ErrorLayer } from '@core'
import { appApi } from '../../bridge'
import { useAppToastStore } from './appToastStore'

/**
 * Spec 024: the one place the interface reports a caught error. It keeps only layer / place / short code (FR-014),
 * sends it to the host's local log (FR-015, nothing leaves the device) and, when asked, shows ONE toast per identical
 * error within 10 s (FR-007). Never throws.
 */
export const ERROR_TOAST_MS = 6000

const dedupe = createNoticeDedupe()

export type ReportOptions = {
  layer: ErrorLayer
  place: string
  /** The reader started the action that failed. */
  userStarted?: boolean
  /** Show the error toast (L2 / L4). Error boundaries draw their own UI and pass false. */
  notify?: boolean
  /** Optional "Try again" on the toast. */
  retry?: () => void
}

export function reportError(thrown: unknown, options: ReportOptions): CaughtError {
  const caught = toCaughtError(thrown, {
    layer: options.layer,
    place: options.place,
    userStarted: options.userStarted,
    at: Date.now(),
  })
  try {
    if (import.meta.env.DEV) console.error(`[readmate-error] ${caught.layer} ${caught.place}`, thrown)
    void appApi.reportError(caught)
    if (options.notify === true && dedupe.shouldNotify(caught)) {
      useAppToastStore.getState().show('errors.toast.actionFailed', undefined, {
        durationMs: ERROR_TOAST_MS,
        dismissible: true,
        action: options.retry ? { labelKey: 'errors.actions.retry', run: options.retry } : undefined,
      })
    }
  } catch {
    // reporting must never become a second error
  }
  return caught
}
