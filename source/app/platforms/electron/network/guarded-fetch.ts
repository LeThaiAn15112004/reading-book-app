/**
 * Spec 021 (research R3): the ONE fetch every download goes through (URL import, cloud downloads, translation and
 * speech models), with the spec's two limits (FR-004):
 *
 * - no response headers after `noResponseMs` (15 s) → `no-response`;
 * - once the headers arrived, no body data for `noDataMs` (30 s) while the caller waits for it → `connection-lost`
 *   (the timer runs only while a read is pending, so a slow consumer is never mistaken for a dead connection).
 *
 * Every failure is thrown as core's `NetworkFailureError` (`started` = headers received). An HTTP error status is NOT a
 * failure here: the `Response` is returned and the caller decides. A caller abort (`opts.signal` or `init.signal`) is
 * `cancelled`. The final "offline or just this server" verdict is the monitor's (`resolveFailure`), not this file's.
 *
 * No `electron` import: the translation worker uses it too.
 */
import { classifyFetchError, NetworkFailureError, type GuardAbortReason, type NetworkFailure } from '@core'
import { NO_DATA_LIMIT_MS, NO_RESPONSE_LIMIT_MS, REACHABILITY_START_AFTER_MS } from '@core/config'

export type GuardedFetchOptions = {
  /** No response headers for this long → `no-response`. Default `NO_RESPONSE_LIMIT_MS`. */
  noResponseMs?: number
  /** No body data for this long while a read is pending → `connection-lost`. Default `NO_DATA_LIMIT_MS`. */
  noDataMs?: number
  /** The caller's cancel. */
  signal?: AbortSignal
  /**
   * Called once when the headers have not arrived after `slowResponseMs` (default `REACHABILITY_START_AFTER_MS`), so
   * the caller can start the reachability check early and have its answer when the no-response limit expires (R2).
   */
  onSlowResponse?: () => void
  slowResponseMs?: number
  /** Test seam: the fetch to wrap. Default `globalThis.fetch`. */
  fetchImpl?: typeof fetch
}

type FailureListener = (failure: NetworkFailure) => void

const failureListeners = new Set<FailureListener>()

/**
 * Hears every failure the guarded fetch throws (cancels included), so the connectivity monitor can react without this
 * file importing it (no dependency cycle, no `electron` here). Returns the unsubscribe.
 */
export function onFailureObserved(listener: FailureListener): () => void {
  failureListeners.add(listener)
  return () => {
    failureListeners.delete(listener)
  }
}

function fail(failure: NetworkFailure, cause: unknown): NetworkFailureError {
  for (const listener of failureListeners) {
    try {
      listener(failure)
    } catch {
      // A listener must never change the caller's failure.
    }
  }
  return new NetworkFailureError(failure, { cause })
}

export async function guardedFetch(
  input: string | URL | Request,
  init: RequestInit = {},
  opts: GuardedFetchOptions = {},
): Promise<Response> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch
  const noResponseMs = opts.noResponseMs ?? NO_RESPONSE_LIMIT_MS
  const noDataMs = opts.noDataMs ?? NO_DATA_LIMIT_MS
  const callerSignals = [opts.signal, init.signal ?? undefined].filter((s): s is AbortSignal => s !== undefined)

  if (callerSignals.some((s) => s.aborted)) {
    throw fail({ kind: 'cancelled', started: false }, undefined)
  }

  const controller = new AbortController()
  /** Why WE aborted the request; null while nobody did. */
  let abortReason: GuardAbortReason | null = null
  const abortWith = (reason: GuardAbortReason): void => {
    if (abortReason !== null) return
    abortReason = reason
    controller.abort()
  }

  const onCallerAbort = (): void => abortWith('cancelled')
  for (const s of callerSignals) s.addEventListener('abort', onCallerAbort, { once: true })
  const detachCaller = (): void => {
    for (const s of callerSignals) s.removeEventListener('abort', onCallerAbort)
  }

  // ---- phase 1: waiting for the response headers ------------------------------------------------------------------
  const headersTimer = setTimeout(() => abortWith('no-response'), noResponseMs)
  const slowTimer =
    opts.onSlowResponse && (opts.slowResponseMs ?? REACHABILITY_START_AFTER_MS) < noResponseMs
      ? setTimeout(() => {
          try {
            opts.onSlowResponse?.()
          } catch {
            // ignore
          }
        }, opts.slowResponseMs ?? REACHABILITY_START_AFTER_MS)
      : undefined

  let response: Response
  try {
    response = await fetchImpl(input, { ...init, signal: controller.signal })
  } catch (err) {
    detachCaller()
    throw fail({ kind: classifyFetchError(err, abortReason ?? undefined), started: false }, err)
  } finally {
    clearTimeout(headersTimer)
    if (slowTimer !== undefined) clearTimeout(slowTimer)
  }

  // ---- phase 2: the body ------------------------------------------------------------------------------------------
  const source = response.body
  if (!source) {
    detachCaller()
    return response
  }

  const reader = source.getReader()
  let dataTimer: ReturnType<typeof setTimeout> | undefined
  const clearDataTimer = (): void => {
    if (dataTimer !== undefined) clearTimeout(dataTimer)
    dataTimer = undefined
  }
  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearDataTimer()
    detachCaller()
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      dataTimer = setTimeout(() => abortWith('no-data'), noDataMs)
      let chunk: ReadableStreamReadResult<Uint8Array>
      try {
        chunk = await reader.read()
      } catch (err) {
        finish()
        // After the headers, anything but a cancel means the connection was lost mid-download.
        const kind = abortReason === 'cancelled' ? 'cancelled' : 'connection-lost'
        out.error(fail({ kind, started: true }, err))
        return
      } finally {
        clearDataTimer()
      }
      if (chunk.done) {
        finish()
        out.close()
        return
      }
      out.enqueue(chunk.value)
    },
    async cancel(reason) {
      finish()
      await reader.cancel(reason).catch(() => {})
    },
  })

  const wrapped = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
  // Keep what the original response knew about where it came from.
  Object.defineProperty(wrapped, 'url', { value: response.url })
  Object.defineProperty(wrapped, 'redirected', { value: response.redirected })
  return wrapped
}
