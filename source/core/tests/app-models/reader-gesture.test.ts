import { describe, expect, it } from 'vitest'
import {
  SYSTEM_EDGE_PX,
  classifyGesture,
  classifyTwoFingerMove,
  isSwipeCandidate,
  startsInSystemEdge,
  recognizeSwipe,
  recognizeTap,
  recognizeTwoFingerSwipe,
  PINCH_MAX_SPREAD_PX,
  SWIPE_MIN_PX,
  type GestureInput,
  type GesturePoint,
} from '../../src/app-models/reader-gesture.js'

const W = 400

function gesture(patch: Partial<GestureInput> & { dx?: number; dy?: number; ms?: number; x?: number } = {}): GestureInput {
  const { dx = 0, dy = 0, ms = 200, x = 200, ...rest } = patch
  return {
    view: 'page',
    start: { x, y: 300, t: 1000 },
    end: { x: x + dx, y: 300 + dy, t: 1000 + ms },
    maxMoveBeforeMs350: { dx: Math.sign(dx) * Math.min(Math.abs(dx), 40), dy: 0 },
    width: W,
    startedOnMarkOrLink: false,
    selectionSeen: false,
    layersOpen: false,
    zoomEdge: null,
    ...rest,
  }
}

const kind = (input: GestureInput) => classifyGesture(input).kind

describe('classifyGesture — swipes (spec 019 FR-003 / FR-004)', () => {
  it('a long horizontal swipe turns: left = next, right = prev', () => {
    expect(kind(gesture({ dx: -150 }))).toBe('swipe-next')
    expect(kind(gesture({ dx: 150 }))).toBe('swipe-prev')
  })

  it('a short but fast flick turns (velocity)', () => {
    expect(kind(gesture({ dx: -60, ms: 100 }))).toBe('swipe-next')
  })

  it('a short slow move springs back', () => {
    expect(kind(gesture({ dx: -60, ms: 400 }))).toBe('none')
  })

  it('below the minimum distance or mostly vertical: none', () => {
    expect(kind(gesture({ dx: -40, ms: 50 }))).toBe('none')
    expect(kind(gesture({ dx: -120, dy: 100 }))).toBe('none')
  })

  it('a move that started after 350 ms (long press, selection) never turns', () => {
    expect(kind(gesture({ dx: -200, ms: 900, maxMoveBeforeMs350: { dx: 2, dy: 1 } }))).toBe('none')
  })

  it('selection, a mark / link start or an open layer: no swipe', () => {
    expect(kind(gesture({ dx: -200, selectionSeen: true }))).toBe('none')
    expect(kind(gesture({ dx: -200, startedOnMarkOrLink: true }))).toBe('none')
    expect(kind(gesture({ dx: -200, layersOpen: true }))).toBe('none')
  })

  it('Scroll view never swipes (FR-006)', () => {
    expect(kind(gesture({ dx: -200, view: 'scroll' }))).toBe('none')
  })
})

describe('classifyGesture — zoomed PDF (FR-013b)', () => {
  it('turns only when the edge of its direction was already reached', () => {
    expect(kind(gesture({ dx: -200, zoomEdge: { left: false, right: false } }))).toBe('none')
    expect(kind(gesture({ dx: -200, zoomEdge: { left: true, right: false } }))).toBe('none')
    expect(kind(gesture({ dx: -200, zoomEdge: { left: false, right: true } }))).toBe('swipe-next')
    expect(kind(gesture({ dx: 200, zoomEdge: { left: true, right: false } }))).toBe('swipe-prev')
  })
})

