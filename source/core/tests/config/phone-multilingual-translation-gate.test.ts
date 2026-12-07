import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { defaultFeatures } from '../../src/config/features'

/**
 * Release gate for the multilingual translation model on the phone (spec 020-7 FR-018c, research R5).
 *
 * `features.phoneMultilingualTranslation` stays `false` in every COMMIT until the FR-018c device trial (quickstart T2:
 * NLLB vi → ja on the trial phone, translated and never closed for lack of memory) passes. Flipping it is a deliberate edit
 * of this file AND `config/features.ts` in the commit that records the trial's result. Same pattern as
 * `audiobook-transcription-gate.test.ts`. Only the phone reads the flag; the computer always offers every pair.
 */
const MESSAGE =
  'stays false until the FR-018c trial passes (specs/020-phone-reader-tools/020-7-translate/quickstart.md T2)'
const featuresPath = fileURLToPath(new URL('../../src/config/features.ts', import.meta.url))

function committedFeaturesSource(): string {
  try {
    return execFileSync('git', ['show', 'HEAD:source/core/src/config/features.ts'], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return readFileSync(featuresPath, 'utf8')
  }
}

describe('phone multilingual translation gate (020-7 FR-018c)', () => {
  it('is declared in the feature flags', () => {
    expect(readFileSync(featuresPath, 'utf8')).toMatch(/phoneMultilingualTranslation\s*:/)
  })

  it(`is false: it ${MESSAGE}`, () => {
    expect(defaultFeatures.phoneMultilingualTranslation, MESSAGE).toBe(false)
  })

  it('is never committed as true', () => {
    const source = committedFeaturesSource()
    expect(source, MESSAGE).not.toMatch(/phoneMultilingualTranslation:\s*true/)
  })
})
