/**
 * The phone reader's chrome rules (spec 019, FR-001 / FR-002 / FR-004 / FR-008 / FR-021, research R8): which bars are
 * shown and which layers are open, as one pure reducer. The app's `phoneReaderChromeStore` holds the state; Back,
 * auto-hide and swipe page turns all read it. Pure: no DOM, no timers (the store runs the idle timer from
 * `idleTimerRunning`).
 *
 * Spec 020-1 adds the ACTIVE TOOL (one at a time, session-only): it is not a layer — it stays with every layer closed and
 * with the bars hidden — and it changes what a touch on the page does (`oneFingerTurnsAllowed`, `twoFingerTurnsAllowed`).
 */
import { isDrawTool, isEditTool, type PhoneToolId } from './phone-reader-tools.js'

/** Layers over the page, listed bottom to top in the order they were opened (top = last). */
export type ChromeLayer =
  | 'selection'
  | 'toc'
  | 'marks'
  | 'appearance'
  | 'mark'
  | 'confirm'
  /** Spec 020-1: the Tools panel, the active tool's options sheet, the "Fix it" dialog of an unavailable tool. */
  | 'tools'
  | 'toolOptions'
  | 'toolFix'
  /** Spec 020-2: the Replace / Insert input bar (Back / a tap on the page = Cancel). */
  | 'markText'
  /** Spec 020-3: the selected stroke / shape panel. */
  | 'drawingSelection'
  /** Spec 020-4: an open Typewriter editing session (a tap on the page / Back commits it). */
  | 'typewriterEdit'
  /** Spec 020-6: the Read Aloud "no voice for this language" dialog; Back closes it, nothing is spoken. */
  | 'readAloudVoice'
  /** Spec 020-7: the translation sheet; Back / closing it stops the running translation (FR-018h). */
  | 'translate'
  /** Spec 020-5: the search sheet; Back closes it (the match bar shown after a jump is not a layer). */
  | 'search'
  /** Spec 020-5: the Word count sheet; Back closes it. */
  | 'wordCount'
  /**
   * Spec 020-9: open exactly while Edit is the active tool. Back (keyboard closed) closes it = leaves Edit for normal
   * reading (FR-021f); a tap on the page never closes it (it places the caret).
   */
  | 'txtEdit'

export interface ChromeToast {
  id: number
  text: string
}

export interface ChromeState {
  /** The open book; a different id resets every other field. */
  bookId: string | null
  barsVisible: boolean
  /** Ordered, top last, no duplicates. */
  layers: readonly ChromeLayer[]
  sliderDragging: boolean
  toast: ChromeToast | null
  /** Measured top bar height, else the safe-area top (FR-012). */
  topInsetPx: number
  /** When the last tap on the page was acted on (ms, the caller's clock); null = none yet for this book. */
  lastTapAt: number | null
  /** Spec 020-1: the tool a touch on the page uses; null = normal reading (select). Reset by `open-book` (FR-005). */
  activeTool: PhoneToolId | null
  /** Spec 020-3: Stroke or Partial Eraser — kept for the reading session like the computer's, reset by `open-book`. */
  eraserMode: EraserMode
}

export type EraserMode = 'stroke' | 'partial'

export type ChromeEvent =
  | { type: 'open-book'; bookId: string | null }
  /** `at` (ms) enables the one-tap-one-toggle rule; the store stamps it. */
  | { type: 'tap-middle'; at?: number }
  | { type: 'page-turned' }
  /** `at` (ms) enables the scroll grace after a tap; the store stamps it. */
  | { type: 'scrolled'; at?: number }
  | { type: 'idle-elapsed' }
  | { type: 'show-bars' }
  | { type: 'layer-open'; layer: ChromeLayer }
  | { type: 'layer-close'; layer: ChromeLayer }
  | { type: 'slider-drag'; on: boolean }
  | { type: 'toast'; text: string }
  | { type: 'toast-expired'; id: number }
  | { type: 'top-inset'; px: number }
  /** Make a tool active; closes the Tools panel (FR-003c). `withOptions` also opens its options (long-press on a row). */
  | { type: 'tool-pick'; tool: PhoneToolId; withOptions?: boolean }
  /** Back to normal reading (the chip's ✕); closes the tool's options. */
  | { type: 'tool-clear' }
  /** Spec 020-3: the Eraser's option. */
  | { type: 'eraser-mode'; mode: EraserMode }

/** Bars hide after this long without interaction (FR-008). */
export const CHROME_IDLE_MS = 4000
/** A toast stays this long. */
export const CHROME_TOAST_MS = 2400
/**
 * One physical tap may reach the chrome twice (two listeners — e.g. the renderer's blank tap and the page fallback, or
 * `pointerup` and `click`): a second `tap-middle` this soon after the first is the same tap and is ignored, so a tap
 * always switches the bars exactly once.
 */
export const TAP_DEDUPE_MS = 300
/** A scroll this soon after a tap is the tap's own side effect (focus, a renderer re-layout), not reading on. */
export const TAP_SCROLL_GRACE_MS = 500

export function initialChromeState(bookId: string | null = null): ChromeState {
  return {
    bookId,
    barsVisible: false,
    layers: [],
    sliderDragging: false,
    toast: null,
    topInsetPx: 0,
    lastTapAt: null,
    activeTool: null,
    eraserMode: 'stroke',
  }
}