describe('classifyGesture — taps (FR-005 / FR-006 / FR-008)', () => {
  it('Page view: edges turn, the middle toggles', () => {
    expect(kind(gesture({ x: 20, ms: 100 }))).toBe('tap-prev')
    expect(kind(gesture({ x: 390, ms: 100 }))).toBe('tap-next')
    expect(kind(gesture({ x: 200, ms: 100 }))).toBe('tap-middle')
  })

  it('Scroll view: a tap anywhere toggles', () => {
    expect(kind(gesture({ x: 5, ms: 100, view: 'scroll' }))).toBe('tap-middle')
  })

  it('a tap on a mark / link or with a selection is left to the page', () => {
    expect(kind(gesture({ x: 5, ms: 100, startedOnMarkOrLink: true }))).toBe('none')
    expect(kind(gesture({ x: 200, ms: 100, selectionSeen: true }))).toBe('none')
  })

  it('with a layer open an edge tap does not turn (tap-middle closes the layer)', () => {
    expect(kind(gesture({ x: 5, ms: 100, layersOpen: true }))).toBe('tap-middle')
  })

  it('a long press without movement is none', () => {
    expect(kind(gesture({ x: 200, ms: 700 }))).toBe('none')
  })
})

describe('isSwipeCandidate (the page follows the finger)', () => {
  const base = {
    view: 'page' as const,
    dy: 0,
    maxMoveBeforeMs350: { dx: -20, dy: 0 },
    startedOnMarkOrLink: false,
    selectionSeen: false,
    layersOpen: false,
    zoomEdge: null,
  }
  it('follows an early horizontal move', () => {
    expect(isSwipeCandidate({ ...base, dx: -30 })).toBe(true)
  })
  it('not for late, vertical, blocked or scroll moves', () => {
    expect(isSwipeCandidate({ ...base, dx: -30, maxMoveBeforeMs350: { dx: 1, dy: 0 } })).toBe(false)
    expect(isSwipeCandidate({ ...base, dx: -30, dy: 40 })).toBe(false)
    expect(isSwipeCandidate({ ...base, dx: -30, selectionSeen: true })).toBe(false)
    expect(isSwipeCandidate({ ...base, dx: -30, view: 'scroll' })).toBe(false)
    expect(isSwipeCandidate({ ...base, dx: -30, zoomEdge: { left: true, right: false } })).toBe(false)
  })
})

describe('recognizeTap / recognizeSwipe — one rule each, never both', () => {
  it('a finger tap that wobbles 4–9 px is still a tap (the phone rule, not a mouse drag threshold)', () => {
    for (const d of [4, 6, 9]) {
      expect(recognizeTap(gesture({ dx: d, dy: -d, ms: 120, maxMoveBeforeMs350: { dx: d, dy: -d } }))).toBe('tap-middle')
    }
  })

  it('10 px or more, or 350 ms or more, is not a tap', () => {
    expect(recognizeTap(gesture({ dx: 10, ms: 120 }))).toBeNull()
    expect(recognizeTap(gesture({ dy: 12, ms: 120 }))).toBeNull()
    expect(recognizeTap(gesture({ ms: 350 }))).toBeNull()
  })

  it('a tap is never a swipe and a swipe is never a tap', () => {
    const tap = gesture({ dx: 5, ms: 80 })
    expect(recognizeSwipe(tap)).toBeNull()
    expect(recognizeTap(tap)).toBe('tap-middle')
    const swipe = gesture({ dx: -150 })
    expect(recognizeTap(swipe)).toBeNull()
    expect(recognizeSwipe(swipe)).toBe('swipe-next')
  })

  it('classifyGesture ranks them: swipe, then tap, else none', () => {
    expect(kind(gesture({ dx: -150 }))).toBe('swipe-next')
    expect(kind(gesture({ dx: 5, ms: 80 }))).toBe('tap-middle')
    expect(kind(gesture({ dx: -30, ms: 400 }))).toBe('none')
  })
})

