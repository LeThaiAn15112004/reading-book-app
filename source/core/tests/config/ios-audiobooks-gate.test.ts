import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Release gate for audiobooks on iPhone (spec 027 FR-021).
 *
 * There is no physical iPhone for the device checks (clarification 2026-12-11): the lock screen, Control Center,
 * headphones, calls and a real device's memory are "not verified on hardware". Until they are, every COMMITTED
 * `iosAudiobooksEnabled` is `false`, so an iPhone release build offers no audiobook. Flipping it is a deliberate edit of
 * this file AND `src/config/features.ts` in one commit, with the physical-iPhone results in
 * specs/027-ios-audiobooks/device-results.md — that is the review point.
 *
 * Checked on the committed content (`git show HEAD:…`), as the other release gates; without git, the working copy.
 */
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

describe('iPhone audiobooks release gate', () => {
  it('is declared in the feature flags', () => {
    expect(readFileSync(featuresPath, 'utf8')).toMatch(/iosAudiobooksEnabled\s*:/)
  })

  it('is OFF in the committed defaults (not verified on a physical iPhone)', () => {
    const source = committedFeaturesSource()
    expect(source).not.toMatch(/iosAudiobooksEnabled:\s*true/)
    if (/iosAudiobooksEnabled/.test(source)) expect(source).toMatch(/^\s*iosAudiobooksEnabled:\s*false,/m)
  })
})
