/**
 * Spec 021 (research R2, R3; data-model "Network failure"): what went wrong with a network operation, in plain kinds,
 * and the final verdict once the reachability check has answered.
 *
 * `NetworkFailureError` lives HERE, in core, so Main, the cloud connector and the shared UI can all recognise it
 * without importing Desktop host code (dependency rules R7 / R11). Its message is never shown to the reader (FR-005).
 *
 * Pure: string and code based, no Node / DOM globals.
 */

export type NetworkFailureKind = 'no-response' | 'connection-lost' | 'unreachable' | 'refused' | 'cancelled'

export type NetworkFailure = {
  readonly kind: NetworkFailureKind
  /** Set with `refused` when the server answered with an HTTP error status. */
  readonly httpStatus?: number
  /** True once response headers arrived: only a started attempt counts (clarification 3). */
  readonly started: boolean
}

/** The failure kinds that may mean "no connection" and need a reachability check. */
export type ConnectionFailureKind = 'no-response' | 'connection-lost' | 'unreachable'

export function isConnectionFailureKind(kind: NetworkFailureKind): kind is ConnectionFailureKind {
  return kind === 'no-response' || kind === 'connection-lost' || kind === 'unreachable'
}

/** The final verdict the caller acts on (FR-005 kinds). */
export type NetworkVerdict =
  | { readonly kind: 'offline'; readonly started: boolean }
  | {
      readonly kind: 'refused'
      /** `server_unreachable`: this server only; the internet works (R2). `http_status`: the server said no. */
      readonly reason: 'server_unreachable' | 'http_status'
      readonly httpStatus?: number
      readonly started: boolean
    }
  | { readonly kind: 'cancelled'; readonly started: boolean }

/** Why the guarded fetch aborted its own request. */
export type GuardAbortReason = 'no-response' | 'no-data' | 'cancelled'

export class NetworkFailureError extends Error {
  readonly failure: NetworkFailure

  constructor(failure: NetworkFailure, options?: { cause?: unknown }) {
    super(`network failure: ${failure.kind}`, options)
    this.name = 'NetworkFailureError'
    this.failure = failure
  }
}

const FAILURE_KINDS: ReadonlySet<string> = new Set([
  'no-response',
  'connection-lost',
  'unreachable',
  'refused',
  'cancelled',
])

/** True for a `NetworkFailureError`, also one that lost its class (another realm) but kept its name and failure. */
export function isNetworkFailureError(error: unknown): error is NetworkFailureError {
  if (error instanceof NetworkFailureError) return true
  if (typeof error !== 'object' || error === null) return false
  const e = error as { name?: unknown; failure?: unknown }
  if (e.name !== 'NetworkFailureError' || typeof e.failure !== 'object' || e.failure === null) return false
  const f = e.failure as { kind?: unknown; started?: unknown }
  return typeof f.kind === 'string' && FAILURE_KINDS.has(f.kind) && typeof f.started === 'boolean'
}

/** Connect-level error codes of Node's `fetch` (undici) and the OS resolver. */
const UNREACHABLE_CODES: ReadonlySet<string> = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
])

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
}

/**
 * The kind of a raw `fetch` error. `abortReason` is the reason the guarded fetch gave when it aborted its own request
 * (a caller's abort is `cancelled`).
 */
export function classifyFetchError(error: unknown, abortReason?: GuardAbortReason): NetworkFailureKind {
  if (abortReason === 'no-response') return 'no-response'
  if (abortReason === 'no-data') return 'connection-lost'
  if (abortReason === 'cancelled') return 'cancelled'
  if (isNetworkFailureError(error)) return error.failure.kind

  const name = field(error, 'name')
  // `AbortSignal.timeout(…)` on a request with no headers yet: the server did not answer in time.
  if (name === 'TimeoutError') return 'no-response'

  const code = field(error, 'code')
  const causeCode = field(field(error, 'cause'), 'code')
  if (typeof code === 'string' && UNREACHABLE_CODES.has(code)) return 'unreachable'
  if (typeof causeCode === 'string' && UNREACHABLE_CODES.has(causeCode)) return 'unreachable'

  return 'unreachable'
}

/** The verdict once the reachability check answered (`reachable` = the internet works). */
export function verdictOf(failure: NetworkFailure, reachable: boolean): NetworkVerdict {
  switch (failure.kind) {
    case 'cancelled':
      return { kind: 'cancelled', started: failure.started }
    case 'refused':
      return failure.httpStatus === undefined
        ? { kind: 'refused', reason: 'http_status', started: failure.started }
        : { kind: 'refused', reason: 'http_status', httpStatus: failure.httpStatus, started: failure.started }
    default:
      return reachable
        ? { kind: 'refused', reason: 'server_unreachable', started: failure.started }
        : { kind: 'offline', started: failure.started }
  }
}
