/**
 * Phone page gestures (spec 019, FR-003 – FR-008, FR-013b; research R2 – R4): feeds the core classifier
 * (`classifyGesture`) from two sources — touches on the page in the main document (PDF Page view, the EPUB synthetic
 * cover) and the pointer stream EPUB forwards from its section frames (`EpubRenderer.onPagePointer`) — and turns its
 * answers into page turns and chrome events.
 *
 * Swipe and single tap are two separate recognizers (core `recognizeSwipe` / `recognizeTap`, ranked by
 * `classifyGesture`); this hook only tracks the finger and acts on the answer:
 *
 *   - swipe-next / swipe-prev → the page slides with the finger (Page view, transform only, one write per frame),
 *     then `turn()`; a cancelled or impossible turn springs back. Reduced motion: no slide.
 *   - a tap is decided HERE, by the one tap rule (< 10 px, < 350 ms), never by a renderer's own click thresholds
 *     (PDF's blank click is a 4 px mouse rule, EPUB's needs a `click` the WebView may drop). Whether the tap belongs
 *     to the page or to the renderer is a hit test when the finger goes down (`isMarkAt`: a mark, a note, an icon; or a
 *     link / control): the renderer's tap opens / selects that thing and is never also a page tap. In Page view every
 *     tap on the page is acted on here; the renderers' blank clicks only close their own UI. In Scroll view the
 *     renderers report the taps on their surface (the browser's own `click`, which a scroll cancels), and only the
 *     taps no renderer covers are acted on here.
 *
 * Spec 020-1 FR-003b: while a Draw tool is active one finger draws (`allowed()` is false), and a two-finger swipe turns
 * the page instead (`twoFingerAllowed()`, core `recognizeTwoFingerSwipe`). Spec 020-3 FR-008: the renderer then blocks
 * the browser's own pinch / scroll, so two fingers are read here (core `classifyTwoFingerMove`): a pinch zooms
 * (`onPinch`), a pan scrolls (`onPan`), a swipe turns the page; the second finger first drops the one-finger stroke.
 *
 * Tracking lives in a plain closure object, not React state: it changes on every pointer move and never renders.
 */
import { useCallback, useEffect, useRef } from 'react'
import {
  TAP_MAX_MS,
  classifyGesture,
  classifyTwoFingerMove,
  isSwipeCandidate,
  type GestureKind,
  type GesturePoint,
  type GestureView,
  type TwoFingerMove,
  type ZoomEdge,
} from '@core'
import type { EpubPagePointerEvent } from '../../../../components/reader/renderers/epub'

const SLIDE_MS = 180
/** A scroll this soon after the finger left (a zoomed page still gliding) is still the user's. */
const USER_SCROLL_TAIL_MS = 300
const LINK_SELECTOR = 'a[href], button, input, textarea, select, [role="button"], [role="link"]'
/**
 * Main-document areas whose renderer reports its own blank taps (TXT / Markdown surface, the PDF pages). A tap anywhere
 * else on the page — the safe-area bands, the EPUB synthetic cover and the space around the EPUB frames, the empty
 * viewport around a PDF page — has no renderer to report it, so the gestures act on it themselves.
 */
const RENDERER_TAP_SELECTOR = '[data-txt-surface], [data-md-surface], [data-pdf-status]'

