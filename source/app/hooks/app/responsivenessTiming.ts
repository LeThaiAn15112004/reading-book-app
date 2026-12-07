/**
 * Spec 020-7 (research R13, SC-009a / SC-009b): developer timing of what the reader waits for — a page turn and a screen
 * change — with and without a translation / a model download running. Lines go to the spec 016 sink only while timing
 * is on (Desktop `READMATE_TIMING=1`, phone dev build + `readmate.devTiming`); otherwise every call is a no-op.
 * The context is the host and the developer label only — never a book.
 */
import type { StepMark } from '@core'
import { startResponsiveness } from './stepTimer'

/** A turn that never relocated (first / last page) is dropped after this long instead of being recorded late. */
const STALE_TURN_MS = 5000

let pendingTurn: { mark: StepMark; startedAt: number } | null = null

/** A page turn was asked (button, key, swipe, edge tap). A newer turn replaces an unfinished one. */
export function beginPageTurn(): void {
  pendingTurn = { mark: startResponsiveness('page-turn'), startedAt: Date.now() }
}

/** The renderer reported its next location: the turn is done. */
export function endPageTurn(): void {
  const turn = pendingTurn
  pendingTurn = null
  if (!turn || Date.now() - turn.startedAt > STALE_TURN_MS) return
  turn.mark.end()
}

/** A screen change: ends on the animation frame after the new screen's first render. */
export function timeRouteChange(): void {
  const mark = startResponsiveness('route-change')
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => mark.end())
  else mark.end()
}
