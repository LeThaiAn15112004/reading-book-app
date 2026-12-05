import { describe, expect, it } from 'vitest'
import { audioSessionSummaryFromState, sessionSummaryFromState } from '../../src/db/library/codec'

/** Spec 022 T034 (research R13): the Library summary of a listened audiobook. */
describe('audioSessionSummaryFromState', () => {
  const progress = { positionSeconds: 3723.4, durationSeconds: 7446.8, playbackRate: 1.25, updatedAt: '2026-12-04T08:00:00.000Z' }

  it('derives lastReadAt, percent and a position label from audioProgress', () => {
    expect(audioSessionSummaryFromState({ audioProgress: progress, percent: 50, updatedAt: '2026-01-01T00:00:00.000Z' })).toEqual({
      lastReadLocation: '1:02:03',
      lastReadAt: '2026-12-04T08:00:00.000Z',
      progressPercent: 50,
    })
  })

  it('clamps the percent and leaves it out when missing', () => {
    expect(audioSessionSummaryFromState({ audioProgress: progress, percent: 140 })?.progressPercent).toBe(100)
    expect(audioSessionSummaryFromState({ audioProgress: progress })?.progressPercent).toBeUndefined()
  })

  it('is undefined without (valid) listening progress', () => {
    expect(audioSessionSummaryFromState({})).toBeUndefined()
    expect(audioSessionSummaryFromState({ audioProgress: { positionSeconds: 'x' } as never })).toBeUndefined()
  })

  it('the text summary is unchanged and ignores audio progress (Desktop mapping)', () => {
    expect(sessionSummaryFromState({ audioProgress: progress, percent: 50 })).toBeUndefined()
  })
})