export interface PhonePageGesturesOptions {
  view: GestureView
  /** Swipes / edge taps are allowed (no layer, no opening screen). Read at gesture time. */
  allowed: () => boolean
  /** Spec 020-1: a two-finger swipe turns the page (a Draw tool has the one-finger touch). Read at gesture time. */
  twoFingerAllowed?: () => boolean
  /** The element moved with the finger (wraps the renderer, outside any iframe). */
  moverRef: React.RefObject<HTMLElement | null>
  /** The element whose width is the page width. */
  pageRef: React.RefObject<HTMLElement | null>
  /** Turn the page; returns false when there is no page that way (first / last page → spring back). */
  turn: (direction: 'next' | 'prev') => boolean
  /** PDF Page view zoomed: which edges show right now; null when not zoomed. */
  zoomEdge?: () => ZoomEdge | null
  /** A mark under this outer point (EPUB). */
  isMarkAt?: (x: number, y: number) => boolean
  /** A tap the renderer confirmed was on blank page. */
  onTap: (kind: Extract<GestureKind, 'tap-prev' | 'tap-next' | 'tap-middle'>) => void
  /** Any touch on the page (restarts the bars' idle countdown). */
  onActivity?: () => void
  /**
   * Spec 020-3 (while `twoFingerAllowed`): a second finger landed — the one-finger press (a stroke being drawn) must be
   * dropped. Then `onPinch` (scale since the fingers went down, their midpoint) or `onPan` (move since the last event),
   * or a page turn at the end (core `classifyTwoFingerMove`).
   */
  onTwoFingerStart?: () => void
  onPinch?: (scale: number, midpoint: { x: number; y: number }) => void
  onPan?: (dx: number, dy: number) => void
  /** Spec 020-3: the selected stroke / shape (or a handle) is under this point — its drag is never a page gesture. */
  isSelectionAt?: (x: number, y: number) => boolean
}

interface Tracking {
  start: GesturePoint
  last: GesturePoint
  early: { dx: number; dy: number }
  startedOnMarkOrLink: boolean
  /** Started where no renderer reports blank taps (see `RENDERER_TAP_SELECTOR`): the tap is acted on here. */
  unowned: boolean
  selectionSeen: boolean
  layersOpen: boolean
  zoomEdge: ZoomEdge | null
  following: boolean
  doc: Document
}