describe('recognizeTwoFingerSwipe (spec 020-1 FR-003b)', () => {
  const pt = (x: number, y = 300, t = 1000): GesturePoint => ({ x, y, t })
  /** Two fingers 100 px apart, each moved by (dx1, dy) / (dx2, dy). */
  const two = (dx1: number, dx2 = dx1, dy = 0, view: 'page' | 'scroll' = 'page') =>
    recognizeTwoFingerSwipe({
      start: [pt(150), pt(250)],
      end: [pt(150 + dx1, 300 + dy, 1200), pt(250 + dx2, 300 + dy, 1200)],
      width: W,
      view,
    })

  it('both fingers left = next page, right = previous page', () => {
    expect(two(-80)).toBe('swipe-next')
    expect(two(80)).toBe('swipe-prev')
  })

  it('a pinch (the fingers move apart or together) is never a page turn', () => {
    expect(two(-80, -80 + PINCH_MAX_SPREAD_PX)).toBeNull()
    expect(two(80 - PINCH_MAX_SPREAD_PX, 80)).toBeNull()
    expect(two(-60, 60)).toBeNull()
  })

  it('needs a long enough, mostly horizontal, same-direction move', () => {
    expect(two(-(SWIPE_MIN_PX - 1))).toBeNull()
    expect(two(-60, -60, 80)).toBeNull()
    expect(two(-80, 10)).toBeNull()
  })

  it('Scroll view never turns', () => {
    expect(two(-80, -80, 0, 'scroll')).toBeNull()
  })
})

describe('classifyTwoFingerMove (spec 020-3 FR-008)', () => {
  const pt = (x: number, y = 300, t = 1000): GesturePoint => ({ x, y, t })
  type Context = { view?: 'page' | 'scroll'; zoomEdge?: { left: boolean; right: boolean } | null }
  /** Two fingers 100 px apart, each moved by (dx1, dy) / (dx2, dy). */
  const move = (dx1: number, dx2 = dx1, dy = 0, { view = 'page', zoomEdge = null }: Context = {}) =>
    classifyTwoFingerMove({
      start: [pt(150), pt(250)],
      now: [pt(150 + dx1, 300 + dy, 1200), pt(250 + dx2, 300 + dy, 1200)],
      width: W,
      view,
      zoomEdge,
    })

  it('a spread change of at least PINCH_MAX_SPREAD_PX is a pinch, in both views, however long the move', () => {
    expect(move(-60, 60)).toBe('pinch')
    expect(move(0, PINCH_MAX_SPREAD_PX)).toBe('pinch')
    expect(move(-200, -200 + PINCH_MAX_SPREAD_PX)).toBe('pinch')
    expect(move(-60, 60, 0, { view: 'scroll' })).toBe('pinch')
  })

  it('Scroll view: a parallel move scrolls (pan), in any direction', () => {
    expect(move(0, 0, -80, { view: 'scroll' })).toBe('pan')
    expect(move(-80, -80, 0, { view: 'scroll' })).toBe('pan')
  })

  it('Page view, fitted page: the 020-1 two-finger swipe turns the page; anything else does nothing', () => {
    expect(move(-80)).toBe('swipe-next')
    expect(move(80)).toBe('swipe-prev')
    expect(move(0, 0, -80)).toBeNull()
    expect(move(-(SWIPE_MIN_PX - 1))).toBeNull()
  })

  it('Page view, zoomed: a parallel move pans until the page edge in that direction was already reached', () => {
    expect(move(-80, -80, 0, { zoomEdge: { left: false, right: false } })).toBe('pan')
    expect(move(0, 0, -80, { zoomEdge: { left: true, right: true } })).toBe('pan')
    expect(move(-80, -80, 0, { zoomEdge: { left: false, right: true } })).toBe('swipe-next')
    expect(move(80, 80, 0, { zoomEdge: { left: true, right: false } })).toBe('swipe-prev')
    expect(move(80, 80, 0, { zoomEdge: { left: false, right: true } })).toBe('pan')
  })

  it('a tiny move is nothing yet', () => {
    expect(move(3, 3, 2)).toBeNull()
    expect(move(3, 3, 2, { view: 'scroll' })).toBeNull()
  })
})

describe('startsInSystemEdge (spec 020-3, the system Back gesture)', () => {
  it('is a 24 px band on the left and the right edge of the screen', () => {
    expect(SYSTEM_EDGE_PX).toBe(24)
    expect(startsInSystemEdge(0, 400)).toBe(true)
    expect(startsInSystemEdge(10, 400)).toBe(true)
    expect(startsInSystemEdge(390, 400)).toBe(true)
    expect(startsInSystemEdge(24, 400)).toBe(false)
    expect(startsInSystemEdge(376, 400)).toBe(false)
    expect(startsInSystemEdge(200, 400)).toBe(false)
  })
})
