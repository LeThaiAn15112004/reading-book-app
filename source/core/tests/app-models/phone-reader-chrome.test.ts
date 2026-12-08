import { describe, expect, it } from 'vitest'
import {
  idleTimerRunning,
  initialChromeState,
  oneFingerTurnsAllowed,
  reduceChrome,
  swipesAllowed,
  twoFingerTurnsAllowed,
  topLayer,
  type ChromeEvent,
  type ChromeState,
  TAP_DEDUPE_MS,
  TAP_SCROLL_GRACE_MS,
} from '../../src/app-models/phone-reader-chrome.js'

const run = (state: ChromeState, ...events: ChromeEvent[]) => events.reduce(reduceChrome, state)
const shown = (): ChromeState => ({ ...initialChromeState('b1'), barsVisible: true })

describe('reduceChrome (spec 019 FR-008 / FR-021)', () => {
  it('open-book resets everything and hides the bars', () => {
    const busy: ChromeState = {
      bookId: 'b1',
      barsVisible: true,
      layers: ['marks', 'mark'],
      sliderDragging: true,
      toast: { id: 3, text: 'x' },
      topInsetPx: 52,
      lastTapAt: 1000,
      activeTool: 'highlight',
      eraserMode: 'partial',
    }
    const next = reduceChrome(busy, { type: 'open-book', bookId: 'b2' })
    expect(next).toEqual({
      bookId: 'b2',
      barsVisible: false,
      layers: [],
      sliderDragging: false,
      toast: null,
      topInsetPx: 52,
      lastTapAt: null,
      activeTool: null,
      eraserMode: 'stroke',
    })
  })

  it('one physical tap seen twice switches the bars once; a later tap switches them back', () => {
    const s0 = initialChromeState('b1')
    const once = run(s0, { type: 'tap-middle', at: 1000 }, { type: 'tap-middle', at: 1000 + TAP_DEDUPE_MS - 1 })
    expect(once.barsVisible).toBe(true)
    expect(run(once, { type: 'tap-middle', at: 1000 + TAP_DEDUPE_MS + 50 }).barsVisible).toBe(false)
  })

  it('a duplicate tap does not also close a layer', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'marks' }, { type: 'layer-open', layer: 'mark' })
    const next = run(s, { type: 'tap-middle', at: 5000 }, { type: 'tap-middle', at: 5100 })
    expect(next.layers).toEqual(['marks'])
  })

  it('a scroll right after the tap that showed the bars keeps them; a later scroll hides them', () => {
    const s = reduceChrome(initialChromeState('b1'), { type: 'tap-middle', at: 2000 })
    expect(reduceChrome(s, { type: 'scrolled', at: 2000 + TAP_SCROLL_GRACE_MS - 1 }).barsVisible).toBe(true)
    expect(reduceChrome(s, { type: 'scrolled', at: 2000 + TAP_SCROLL_GRACE_MS }).barsVisible).toBe(false)
  })

  it('tap-middle toggles the bars only when no layer is open', () => {
    const s0 = initialChromeState('b1')
    expect(reduceChrome(s0, { type: 'tap-middle' }).barsVisible).toBe(true)
    expect(run(s0, { type: 'tap-middle' }, { type: 'tap-middle' }).barsVisible).toBe(false)
  })

  it('tap-middle with a layer open closes the top layer and leaves the bars', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'marks' }, { type: 'layer-open', layer: 'mark' })
    const next = reduceChrome(s, { type: 'tap-middle' })
    expect(next.layers).toEqual(['marks'])
    expect(next.barsVisible).toBe(true)
  })

  it('page-turned and scrolled hide the bars and keep the layers', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'selection' })
    for (const type of ['page-turned', 'scrolled'] as const) {
      const next = reduceChrome(s, { type })
      expect(next.barsVisible).toBe(false)
      expect(next.layers).toEqual(['selection'])
    }
  })

  it('idle-elapsed hides only with no layer and the slider not held', () => {
    expect(reduceChrome(shown(), { type: 'idle-elapsed' }).barsVisible).toBe(false)
    expect(run(shown(), { type: 'layer-open', layer: 'toc' }, { type: 'idle-elapsed' }).barsVisible).toBe(true)
    expect(run(shown(), { type: 'slider-drag', on: true }, { type: 'idle-elapsed' }).barsVisible).toBe(true)
  })

  it('layer-open pushes without duplicates; an open layer moves to the top', () => {
    const s = run(
      initialChromeState('b1'),
      { type: 'layer-open', layer: 'marks' },
      { type: 'layer-open', layer: 'mark' },
      { type: 'layer-open', layer: 'marks' },
    )
    expect(s.layers).toEqual(['mark', 'marks'])
    expect(topLayer(s)).toBe('marks')
  })

  it('layer-close removes the layer and every layer above it, bars unchanged (FR-002)', () => {
    const s = run(
      shown(),
      { type: 'layer-open', layer: 'marks' },
      { type: 'layer-open', layer: 'mark' },
      { type: 'layer-open', layer: 'confirm' },
    )
    const next = reduceChrome(s, { type: 'layer-close', layer: 'mark' })
    expect(next.layers).toEqual(['marks'])
    expect(next.barsVisible).toBe(true)
    expect(reduceChrome(next, { type: 'layer-close', layer: 'toc' })).toBe(next)
  })

  it('toasts replace each other and expire by id', () => {
    const a = reduceChrome(initialChromeState('b1'), { type: 'toast', text: 'one' })
    const b = reduceChrome(a, { type: 'toast', text: 'two' })
    expect(b.toast?.text).toBe('two')
    expect(reduceChrome(b, { type: 'toast-expired', id: a.toast!.id }).toast?.text).toBe('two')
    expect(reduceChrome(b, { type: 'toast-expired', id: b.toast!.id }).toast).toBeNull()
  })

  it('derived: swipesAllowed and idleTimerRunning', () => {
    const s = shown()
    expect(swipesAllowed(s)).toBe(true)
    expect(idleTimerRunning(s)).toBe(true)
    const withLayer = reduceChrome(s, { type: 'layer-open', layer: 'selection' })
    expect(swipesAllowed(withLayer)).toBe(false)
    expect(idleTimerRunning(withLayer)).toBe(false)
    expect(idleTimerRunning(reduceChrome(s, { type: 'slider-drag', on: true }))).toBe(false)
    expect(idleTimerRunning(initialChromeState('b1'))).toBe(false)
  })
})