function hasSelection(doc: Document): boolean {
  const selection = doc.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim())
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export function usePhonePageGestures(options: PhonePageGesturesOptions) {
  const optionsRef = useRef(options)
  optionsRef.current = options

  const trackRef = useRef<Tracking | null>(null)
  /** When the last touch on the page ended (outer clock). */
  const lastEndAtRef = useRef(-Infinity)
  const frameRef = useRef<number | null>(null)
  const dxRef = useRef(0)

  const setTransform = useCallback((dx: number, animate: boolean) => {
    const mover = optionsRef.current.moverRef.current
    if (!mover) return
    mover.style.transition = animate ? `transform ${SLIDE_MS}ms ease-out` : 'none'
    mover.style.transform = dx === 0 ? '' : `translate3d(${dx}px, 0, 0)`
  }, [])

  const scheduleFollow = useCallback(() => {
    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      setTransform(dxRef.current, false)
    })
  }, [setTransform])

  const begin = useCallback((point: GesturePoint, target: EventTarget | null, doc: Document) => {
    const o = optionsRef.current
    o.onActivity?.()
    const element = target instanceof (doc.defaultView ?? window).Element ? (target as Element) : null
    const onLink = Boolean(element?.closest(LINK_SELECTOR))
    trackRef.current = {
      start: point,
      last: point,
      early: { dx: 0, dy: 0 },
      startedOnMarkOrLink: onLink || Boolean(o.isMarkAt?.(point.x, point.y)) || Boolean(o.isSelectionAt?.(point.x, point.y)),
      unowned: doc === document && element !== null && !onLink && !element.closest(RENDERER_TAP_SELECTOR),
      selectionSeen: hasSelection(doc),
      layersOpen: !o.allowed(),
      zoomEdge: o.view === 'page' ? (o.zoomEdge?.() ?? null) : null,
      following: false,
      doc,
    }
  }, [])

  const move = useCallback(
    (point: GesturePoint) => {
      const track = trackRef.current
      if (!track) return
      track.last = point
      const dx = point.x - track.start.x
      const dy = point.y - track.start.y
      if (point.t - track.start.t <= TAP_MAX_MS && Math.hypot(dx, dy) > Math.hypot(track.early.dx, track.early.dy)) {
        track.early = { dx, dy }
      }
      if (!track.selectionSeen && hasSelection(track.doc)) track.selectionSeen = true
      const o = optionsRef.current
      const candidate = isSwipeCandidate({
        view: o.view,
        dx,
        dy,
        maxMoveBeforeMs350: track.early,
        startedOnMarkOrLink: track.startedOnMarkOrLink,
        selectionSeen: track.selectionSeen,
        layersOpen: track.layersOpen,
        zoomEdge: track.zoomEdge,
      })
      if (candidate && !reducedMotion()) {
        track.following = true
        dxRef.current = dx
        scheduleFollow()
      } else if (track.following) {
        track.following = false
        dxRef.current = 0
        setTransform(0, true)
      }
    },
    [scheduleFollow, setTransform],
  )

  const end = useCallback(
    (point: GesturePoint | null) => {
      const track = trackRef.current
      trackRef.current = null
      lastEndAtRef.current = performance.now()
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
      frameRef.current = null
      if (!track) return
      const o = optionsRef.current
      if (point) {
        track.last = point
        if (!track.selectionSeen && hasSelection(track.doc)) track.selectionSeen = true
      }
      const width = o.pageRef.current?.clientWidth ?? 0
      const result = point
        ? classifyGesture({
            view: o.view,
            start: track.start,
            end: track.last,
            maxMoveBeforeMs350: track.early,
            width,
            startedOnMarkOrLink: track.startedOnMarkOrLink,
            selectionSeen: track.selectionSeen,
            layersOpen: track.layersOpen,
            zoomEdge: track.zoomEdge,
          })
        : { kind: 'none' as const }

      if (result.kind === 'swipe-next' || result.kind === 'swipe-prev') {
        const direction = result.kind === 'swipe-next' ? 'next' : 'prev'
        const turned = o.turn(direction)
        if (turned && track.following && !reducedMotion()) {
          // The new page slides in from the side the finger came from.
          const from = direction === 'next' ? width * 0.3 : -width * 0.3
          setTransform(from, false)
          requestAnimationFrame(() => setTransform(0, true))
        } else {
          setTransform(0, track.following && !reducedMotion())
        }
        dxRef.current = 0
        return
      }
      if (track.following) setTransform(0, !reducedMotion())
      dxRef.current = 0
      if (result.kind === 'tap-prev' || result.kind === 'tap-next' || result.kind === 'tap-middle') {
        // Page view: every page tap is decided here. Scroll view: only where no renderer reports its own taps.
        if (o.view === 'page' || track.unowned) o.onTap(result.kind)
      }
    },
    [setTransform],
  )

  // Main-document touches on the page (every view: PDF, the EPUB cover, the bands no renderer covers). Touch events keep coming while the browser pans a zoomed
  // page, unlike pointer events (which are cancelled), so a swipe from the edge is still seen (FR-013b).
  const rootCleanupRef = useRef<(() => void) | null>(null)
  const bindRoot = useCallback(
    (element: HTMLElement | null) => {
      rootCleanupRef.current?.()
      rootCleanupRef.current = null
      if (!element) return
      const pointOf = (touch: Touch): GesturePoint => ({ x: touch.clientX, y: touch.clientY, t: performance.now() })
      /**
       * Two fingers on the page while a Draw tool is active (spec 020-1 FR-003b, 020-3 FR-008): their start and latest
       * points, the zoom edges when they went down, and what the gesture turned out to be. A pinch or a pan, once
       * recognized, stays that for the rest of the gesture; a swipe turns the page when the fingers lift.
       */
      let two: {
        start: [GesturePoint, GesturePoint]
        last: [GesturePoint, GesturePoint]
        zoomEdge: ZoomEdge | null
        mode: TwoFingerMove | null
      } | null = null
      const pairOf = (touches: TouchList): [GesturePoint, GesturePoint] => [pointOf(touches[0]!), pointOf(touches[1]!)]
      const midpointOf = ([a, b]: readonly [GesturePoint, GesturePoint]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
      const spreadOf = ([a, b]: readonly [GesturePoint, GesturePoint]) => Math.hypot(b.x - a.x, b.y - a.y)
      const classifyPair = (pair: NonNullable<typeof two>, now: [GesturePoint, GesturePoint]) => {
        const o = optionsRef.current
        return classifyTwoFingerMove({ view: o.view, start: pair.start, now, width: o.pageRef.current?.clientWidth ?? 0, zoomEdge: pair.zoomEdge })
      }
      const onStart = (event: TouchEvent) => {
        if (event.touches.length !== 1) {
          // A second finger (pinch zoom): not a one-finger page gesture.
          if (trackRef.current?.following) setTransform(0, false)
          trackRef.current = null
          const o = optionsRef.current
          if (event.touches.length === 2 && o.twoFingerAllowed?.()) {
            o.onTwoFingerStart?.()
            const pair = pairOf(event.touches)
            two = { start: pair, last: pair, zoomEdge: o.view === 'page' ? (o.zoomEdge?.() ?? null) : null, mode: null }
          } else two = null
          return
        }
        two = null
        begin(pointOf(event.touches[0]!), event.target, document)
      }
      const onMove = (event: TouchEvent) => {
        if (event.touches.length === 2 && two) {
          const now = pairOf(event.touches)
          const previous = two.last
          two.last = now
          if (two.mode === null) {
            const kind = classifyPair(two, now)
            if (kind === 'pinch' || kind === 'pan') two.mode = kind
          }
          const o = optionsRef.current
          if (two.mode === 'pinch') {
            const spread = spreadOf(two.start)
            if (spread > 0) o.onPinch?.(spreadOf(now) / spread, midpointOf(now))
          } else if (two.mode === 'pan') {
            const from = midpointOf(previous)
            const to = midpointOf(now)
            o.onPan?.(to.x - from.x, to.y - from.y)
          }
          return
        }
        if (event.touches.length !== 1) return
        move(pointOf(event.touches[0]!))
      }
      const onEnd = (event: TouchEvent) => {
        if (two) {
          // The first finger lifted ends the two-finger gesture; the second one lifting is not a new one-finger gesture.
          const pair = two
          two = null
          const o = optionsRef.current
          if (pair.mode === null) {
            const kind = classifyPair(pair, pair.last)
            if ((kind === 'swipe-next' || kind === 'swipe-prev') && o.twoFingerAllowed?.()) o.turn(kind === 'swipe-next' ? 'next' : 'prev')
          }
          lastEndAtRef.current = performance.now()
          return
        }
        const touch = event.changedTouches[0]
        end(touch ? pointOf(touch) : null)
      }
      const onCancel = () => {
        two = null
        end(null)
      }
      element.addEventListener('touchstart', onStart, { passive: true })
      element.addEventListener('touchmove', onMove, { passive: true })
      element.addEventListener('touchend', onEnd, { passive: true })
      element.addEventListener('touchcancel', onCancel, { passive: true })
      rootCleanupRef.current = () => {
        element.removeEventListener('touchstart', onStart)
        element.removeEventListener('touchmove', onMove)
        element.removeEventListener('touchend', onEnd)
        element.removeEventListener('touchcancel', onCancel)
      }
    },
    [begin, move, end, setTransform],
  )

  useEffect(
    () => () => {
      rootCleanupRef.current?.()
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    },
    [],
  )

  /** EPUB section frames: their pointer stream, already in outer coordinates. */
  const onEpubPointer = useCallback(
    (event: EpubPagePointerEvent) => {
      const point = { x: event.x, y: event.y, t: event.t }
      if (event.phase === 'down') begin(point, event.target, event.doc)
      else if (event.phase === 'move') move(point)
      else if (event.phase === 'up') end(point)
      else end(null)
    },
    [begin, move, end],
  )

  /**
   * A finger is on the page, or just left it. In Page view the user cannot scroll the text — pages turn by
   * `turn()` — so a scroll without a finger is the renderer's own (epub.js re-laying its frames after a turn, a page
   * render) and must not count as reading on.
   */
  const isUserScroll = useCallback(
    () => trackRef.current !== null || performance.now() - lastEndAtRef.current < USER_SCROLL_TAIL_MS,
    [],
  )

  return { bindRoot, onEpubPointer, isUserScroll }
}
