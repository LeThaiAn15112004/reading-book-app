/**
 * Spec 020-7 (FR-018d): the host's finger state (`touch` event) reaches the shared UI as the DOM event `readmate:touch`,
 * and the phone reader's selection watch counts a selection as finished only once the finger has lifted — Android's
 * long-press selection cancels the page's own pointer events, so only the host sees the lift.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { TOUCH_EVENT } from '../bridge/app'
import { createFakeHost, type FakeHost } from './fake-host'

let host: FakeHost
const saved = (globalThis as { window?: unknown }).window
afterEach(() => {
  host?.sql.db.close()
  host = undefined as unknown as FakeHost
  ;(globalThis as { window?: unknown }).window = saved
})

describe('host touch events', () => {
  it('turns touch { down } into readmate:touch { down }, ignoring malformed payloads', async () => {
    const target = new EventTarget()
    ;(globalThis as { window?: unknown }).window = target
    const seen: boolean[] = []
    target.addEventListener(TOUCH_EVENT, (event) => seen.push((event as CustomEvent<{ down: boolean }>).detail.down))
    host = await createFakeHost()
    host.emit('touch', { down: true })
    host.emit('touch', { down: 'yes' })
    host.emit('touch', null)
    host.emit('touch', { down: false })
    await host.settle()
    expect(seen).toEqual([true, false])
  })

  it('the selection watch sees the finger down until the host reports the lift', async () => {
    const target = new EventTarget()
    ;(globalThis as { window?: unknown }).window = target
    host = await createFakeHost()
    const { isHostFingerDown, onHostFingerLift } = await import('../../../screens/Reader/phone/components/useLiveSelection')
    expect(isHostFingerDown()).toBe(false)
    let lifted = 0
    onHostFingerLift(() => lifted++)
    host.emit('touch', { down: true })
    await host.settle()
    expect(isHostFingerDown()).toBe(true)
    expect(lifted).toBe(0)
    host.emit('touch', { down: false })
    await host.settle()
    expect(isHostFingerDown()).toBe(false)
    expect(lifted).toBe(1)
    // A listener runs once.
    host.emit('touch', { down: true })
    host.emit('touch', { down: false })
    await host.settle()
    expect(lifted).toBe(1)
  })
})
