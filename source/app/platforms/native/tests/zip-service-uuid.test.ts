/**
 * Spec 026 (device run 2026-12-11): the host runs on Hermes, which has no `crypto.randomUUID` — `zip.stageArchive` crashed
 * on the emulator. `randomUuid` makes v4-format ids with `getRandomValues` when present, else Math.random.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { isUuid } from '../host/encoding'
import { randomUuid } from '../host/zip-service'

describe('host randomUuid', () => {
  const original = globalThis.crypto
  afterEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true })
  })

  it('makes distinct v4 UUIDs with and without a crypto object (Hermes)', () => {
    const withCrypto = new Set(Array.from({ length: 200 }, randomUuid))
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true })
    const withoutCrypto = new Set(Array.from({ length: 200 }, randomUuid))
    for (const id of [...withCrypto, ...withoutCrypto]) {
      expect(isUuid(id)).toBe(true)
      expect(id[14]).toBe('4')
    }
    expect(withCrypto.size).toBe(200)
    expect(withoutCrypto.size).toBe(200)
  })
})
