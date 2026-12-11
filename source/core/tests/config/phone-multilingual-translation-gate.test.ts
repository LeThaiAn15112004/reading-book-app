import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { defaultFeatures } from '../../src/config/features'

/**
 * Release gate for the multilingual translation model on the phone (spec 020-7 FR-018c, research R5).
 *
 * The FR-018c device trial (quickstart T2: NLLB vi → ja on the trial phone, translated and never closed for lack of
 * memory) PASSED, so `features.phoneMultilingualTranslation` is now `true`. Turning it off again is a deliberate edit of
 * this file AND `config/features.ts`. Only the phone reads the flag; the computer always offers every pair.
 */
const MESSAGE = 'is true since the FR-018c trial passed (specs/020-phone-reader-tools/020-7-translate/quickstart.md T2)'
const featuresPath = fileURLToPath(new URL('../../src/config/features.ts', import.meta.url))

describe('phone multilingual translation gate (020-7 FR-018c)', () => {
  it('is declared in the feature flags', () => {
    expect(readFileSync(featuresPath, 'utf8')).toMatch(/phoneMultilingualTranslation\s*:/)
  })

  it(`is on: it ${MESSAGE}`, () => {
    expect(defaultFeatures.phoneMultilingualTranslation, MESSAGE).toBe(true)
  })
})
