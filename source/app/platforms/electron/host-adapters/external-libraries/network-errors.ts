/**
 * Spec 021 (FR-009, research R9): tell a dead connection apart from a provider's refusal while listing cloud files.
 *
 * Only a REAL connection failure counts: no answer in time (`AbortSignal.timeout` → `TimeoutError`), the browser's /
 * Node's "fetch failed" `TypeError`, a connect-level error code, or an error already classified as one. An HTTP error
 * (401, 403, 404 …) or any other error is NOT a connection failure and keeps its existing handling (status `error`).
 */
import {
  classifyFetchError,
  isConnectionFailureKind,
  isNetworkFailureError,
  NetworkFailureError,
} from '../../../../../core/src/app-models/network-failure.js';

const CONNECT_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The connection failure behind `err`, or null when `err` is something else (an HTTP refusal, a bug …). */
export function connectionFailureOf(err: unknown): NetworkFailureError | null {
  if (isNetworkFailureError(err)) return isConnectionFailureKind(err.failure.kind) ? err : null;
  const name = field(err, 'name');
  const message = String(field(err, 'message') ?? '');
  const code = field(err, 'code');
  const causeCode = field(field(err, 'cause'), 'code');
  const looksLikeConnection =
    name === 'TimeoutError' ||
    (err instanceof TypeError && /fetch|network/i.test(message)) ||
    (typeof code === 'string' && CONNECT_CODES.has(code)) ||
    (typeof causeCode === 'string' && CONNECT_CODES.has(causeCode));
  if (!looksLikeConnection) return null;
  return new NetworkFailureError({ kind: classifyFetchError(err), started: false }, { cause: err });
}

/** Rethrows a connection failure as core's `NetworkFailureError`; anything else returns normally. */
export function rethrowConnectionFailure(err: unknown): void {
  const failure = connectionFailureOf(err);
  if (failure) throw failure;
}