describe('active tool (spec 020-1 FR-003 – FR-005)', () => {
  it('starts with no tool', () => {
    expect(initialChromeState('b1').activeTool).toBeNull()
  })

  it('tool-pick sets the tool and closes the Tools panel and anything above it (FR-003c)', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'tools' }, { type: 'layer-open', layer: 'toolFix' })
    const next = reduceChrome(s, { type: 'tool-pick', tool: 'highlight' })
    expect(next.activeTool).toBe('highlight')
    expect(next.layers).toEqual([])
  })

  it('tool-pick keeps layers below the Tools panel', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'marks' }, { type: 'layer-open', layer: 'tools' })
    expect(reduceChrome(s, { type: 'tool-pick', tool: 'underline' }).layers).toEqual(['marks'])
  })

  it('tool-pick withOptions closes the panel and opens the tool’s options (long-press on a row)', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'tools' })
    const next = reduceChrome(s, { type: 'tool-pick', tool: 'highlight', withOptions: true })
    expect(next.activeTool).toBe('highlight')
    expect(next.layers).toEqual(['toolOptions'])
    expect(topLayer(next)).toBe('toolOptions')
  })

  it('tool-clear goes back to normal reading and closes the options', () => {
    const s = run(shown(), { type: 'tool-pick', tool: 'highlight' }, { type: 'layer-open', layer: 'toolOptions' })
    const next = reduceChrome(s, { type: 'tool-clear' })
    expect(next.activeTool).toBeNull()
    expect(next.layers).toEqual([])
    expect(reduceChrome(next, { type: 'tool-clear' })).toBe(next)
  })

  it('open-book resets the active tool (FR-005)', () => {
    const s = run(shown(), { type: 'tool-pick', tool: 'strikethrough' })
    expect(reduceChrome(s, { type: 'open-book', bookId: 'b2' }).activeTool).toBeNull()
  })

  it('a tap or Back closes the top layer and keeps the tool (SC-006)', () => {
    const s = run(shown(), { type: 'tool-pick', tool: 'highlight' }, { type: 'layer-open', layer: 'toolOptions' })
    const tapped = reduceChrome(s, { type: 'tap-middle' })
    expect(tapped.layers).toEqual([])
    expect(tapped.activeTool).toBe('highlight')
    const closed = reduceChrome(s, { type: 'layer-close', layer: 'toolOptions' })
    expect(closed.activeTool).toBe('highlight')
  })

  it('the bars may hide while a tool is active; the tool stays (the chip stays, FR-003)', () => {
    const s = run(shown(), { type: 'tool-pick', tool: 'highlight' })
    const hidden = reduceChrome(s, { type: 'idle-elapsed' })
    expect(hidden.barsVisible).toBe(false)
    expect(hidden.activeTool).toBe('highlight')
  })

  it('the Replace / Insert input bar (layer markText) closes on a tap and is left alone by tool-pick / tool-clear (spec 020-2)', () => {
    const s = run(shown(), { type: 'tool-pick', tool: 'replace' }, { type: 'layer-open', layer: 'markText' })
    expect(topLayer(s)).toBe('markText')
    expect(swipesAllowed(s)).toBe(false)
    expect(oneFingerTurnsAllowed(s)).toBe(false)
    expect(reduceChrome(s, { type: 'tap-middle' }).layers).toEqual([])
    const picked = reduceChrome(s, { type: 'tool-pick', tool: 'insert' })
    expect(picked.layers).toEqual(['markText'])
    expect(picked.activeTool).toBe('insert')
    const cleared = reduceChrome(s, { type: 'tool-clear' })
    expect(cleared.layers).toEqual(['markText'])
    expect(cleared.activeTool).toBeNull()
  })

  it('the Eraser mode is stroke by default, set by eraser-mode and reset with the book (spec 020-3)', () => {
    const s = initialChromeState('b1')
    expect(s.eraserMode).toBe('stroke')
    const partial = reduceChrome(s, { type: 'eraser-mode', mode: 'partial' })
    expect(partial.eraserMode).toBe('partial')
    expect(reduceChrome(partial, { type: 'eraser-mode', mode: 'partial' })).toBe(partial)
    expect(reduceChrome(partial, { type: 'open-book', bookId: 'b2' }).eraserMode).toBe('stroke')
  })

  it('the selected stroke / shape panel (layer drawingSelection) closes on a tap and survives tool-pick / tool-clear (spec 020-3)', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'drawingSelection' })
    expect(swipesAllowed(s)).toBe(false)
    expect(reduceChrome(s, { type: 'tap-middle' }).layers).toEqual([])
    expect(reduceChrome(s, { type: 'tool-pick', tool: 'pen' }).layers).toEqual(['drawingSelection'])
    expect(reduceChrome(run(s, { type: 'tool-pick', tool: 'pen' }), { type: 'tool-clear' }).layers).toEqual(['drawingSelection'])
  })

  it('an open Typewriter session (layer typewriterEdit) closes on a tap, survives tool-pick / tool-clear and stops swipes (spec 020-4)', () => {
    const s = run(shown(), { type: 'layer-open', layer: 'typewriterEdit' })
    expect(swipesAllowed(s)).toBe(false)
    expect(reduceChrome(s, { type: 'tap-middle' }).layers).toEqual([])
    expect(reduceChrome(s, { type: 'tool-pick', tool: 'typewriter' }).layers).toEqual(['typewriterEdit'])
    expect(reduceChrome(run(s, { type: 'tool-pick', tool: 'typewriter' }), { type: 'tool-clear' }).layers).toEqual(['typewriterEdit'])
  })

  it('one finger turns pages except while a Draw tool is active; two fingers only then (FR-003b)', () => {
    const plain = shown()
    expect(oneFingerTurnsAllowed(plain)).toBe(true)
    expect(twoFingerTurnsAllowed(plain)).toBe(false)
    const marking = reduceChrome(plain, { type: 'tool-pick', tool: 'highlight' })
    expect(oneFingerTurnsAllowed(marking)).toBe(true)
    expect(twoFingerTurnsAllowed(marking)).toBe(false)
    const drawing = reduceChrome(plain, { type: 'tool-pick', tool: 'pen' })
    expect(oneFingerTurnsAllowed(drawing)).toBe(false)
    expect(twoFingerTurnsAllowed(drawing)).toBe(true)
    const covered = reduceChrome(drawing, { type: 'layer-open', layer: 'toolOptions' })
    expect(oneFingerTurnsAllowed(covered)).toBe(false)
    expect(twoFingerTurnsAllowed(covered)).toBe(false)
  })
})