/**
 * Spec 020-9: the Edit tool and its `txtEdit` layer never part. The layer is what Back closes; closing it (or any layer
 * below it) leaves Edit, and leaving Edit any other way (✕, another tool) closes the layer.
 */
function keepEditAndLayerTogether(state: ChromeState): ChromeState {
  const at = state.layers.indexOf('txtEdit')
  const editing = isEditTool(state.activeTool)
  if (editing && at < 0) return { ...state, activeTool: null }
  if (!editing && at >= 0) return { ...state, layers: state.layers.slice(0, at) }
  return state
}

export function reduceChrome(state: ChromeState, event: ChromeEvent): ChromeState {
  const next = reduceChromeEvent(state, event)
  return next === state ? state : keepEditAndLayerTogether(next)
}

function reduceChromeEvent(state: ChromeState, event: ChromeEvent): ChromeState {
  switch (event.type) {
    case 'open-book':
      // Keeps the measured inset: it belongs to the screen, not the book.
      return { ...initialChromeState(event.bookId), topInsetPx: state.topInsetPx }
    case 'tap-middle': {
      const at = event.at
      if (at !== undefined && state.lastTapAt !== null && at - state.lastTapAt >= 0 && at - state.lastTapAt < TAP_DEDUPE_MS) {
        return state
      }
      const lastTapAt = at ?? state.lastTapAt
      // Spec 020-9: while editing, a tap on the text places the caret — it neither toggles the bars nor leaves Edit.
      if (topLayer(state) === 'txtEdit') return { ...state, lastTapAt }
      if (state.layers.length > 0) return { ...state, layers: state.layers.slice(0, -1), lastTapAt }
      return { ...state, barsVisible: !state.barsVisible, lastTapAt }
    }
    case 'scrolled':
      if (event.at !== undefined && state.lastTapAt !== null && event.at - state.lastTapAt < TAP_SCROLL_GRACE_MS) {
        return state
      }
      return state.barsVisible ? { ...state, barsVisible: false } : state
    case 'page-turned':
      return state.barsVisible ? { ...state, barsVisible: false } : state
    case 'idle-elapsed':
      if (!state.barsVisible || state.layers.length > 0 || state.sliderDragging) return state
      return { ...state, barsVisible: false }
    case 'show-bars':
      return state.barsVisible ? state : { ...state, barsVisible: true }
    case 'layer-open': {
      const rest = state.layers.filter((l) => l !== event.layer)
      return { ...state, layers: [...rest, event.layer] }
    }
    case 'layer-close': {
      const at = state.layers.indexOf(event.layer)
      if (at < 0) return state
      return { ...state, layers: state.layers.slice(0, at) }
    }
    case 'slider-drag':
      return state.sliderDragging === event.on ? state : { ...state, sliderDragging: event.on }
    case 'toast':
      return { ...state, toast: { id: (state.toast?.id ?? 0) + 1, text: event.text } }
    case 'toast-expired':
      return state.toast?.id === event.id ? { ...state, toast: null } : state
    case 'top-inset':
      return state.topInsetPx === event.px ? state : { ...state, topInsetPx: event.px }
    case 'tool-pick': {
      const at = state.layers.indexOf('tools')
      const below = (at < 0 ? state.layers : state.layers.slice(0, at)).filter((l) => l !== 'txtEdit')
      // Spec 020-9: Edit opens its layer (what Back closes); any other tool leaves Edit, so its layer goes.
      const layers = isEditTool(event.tool) ? [...below, 'txtEdit' as const] : below
      return {
        ...state,
        activeTool: event.tool,
        layers: event.withOptions ? [...layers.filter((l) => l !== 'toolOptions'), 'toolOptions'] : layers,
      }
    }
    case 'eraser-mode':
      return state.eraserMode === event.mode ? state : { ...state, eraserMode: event.mode }
    case 'tool-clear': {
      if (state.activeTool === null && !state.layers.includes('toolOptions')) return state
      const at = state.layers.indexOf('toolOptions')
      return { ...state, activeTool: null, layers: at < 0 ? state.layers : state.layers.slice(0, at) }
    }
  }
}

/** Page turns by swipe or edge tap only with nothing over the page (FR-004). */
export function swipesAllowed(state: ChromeState): boolean {
  return state.layers.length === 0
}

/** One-finger swipe / edge tap turns the page: nothing over the page and no Draw tool active (spec 020-1 FR-003b). */
export function oneFingerTurnsAllowed(state: ChromeState): boolean {
  return swipesAllowed(state) && !isDrawTool(state.activeTool)
}

/** A two-finger swipe turns the page only while a Draw tool has the one-finger touch (spec 020-1 FR-003b). */
export function twoFingerTurnsAllowed(state: ChromeState): boolean {
  return swipesAllowed(state) && isDrawTool(state.activeTool)
}

/** The idle timer counts only while the bars show over a bare page and the slider is not held. */
export function idleTimerRunning(state: ChromeState): boolean {
  return state.barsVisible && state.layers.length === 0 && !state.sliderDragging
}

export function topLayer(state: ChromeState): ChromeLayer | null {
  return state.layers[state.layers.length - 1] ?? null
}

export function hasLayer(state: ChromeState, layer: ChromeLayer): boolean {
  return state.layers.includes(layer)
}
