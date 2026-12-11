import type { CaughtError } from './caught-error.js'

/** Spec 024 FR-007: identical errors within this window produce at most one notice. */
export const NOTICE_DEDUPE_WINDOW_MS = 10_000

export type NoticeDedupe = {
  /** true when a notice may be shown for this error now (and remembers it). */
  shouldNotify(error: CaughtError): boolean
}

export function createNoticeDedupe(windowMs: number = NOTICE_DEDUPE_WINDOW_MS): NoticeDedupe {
  const last = new Map<string, number>()
  return {
    shouldNotify(error) {
      const key = `${error.layer}|${error.place}|${error.code}`
      const previous = last.get(key)
      // Drop old keys so the map never grows without bound.
      for (const [k, t] of last) if (error.at - t >= windowMs) last.delete(k)
      if (previous !== undefined && error.at - previous < windowMs) return false
      last.set(key, error.at)
      return true
    },
  }
}
