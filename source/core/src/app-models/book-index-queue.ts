/**
 * The phone indexer's queue (spec 020-5, data-model "BookIndexQueue", research R8 / R9 / R10). Pure: the runner in
 * the WebView dispatches actions and asks `nextBookToIndex` what to do; storage (`next_part`, `attempts`) stays in
 * SQLite.
 *
 * - One book at a time, one part at a time.
 * - The book open in the reader goes first. It takes over only when the part in progress (of another book) is done;
 *   that book keeps its `next_part` and continues later.
 * - Then the book whose indexing already began, then the others by `importedAt`, newest first.
 * - `pause(reason)` lets the part in progress finish and starts no new one until every reason is resumed.
 * - A part started twice without being done (the app died during it) is skipped (`decision: 'skip'`).
 * - Removing a book takes it out of the queue; when it is running, `cancel` names it so the runner stops the job.
 */

export type BookIndexPriority = 'open' | 'normal'
export type BookIndexPauseReason = 'background' | 'memoryLow' | 'opening'

export interface BookIndexQueueItem {
  bookId: string
  /** `books.imported_at` as a number (ms); newest first. */
  importedAt: number
  priority: BookIndexPriority
}

export interface BookIndexRunningPart {
  bookId: string
  part: number
  /** How many times this part was started without being done (raised before it starts, R9). */
  attempts: number
  /** `skip` once the part was started twice without being done. */
  decision: 'run' | 'skip'
}

export interface BookIndexQueueState {
  items: readonly BookIndexQueueItem[]
  running?: BookIndexRunningPart
  /** The book whose indexing began and is not finished: it continues before older / newer imports. */
  current?: string
  paused: readonly BookIndexPauseReason[]
  /** Set by `remove` when the removed book was running: the runner cancels that job, then dispatches `cancelled`. */
  cancel?: string
  /** Attempts of the last part started per book, kept until that part is done (a retry raises them). */
  attempts: Readonly<Record<string, { part: number; attempts: number }>>
}

export type BookIndexQueueAction =
  | { type: 'enqueue'; bookId: string; importedAt: number }
  | { type: 'openBook'; bookId: string; importedAt: number }
  | { type: 'closeBook'; bookId: string }
  /** `attempts`: the value stored in SQLite after raising it, when the runner has it (survives a crash). */
  | { type: 'partStarted'; bookId: string; part: number; attempts?: number }
  | { type: 'partDone'; bookId: string; part: number; bookDone: boolean }
  | { type: 'partFailed'; bookId: string; part: number }
  | { type: 'pause'; reason: BookIndexPauseReason }
  | { type: 'resume'; reason: BookIndexPauseReason }
  | { type: 'remove'; bookId: string }
  | { type: 'cancelled'; bookId: string }

/** A part started this many times without being done is skipped (R9). */
export const BOOK_INDEX_MAX_ATTEMPTS = 2

export function createBookIndexQueue(): BookIndexQueueState {
  return { items: [], paused: [], attempts: {} }
}

function upsert(items: readonly BookIndexQueueItem[], item: BookIndexQueueItem): BookIndexQueueItem[] {
  const others = items.filter((i) => i.bookId !== item.bookId)
  return [...others, item]
}

function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record }
  delete next[key]
  return next
}

export function bookIndexQueueReducer(state: BookIndexQueueState, action: BookIndexQueueAction): BookIndexQueueState {
  switch (action.type) {
    case 'enqueue': {
      if (state.items.some((i) => i.bookId === action.bookId)) return state
      return { ...state, items: [...state.items, { bookId: action.bookId, importedAt: action.importedAt, priority: 'normal' }] }
    }
    case 'openBook': {
      const items = state.items.map((i) => (i.priority === 'open' ? { ...i, priority: 'normal' as const } : i))
      return { ...state, items: upsert(items, { bookId: action.bookId, importedAt: action.importedAt, priority: 'open' }) }
    }
    case 'closeBook':
      return {
        ...state,
        items: state.items.map((i) => (i.bookId === action.bookId && i.priority === 'open' ? { ...i, priority: 'normal' } : i)),
      }
    case 'partStarted': {
      const previous = state.attempts[action.bookId]
      const attempts = action.attempts ?? (previous && previous.part === action.part ? previous.attempts + 1 : 1)
      return {
        ...state,
        current: action.bookId,
        running: {
          bookId: action.bookId,
          part: action.part,
          attempts,
          decision: attempts >= BOOK_INDEX_MAX_ATTEMPTS ? 'skip' : 'run',
        },
        attempts: { ...state.attempts, [action.bookId]: { part: action.part, attempts } },
      }
    }
    case 'partDone': {
      if (state.running?.bookId !== action.bookId) return state
      const next: BookIndexQueueState = { ...state, attempts: withoutKey(state.attempts, action.bookId) }
      delete next.running
      if (action.bookDone) {
        next.items = state.items.filter((i) => i.bookId !== action.bookId)
        if (state.current === action.bookId) delete next.current
      }
      return next
    }
    case 'partFailed': {
      if (state.running?.bookId !== action.bookId) return state
      const next = { ...state }
      delete next.running
      return next
    }
    case 'pause':
      return state.paused.includes(action.reason) ? state : { ...state, paused: [...state.paused, action.reason] }
    case 'resume':
      return state.paused.includes(action.reason) ? { ...state, paused: state.paused.filter((r) => r !== action.reason) } : state
    case 'remove': {
      const next: BookIndexQueueState = {
        ...state,
        items: state.items.filter((i) => i.bookId !== action.bookId),
        attempts: withoutKey(state.attempts, action.bookId),
      }
      if (state.current === action.bookId) delete next.current
      if (state.running?.bookId === action.bookId) next.cancel = action.bookId
      return next
    }
    case 'cancelled': {
      if (state.cancel !== action.bookId) return state
      const next = { ...state }
      delete next.cancel
      if (next.running?.bookId === action.bookId) delete next.running
      return next
    }
  }
}

/**
 * The book whose next part should start now, or `null` (a part is running, the queue is paused or empty, or a
 * cancellation is pending).
 */
export function nextBookToIndex(state: BookIndexQueueState): string | null {
  if (state.running || state.cancel || state.paused.length > 0 || state.items.length === 0) return null
  const open = state.items.find((i) => i.priority === 'open')
  if (open) return open.bookId
  if (state.current && state.items.some((i) => i.bookId === state.current)) return state.current
  let newest = state.items[0]!
  for (const item of state.items) if (item.importedAt > newest.importedAt) newest = item
  return newest.bookId
}

/** The queue in the order its books would run (for progress lines and tests). */
export function bookIndexQueueOrder(state: BookIndexQueueState): string[] {
  const rank = (i: BookIndexQueueItem) => (i.priority === 'open' ? 0 : i.bookId === state.current ? 1 : 2)
  return [...state.items].sort((a, b) => rank(a) - rank(b) || b.importedAt - a.importedAt).map((i) => i.bookId)
}
