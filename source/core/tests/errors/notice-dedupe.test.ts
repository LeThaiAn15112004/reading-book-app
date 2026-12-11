import { describe, expect, it } from 'vitest'
import { createNoticeDedupe } from '../../src/errors/notice-dedupe'
import type { CaughtError } from '../../src/errors/caught-error'

const err = (at: number, code = 'Error'): CaughtError => ({ layer: 'L2', place: 'library', code, userStarted: true, at })

describe('notice dedupe', () => {
  it('shows one notice for 20 identical errors within 10 s (SC-005)', () => {
    const d = createNoticeDedupe()
    let shown = 0
    for (let i = 0; i < 20; i++) if (d.shouldNotify(err(i * 400))) shown++
    expect(shown).toBe(1)
  })
  it('shows again after the window and for a different error', () => {
    const d = createNoticeDedupe()
    expect(d.shouldNotify(err(0))).toBe(true)
    expect(d.shouldNotify(err(100, 'TypeError'))).toBe(true)
    expect(d.shouldNotify(err(9_999))).toBe(false)
    expect(d.shouldNotify(err(10_000))).toBe(true)
  })
})