describe('readAloudVoice layer (spec 020-6)', () => {
  it('Back (tap-middle) closes the no-voice dialog; picking or clearing a tool never touches it', () => {
    const open = run(shown(), { type: 'layer-open', layer: 'readAloudVoice' })
    expect(topLayer(open)).toBe('readAloudVoice')
    expect(run(open, { type: 'tap-middle' }).layers).toEqual([])
    expect(run(open, { type: 'tool-pick', tool: 'highlight' }).layers).toEqual(['readAloudVoice'])
    expect(run(open, { type: 'tool-pick', tool: 'highlight' }, { type: 'tool-clear' }).layers).toEqual(['readAloudVoice'])
  })
})

describe('Edit and its txtEdit layer (spec 020-9 FR-021f, R6)', () => {
  const editing = () => run(shown(), { type: 'layer-open', layer: 'tools' }, { type: 'tool-pick', tool: 'edit' })

  it('picking Edit makes it the active tool and opens the txtEdit layer (Tools panel closed)', () => {
    const state = editing()
    expect(state.activeTool).toBe('edit')
    expect(state.layers).toEqual(['txtEdit'])
    expect(topLayer(state)).toBe('txtEdit')
    // The text box takes touches: no page turn of any kind while editing.
    expect(swipesAllowed(state)).toBe(false)
    expect(oneFingerTurnsAllowed(state)).toBe(false)
    expect(twoFingerTurnsAllowed(state)).toBe(false)
  })

  it('Back (layer-close txtEdit) leaves Edit for normal reading; a second Back has nothing left to close', () => {
    const left = run(editing(), { type: 'layer-close', layer: 'txtEdit' })
    expect(left.activeTool).toBeNull()
    expect(left.layers).toEqual([])
    expect(oneFingerTurnsAllowed(left)).toBe(true)
  })

  it('a layer opened over Edit closes first; Edit stays', () => {
    const covered = run(editing(), { type: 'layer-open', layer: 'tools' })
    expect(topLayer(covered)).toBe('tools')
    const back = run(covered, { type: 'layer-close', layer: 'tools' })
    expect(back.activeTool).toBe('edit')
    expect(back.layers).toEqual(['txtEdit'])
  })

  it('the chip’s ✕ (tool-clear) closes the layer too', () => {
    const cleared = run(editing(), { type: 'tool-clear' })
    expect(cleared.activeTool).toBeNull()
    expect(cleared.layers).toEqual([])
  })

  it('picking another tool while editing leaves Edit and closes its layer', () => {
    const other = run(editing(), { type: 'layer-open', layer: 'tools' }, { type: 'tool-pick', tool: 'translate' })
    expect(other.activeTool).toBe('translate')
    expect(other.layers).toEqual([])
  })

  it('picking Edit again keeps one txtEdit layer', () => {
    const again = run(editing(), { type: 'layer-open', layer: 'tools' }, { type: 'tool-pick', tool: 'edit' })
    expect(again.activeTool).toBe('edit')
    expect(again.layers).toEqual(['txtEdit'])
  })

  it('a tap on the page while editing places the caret only: it neither toggles the bars nor leaves Edit', () => {
    const hidden = run(initialChromeState('b1'), { type: 'tool-pick', tool: 'edit' })
    const tapped = run(hidden, { type: 'tap-middle', at: 1000 })
    expect(tapped.barsVisible).toBe(false)
    expect(tapped.activeTool).toBe('edit')
    expect(tapped.layers).toEqual(['txtEdit'])
    const shownEditing = editing()
    expect(run(shownEditing, { type: 'tap-middle', at: 1000 }).barsVisible).toBe(true)
  })

  it('a tap still closes a layer opened over Edit', () => {
    const covered = run(editing(), { type: 'layer-open', layer: 'toolFix' })
    expect(run(covered, { type: 'tap-middle' }).layers).toEqual(['txtEdit'])
  })

  it('closing a layer below txtEdit leaves Edit too (the tool and its layer never part)', () => {
    const state = run(shown(), { type: 'layer-open', layer: 'marks' }, { type: 'tool-pick', tool: 'edit' })
    expect(state.layers).toEqual(['marks', 'txtEdit'])
    const closed = run(state, { type: 'layer-close', layer: 'marks' })
    expect(closed.layers).toEqual([])
    expect(closed.activeTool).toBeNull()
  })

  it('a txtEdit layer without the Edit tool is never opened', () => {
    expect(run(shown(), { type: 'layer-open', layer: 'txtEdit' }).layers).toEqual([])
  })

  it('open-book resets the tool and the layer', () => {
    const reopened = run(editing(), { type: 'open-book', bookId: 'b2' })
    expect(reopened.activeTool).toBeNull()
    expect(reopened.layers).toEqual([])
  })
})

