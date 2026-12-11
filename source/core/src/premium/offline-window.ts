/** Spec 025 research R6 / SC-005: the 30-day offline window and the clock-rollback guard. */
export const OFFLINE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
export const CLOCK_ROLLBACK_TOLERANCE_MS = 24 * 60 * 60 * 1000

function ms(iso: string | null): number | null {
  if (iso === null) return null
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : null
}

/**
 * The time to judge by: the device clock, unless it is more than one day behind the latest time ever seen, in which case
 * the latest time seen is used (a rolled-back clock cannot extend the window).
 */
export function effectiveNow(now: number, maxSeenAt: string | null): number {
  const seen = ms(maxSeenAt)
  if (seen === null) return now
  return now < seen - CLOCK_ROLLBACK_TOLERANCE_MS ? seen : now
}

export function nextMaxSeen(now: number, maxSeenAt: string | null): string {
  const seen = ms(maxSeenAt)
  return new Date(seen === null ? now : Math.max(now, seen)).toISOString()
}

export function offlineValidUntilFrom(verifiedAt: number): string {
  return new Date(verifiedAt + OFFLINE_WINDOW_MS).toISOString()
}

/** Whether the record's window still covers `now` (already passed through `effectiveNow`). */
export function withinOfflineWindow(effective: number, offlineValidUntil: string | null): boolean {
  const until = ms(offlineValidUntil)
  return until !== null && effective < until
}
