import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PHONE_TXT_EDIT_MAX_CHARS, TXT_EDIT_MAX_CHARS } from '../../src/txt/index'

/**
 * Gate for the phone's TXT edit limit (spec 020-9 FR-021b / SC-010a, research R7).
 *
 * The phone edits a TXT only up to `PHONE_TXT_EDIT_MAX_CHARS`: the largest length at which each keystroke shows within
 * 100 ms on the trial phone. Until device trial T1 is recorded in the quickstart's Results table the limit is 100 000.
 * Once T1 is recorded, the constant must equal the number written there — change both in the same commit.
 */
const DEFAULT_LIMIT = 100_000
const quickstartPath = fileURLToPath(
  new URL('../../../../specs/020-phone-reader-tools/020-9-txt-edit/quickstart.md', import.meta.url),
)

/** The T1 row's limit: `null` while it still reads `T1 (limit: ____ characters)`. */
function recordedLimit(): number | null {
  const row = readFileSync(quickstartPath, 'utf8')
    .split(/\r?\n/)
    .find((line) => /^\|\s*T1 \(limit:/.test(line))
  expect(row, 'quickstart.md § Results has no T1 row').toBeDefined()
  const value = /T1 \(limit:\s*([^)]*?)\s*characters\)/.exec(row!)?.[1] ?? ''
  if (/^_+$/.test(value)) return null
  const digits = value.replace(/[\s,._]/g, '')
  expect(digits, `T1 limit "${value}" is not a number`).toMatch(/^\d+$/)
  return Number(digits)
}

describe('phone TXT edit limit gate (020-9 FR-021b)', () => {
  it('is a positive integer, never above the computer’s limit', () => {
    expect(Number.isSafeInteger(PHONE_TXT_EDIT_MAX_CHARS)).toBe(true)
    expect(PHONE_TXT_EDIT_MAX_CHARS).toBeGreaterThan(0)
    expect(PHONE_TXT_EDIT_MAX_CHARS).toBeLessThanOrEqual(TXT_EDIT_MAX_CHARS)
  })

  it('leaves the computer’s limit at 400 000 (FR-017)', () => {
    expect(TXT_EDIT_MAX_CHARS).toBe(400_000)
  })

  it('equals 100 000 until trial T1 is recorded, then the recorded number', () => {
    const recorded = recordedLimit()
    expect(
      PHONE_TXT_EDIT_MAX_CHARS,
      recorded === null
        ? 'T1 is not recorded yet (specs/020-phone-reader-tools/020-9-txt-edit/quickstart.md): the limit stays 100 000'
        : 'PHONE_TXT_EDIT_MAX_CHARS must equal the T1 limit recorded in quickstart.md § Results',
    ).toBe(recorded ?? DEFAULT_LIMIT)
  })
})
