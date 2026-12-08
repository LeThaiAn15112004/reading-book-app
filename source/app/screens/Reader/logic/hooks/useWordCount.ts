import { useEffect } from 'react'
import { bookIndexApi } from '../../../../bridge'
import { useWordCountStore } from '../wordCount/wordCountStore'
import type { WordCountRange } from '../../../../bridge/wordCount'

type UseWordCountOptions = {
  bookId: string | undefined
  /** The Word Count dialog is open (Tools → Word Count). */
  open: boolean
  /** Spec 020-5: the current chapter ("this chapter"); null / absent = none. */
  range?: WordCountRange | null
}

/**
 * React-lifecycle adapter over `useWordCountStore` (state + IPC live there): syncs the open book
 * in, loads stats each time the dialog opens, resets per book, and resumes a load that was
 * waiting for the book's background chunking to finish — the same `bookIndex:status` broadcast
 * `useReaderSearch` listens to, since both features share the same `book_chunks` index.
 */
export function useWordCount({ bookId, open, range = null }: UseWordCountOptions) {
  const setContext = useWordCountStore((s) => s.setContext)
  const resetForNewBook = useWordCountStore((s) => s.resetForNewBook)
  const load = useWordCountStore((s) => s.load)
  const handleIndexStatus = useWordCountStore((s) => s.handleIndexStatus)
  const status = useWordCountStore((s) => s.status)
  const stats = useWordCountStore((s) => s.stats)
  const errorMessage = useWordCountStore((s) => s.errorMessage)
  const details = useWordCountStore((s) => s.details)
  const indexProgress = useWordCountStore((s) => s.indexProgress)
  const setRange = useWordCountStore((s) => s.setRange)

  useEffect(() => {
    setContext(bookId)
  }, [bookId, setContext])

  useEffect(() => {
    resetForNewBook()
  }, [bookId, resetForNewBook])

  // Set before the load below (same render) so the first request already carries the chapter.
  const rangeKey = range ? `${range.from}:${range.to}:${range.label}` : ''
  useEffect(() => {
    setRange(range)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value, not identity
  }, [rangeKey, setRange])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  useEffect(() => {
    return bookIndexApi.onStatus((update) => handleIndexStatus(update.bookId, update.state, update.progress))
  }, [handleIndexStatus])

  return { status, stats, errorMessage, details, indexProgress }
}
