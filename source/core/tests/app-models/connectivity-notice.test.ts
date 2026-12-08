/** Spec 021 (FR-015, data-model "Connectivity notice"). */
import { describe, expect, it } from 'vitest'
import { noticeFor } from '../../src/app-models/connectivity-notice'

describe('noticeFor', () => {
  it('nothing to announce without URL / cloud imports', () => {
    expect(noticeFor('lost', { books: 0 })).toBeNull()
    expect(noticeFor('back', { books: 0 })).toBeNull()
  })

  it('names how many books are affected', () => {
    expect(noticeFor('lost', { books: 2 })).toEqual({ key: 'network.notice.lost', params: { count: 2 } })
    // The catalogue key is `backShort`: a short line (parts 1–2 only, FR-016 label form).
    expect(noticeFor('back', { books: 1 })).toEqual({ key: 'network.notice.backShort', params: { count: 1 } })
  })
})
