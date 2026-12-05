import { describe, expect, it } from 'vitest'
import {
  bookIndexQueueOrder,
  bookIndexQueueReducer as reduce,
  createBookIndexQueue,
  nextBookToIndex,
  type BookIndexQueueAction,
  type BookIndexQueueState,
} from '../../src/app-models/book-index-queue.js'

/** data-model "BookIndexQueue", research R8 / R9 / R10. */
const run = (state: BookIndexQueueState, ...actions: BookIndexQueueAction[]) => actions.reduce(reduce, state)

const three = () =>
  run(
    createBookIndexQueue(),
    { type: 'enqueue', bookId: 'old', importedAt: 1 },
    { type: 'enqueue', bookId: 'new', importedAt: 3 },
    { type: 'enqueue', bookId: 'mid', importedAt: 2 },
  )

describe('book index queue', () => {
  it('orders by importedAt, newest first', () => {
    const state = three()
    expect(bookIndexQueueOrder(state)).toEqual(['new', 'mid', 'old'])
    expect(nextBookToIndex(state)).toBe('new')
  })

  it('puts the open book first, taking over only when the running part is done', () => {
    let state = run(three(), { type: 'partStarted', bookId: 'new', part: 4 }, { type: 'openBook', bookId: 'old', importedAt: 1 })
    expect(nextBookToIndex(state)).toBeNull() // part 4 of "new" is still running
    expect(bookIndexQueueOrder(state)[0]).toBe('old')

    state = reduce(state, { type: 'partDone', bookId: 'new', part: 4, bookDone: false })
    expect(nextBookToIndex(state)).toBe('old')
    expect(state.items.some((i) => i.bookId === 'new')).toBe(true) // keeps its place; next_part stays in SQLite

    state = run(state, { type: 'partStarted', bookId: 'old', part: 0 }, { type: 'partDone', bookId: 'old', part: 0, bookDone: true })
    expect(nextBookToIndex(state)).toBe('new')
  })

  it('continues a book already begun before newer imports', () => {
    let state = run(three(), { type: 'partStarted', bookId: 'mid', part: 0 }, { type: 'partDone', bookId: 'mid', part: 0, bookDone: false })
    expect(nextBookToIndex(state)).toBe('mid')
    state = reduce(state, { type: 'enqueue', bookId: 'newest', importedAt: 9 })
    expect(nextBookToIndex(state)).toBe('mid')
  })

  it.each(['background', 'memoryLow', 'opening'] as const)('pause(%s) stops after the running part; resume continues', (reason) => {
    let state = run(three(), { type: 'partStarted', bookId: 'new', part: 0 }, { type: 'pause', reason })
    expect(state.running?.bookId).toBe('new') // the part in progress finishes
    state = reduce(state, { type: 'partDone', bookId: 'new', part: 0, bookDone: false })
    expect(nextBookToIndex(state)).toBeNull()
    state = reduce(state, { type: 'resume', reason })
    expect(nextBookToIndex(state)).toBe('new')
  })

  it('waits until every pause reason is resumed', () => {
    let state = run(three(), { type: 'pause', reason: 'background' }, { type: 'pause', reason: 'memoryLow' })
    state = reduce(state, { type: 'resume', reason: 'background' })
    expect(nextBookToIndex(state)).toBeNull()
    state = reduce(state, { type: 'resume', reason: 'memoryLow' })
    expect(nextBookToIndex(state)).toBe('new')
  })

  it('skips a part started twice without being done', () => {
    let state = reduce(three(), { type: 'partStarted', bookId: 'new', part: 2 })
    expect(state.running?.decision).toBe('run')
    state = run(state, { type: 'partFailed', bookId: 'new', part: 2 }, { type: 'partStarted', bookId: 'new', part: 2 })
    expect(state.running).toMatchObject({ part: 2, attempts: 2, decision: 'skip' })
  })

  it('skips at once when SQLite already holds the second attempt (after a crash)', () => {
    const state = reduce(three(), { type: 'partStarted', bookId: 'new', part: 2, attempts: 2 })
    expect(state.running?.decision).toBe('skip')
  })

  it('removes a book, cancelling its running job', () => {
    let state = run(three(), { type: 'partStarted', bookId: 'new', part: 0 }, { type: 'remove', bookId: 'new' })
    expect(state.items.map((i) => i.bookId)).not.toContain('new')
    expect(state.cancel).toBe('new')
    expect(nextBookToIndex(state)).toBeNull()
    state = reduce(state, { type: 'cancelled', bookId: 'new' })
    expect(state.running).toBeUndefined()
    expect(nextBookToIndex(state)).toBe('mid')
  })

  it('removes a waiting book without cancelling anything', () => {
    const state = reduce(three(), { type: 'remove', bookId: 'old' })
    expect(state.cancel).toBeUndefined()
    expect(bookIndexQueueOrder(state)).toEqual(['new', 'mid'])
  })
})