describe('Translate mode and its sheet (spec 020-7)', () => {
  it('picking Translate makes it the active tool; open-book resets it; another tool replaces it', () => {
    const picked = run(shown(), { type: 'layer-open', layer: 'tools' }, { type: 'tool-pick', tool: 'translate' })
    expect(picked.activeTool).toBe('translate')
    expect(picked.layers).toEqual([])
    // A finished selection translates: one finger still turns pages, no two-finger mode.
    expect(oneFingerTurnsAllowed(picked)).toBe(true)
    expect(twoFingerTurnsAllowed(picked)).toBe(false)
    expect(run(picked, { type: 'open-book', bookId: 'b2' }).activeTool).toBeNull()
    expect(run(picked, { type: 'tool-pick', tool: 'highlight' }).activeTool).toBe('highlight')
    expect(run(picked, { type: 'tool-clear' }).activeTool).toBeNull()
  })

  it('the translate layer opens and closes like the other sheets and is closed first by Back', () => {
    const open = run(shown(), { type: 'layer-open', layer: 'marks' }, { type: 'layer-open', layer: 'translate' })
    expect(topLayer(open)).toBe('translate')
    expect(swipesAllowed(open)).toBe(false)
    expect(run(open, { type: 'tap-middle' }).layers).toEqual(['marks'])
    expect(run(open, { type: 'layer-close', layer: 'translate' }).layers).toEqual(['marks'])
    // The active tool stays while its sheet opens and closes.
    const withTool = run(shown(), { type: 'tool-pick', tool: 'translate' }, { type: 'layer-open', layer: 'translate' })
    expect(run(withTool, { type: 'layer-close', layer: 'translate' }).activeTool).toBe('translate')
  })
})

describe('Search and Word count sheets (spec 020-5)', () => {
  it('are layers: Back (layer-close) closes them, page turns wait, the active tool stays', () => {
    for (const layer of ['search', 'wordCount'] as const) {
      const open = run(shown(), { type: 'tool-pick', tool: 'highlight' }, { type: 'layer-open', layer })
      expect(open.layers).toEqual([layer])
      expect(swipesAllowed(open)).toBe(false)
      const closed = run(open, { type: 'layer-close', layer })
      expect(closed.layers).toEqual([])
      expect(closed.activeTool).toBe('highlight')
      expect(swipesAllowed(closed)).toBe(true)
    }
  })
})
