import { describe, expect, it } from 'vitest'
import { adviceFor } from '../../src/errors/error-advice'

describe('error advice', () => {
  it('a page outside the Library: retry first, then back and Library', () => {
    expect(adviceFor({ size: 'page', pathname: '/settings/general', retryCount: 0, canGoBack: true }).actions).toEqual([
      'retry',
      'back',
      'library',
    ])
  })
  it('the Library never offers "Go to Library"; offers restart', () => {
    const a = adviceFor({ size: 'page', pathname: '/library', retryCount: 0, canGoBack: true })
    expect(a.actions).toEqual(['retry', 'restart'])
  })
  it('the Reader offers "Reopen the book"', () => {
    expect(adviceFor({ size: 'page', pathname: '/reader/b1', retryCount: 0, bookOpen: true }).actions).toEqual([
      'retry',
      'reopenBook',
      'library',
    ])
  })
  it('after 2 failed retries: no retry, the Library first, restart offered (FR-005)', () => {
    const a = adviceFor({ size: 'page', pathname: '/reader/b1', retryCount: 2, bookOpen: true, canGoBack: true })
    expect(a.retriesExhausted).toBe(true)
    expect(a.actions).toEqual(['library', 'reopenBook', 'back', 'restart'])
    expect(adviceFor({ size: 'page', pathname: '/library', retryCount: 2 }).actions).toEqual(['restart'])
  })
  it('inline: retry until exhausted', () => {
    expect(adviceFor({ size: 'inline', pathname: '/reader/b', retryCount: 1 }).actions).toEqual(['retry'])
    expect(adviceFor({ size: 'inline', pathname: '/reader/b', retryCount: 2 }).actions).toEqual([])
  })
})
