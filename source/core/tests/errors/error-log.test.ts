import { describe, expect, it } from 'vitest'
import { createErrorLog, formatErrorLogLine, parseErrorLogLines } from '../../src/errors/error-log'
import type { CaughtError } from '../../src/errors/caught-error'

const err = (at: number): CaughtError => ({ layer: 'L3', place: 'main', code: 'Error', userStarted: false, at })

describe('error log', () => {
  it('keeps at most 200, dropping the oldest', () => {
    const log = createErrorLog()
    for (let i = 0; i < 250; i++) log.add(err(i))
    expect(log.entries()).toHaveLength(200)
    expect(log.entries()[0]!.at).toBe(50)
  })
  it('round-trips JSON lines and skips broken ones', () => {
    const text = [formatErrorLogLine(err(1)), '{broken', '', formatErrorLogLine(err(2))].join('\n')
    expect(parseErrorLogLines(text).map((e) => e.at)).toEqual([1, 2])
  })
})
