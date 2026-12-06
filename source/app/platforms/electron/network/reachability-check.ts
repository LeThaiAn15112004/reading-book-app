/**
 * Spec 021 (research R2): "is the internet reachable at all?" — asked only after a network operation failed, and
 * every 30 s while the app is offline because of a failure. Never at launch, never while merely online.
 *
 * A bare `HEAD` to each `CONNECTIVITY_CHECK_URLS` entry in parallel: no credentials, no cookies, no cache, no custom
 * header, no query, no body — it carries no user, book or account data. ANY HTTP response (whatever its status) means
 * reachable; all of them failing or timing out (5 s) means not reachable.
 *
 * No `electron` import.
 */
import { CONNECTIVITY_CHECK_URLS, REACHABILITY_TIMEOUT_MS } from '@core/config'

export type ReachabilityCheckOptions = {
  urls?: readonly string[]
  timeoutMs?: number
}

export async function checkReachable(
  fetchImpl: typeof fetch = globalThis.fetch,
  opts: ReachabilityCheckOptions = {},
): Promise<boolean> {
  const urls = opts.urls ?? CONNECTIVITY_CHECK_URLS
  const timeoutMs = opts.timeoutMs ?? REACHABILITY_TIMEOUT_MS
  if (urls.length === 0) return false

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await new Promise<boolean>((resolve) => {
      let pending = urls.length
      for (const url of urls) {
        fetchImpl(url, {
          method: 'HEAD',
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'manual',
          signal: controller.signal,
        })
          .then((response) => {
            // The body of a HEAD is empty; release it anyway.
            void response.body?.cancel().catch(() => {})
            resolve(true)
          })
          .catch(() => {
            pending -= 1
            if (pending === 0) resolve(false)
          })
      }
    })
  } finally {
    clearTimeout(timer)
    // The first answer won: stop the others.
    controller.abort()
  }
}
