import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { features } from '../../src/config/features.js'

/**
 * In-app purchases (spec 025). Decision 2026-12-11: ON by default — the first subscriptions are reviewed together with
 * an app version, and App Review must be able to open More → Premium and buy. Turning it off hides Premium and sells
 * nothing; it is no longer a release gate.
 */
const featuresPath = fileURLToPath(new URL('../../src/config/features.ts', import.meta.url))

describe('in-app purchases flag', () => {
  it('is declared in the feature flags', () => {
    expect(readFileSync(featuresPath, 'utf8')).toMatch(/inAppPurchasesEnabled\s*:/)
  })

  it('is ON by default', () => {
    expect(features.inAppPurchasesEnabled).toBe(true)
  })
})
