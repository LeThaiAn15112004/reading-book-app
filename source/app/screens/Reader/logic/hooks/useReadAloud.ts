import { useEffect, useRef, type MutableRefObject } from 'react'
import type { ReadAloudSurfaceApi } from '../../../../components/reader/renderers/readAloud'
import { getT } from '../../../../i18n'
import { readAloudSupported, useReadAloudStore } from '../readAloud/readAloudStore'

type UseReadAloudOptions = {
  bookId: string | undefined
  /** The mounted renderer reads aloud (EPUB, PDF, TXT, Markdown). */
  readAloudAvailable: boolean
  /** The mounted renderer's api. */
  readAloudApiRef: MutableRefObject<ReadAloudSurfaceApi | null>
  /** TXT: the text being read; an edit while reading stops it (the queued sentences no longer match the text). */
  text?: string
  setToast: (message: string | null) => void
}

/**
 * React-lifecycle adapter over `useReadAloudStore` (all state + logic live there): syncs the
 * screen's context in, and stops reading when the book changes or the Reader unmounts.
 */
export function useReadAloud({ bookId, readAloudAvailable, readAloudApiRef, text, setToast }: UseReadAloudOptions) {
  const menuOpen = useReadAloudStore((s) => s.menuOpen)
  const status = useReadAloudStore((s) => s.status)
  const rate = useReadAloudStore((s) => s.rate)
  const volume = useReadAloudStore((s) => s.volume)
  const setContext = useReadAloudStore((s) => s.setContext)
  const openMenu = useReadAloudStore((s) => s.openMenu)
  const closeMenu = useReadAloudStore((s) => s.closeMenu)
  const readViewport = useReadAloudStore((s) => s.readViewport)
  const readFromPosition = useReadAloudStore((s) => s.readFromPosition)
  const togglePlayPause = useReadAloudStore((s) => s.togglePlayPause)
  const stop = useReadAloudStore((s) => s.stop)
  const setRate = useReadAloudStore((s) => s.setRate)
  const setVolume = useReadAloudStore((s) => s.setVolume)

  useEffect(() => {
    setContext({ readAloudAvailable, readAloudApiRef, setToast })
  }, [setContext, readAloudAvailable, readAloudApiRef, setToast])

  useEffect(() => {
    return () => {
      stop()
      closeMenu()
    }
  }, [bookId, stop, closeMenu])

  useEffect(() => {
    if (!readAloudAvailable) stop()
  }, [readAloudAvailable, stop])

  // Research R20: an edit of the TXT text while reading stops it, with a note.
  const textRef = useRef(text)
  useEffect(() => {
    if (textRef.current === text) return
    textRef.current = text
    if (useReadAloudStore.getState().status === 'idle') return
    stop()
    setToast(getT()('reader.tools.readAloud.textChanged'))
  }, [text, stop, setToast])

  return {
    menuOpen,
    status,
    rate,
    volume,
    active: menuOpen || status !== 'idle',
    available: readAloudAvailable && readAloudSupported,
    openMenu,
    closeMenu,
    readViewport,
    readFromPosition,
    togglePlayPause,
    stop,
    setRate,
    setVolume,
  }
}
