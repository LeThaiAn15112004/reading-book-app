/**
 * Spec 024: one caught error, as kept in the local log and passed to the error UI. Never carries an error message,
 * a stack, a file path or anything the reader wrote — only where it happened and a short code (FR-014 / FR-015).
 */
export type ErrorLayer = 'L1' | 'L2' | 'L3' | 'L4'
export const ERROR_LAYERS: readonly ErrorLayer[] = ['L1', 'L2', 'L3', 'L4']

export type CaughtError = {
  layer: ErrorLayer
  /** Where: a stable id such as `route.reader` or `reader.sidebar.notes`. */
  place: string
  /** Short code: the error's name, sanitised (`[A-Za-z0-9_-]`, ≤ 24 chars). */
  code: string
  /** The reader started the action that failed (L2 decides whether a toast is shown). */
  userStarted: boolean
  /** Epoch milliseconds. */
  at: number
}

export const ERROR_CODE_MAX = 24
export const ERROR_PLACE_MAX = 64
const UNKNOWN = 'Error'

/** A short, safe code: letters, digits, `_` and `-` only, at most 24 characters; anything else becomes `Error`. */
export function sanitizeErrorCode(value: unknown): string {
  if (typeof value !== 'string') return UNKNOWN
  const cleaned = value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, ERROR_CODE_MAX)
  return cleaned.length > 0 ? cleaned : UNKNOWN
}

/** A place id: lowercase letters, digits, `.`, `_`, `-`, at most 64 characters; else `unknown`. */
export function sanitizeErrorPlace(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  const cleaned = value.replace(/[^a-z0-9._-]/g, '').slice(0, ERROR_PLACE_MAX)
  return cleaned.length > 0 ? cleaned : 'unknown'
}

/** The code of a thrown value: its `name` (TypeError, SqliteError…), never its message. */
export function errorCodeOf(thrown: unknown): string {
  if (thrown && typeof thrown === 'object' && 'name' in thrown) return sanitizeErrorCode((thrown as { name: unknown }).name)
  return UNKNOWN
}

/** Builds a CaughtError from a thrown value. */
export function toCaughtError(
  thrown: unknown,
  input: { layer: ErrorLayer; place: string; userStarted?: boolean; at: number },
): CaughtError {
  return {
    layer: input.layer,
    place: sanitizeErrorPlace(input.place),
    code: errorCodeOf(thrown),
    userStarted: input.userStarted === true,
    at: input.at,
  }
}

/** Untrusted input (IPC, a log line) → a CaughtError, or null when any field is wrong. */
export function parseCaughtError(input: unknown): CaughtError | null {
  if (!input || typeof input !== 'object') return null
  const v = input as Record<string, unknown>
  const keys = Object.keys(v)
  if (keys.length !== 5) return null
  if (!ERROR_LAYERS.includes(v.layer as ErrorLayer)) return null
  if (typeof v.place !== 'string' || sanitizeErrorPlace(v.place) !== v.place) return null
  if (typeof v.code !== 'string' || sanitizeErrorCode(v.code) !== v.code) return null
  if (typeof v.userStarted !== 'boolean') return null
  if (typeof v.at !== 'number' || !Number.isFinite(v.at) || v.at < 0) return null
  return { layer: v.layer as ErrorLayer, place: v.place, code: v.code, userStarted: v.userStarted, at: v.at }
}
