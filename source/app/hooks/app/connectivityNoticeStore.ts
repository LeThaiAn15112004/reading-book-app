/**
 * Spec 021 (FR-015, research R10, data-model "Connectivity notice"): one short notice when the SHOWN connectivity
 * changes while URL / cloud imports are running or waiting — "Connection lost — 1 book will be added when you're back
 * online", then "Back online — adding 1 book". Nothing when no such import is affected; model downloads are never
 * counted (they explain themselves in their own panel).
 *
 * One notice at a time: the next change replaces it, and it clears itself after `NOTICE_DISMISS_MS` (or on Close).
 * The first state Main reports at launch is not a change. Module-level (zustand), started once from `App.tsx`.
 */
import { create } from 'zustand'
import { activityOf, noticeFor, type MessageRef } from '@core'
import { NOTICE_DISMISS_MS } from '@core/config'
import { useConnectivityStore } from './connectivityStore'
import { useImportQueueStore } from '../library/importQueueStore'

export type ConnectivityNotice = { id: number; message: MessageRef; at: number }

type ConnectivityNoticeState = {
  current: ConnectivityNotice | null
  dismiss: () => void
}

let timer: ReturnType<typeof setTimeout> | null = null
let nextId = 1

function clearTimer(): void {
  if (timer) clearTimeout(timer)
  timer = null
}

export const useConnectivityNoticeStore = create<ConnectivityNoticeState>()((set) => ({
  current: null,
  dismiss: () => {
    clearTimer()
    set({ current: null })
  },
}))

function show(message: MessageRef | null): void {
  clearTimer()
  if (!message) {
    useConnectivityNoticeStore.setState({ current: null })
    return
  }
  const notice: ConnectivityNotice = { id: nextId++, message, at: Date.now() }
  useConnectivityNoticeStore.setState({ current: notice })
  timer = setTimeout(() => {
    timer = null
    if (useConnectivityNoticeStore.getState().current?.id === notice.id) useConnectivityNoticeStore.setState({ current: null })
  }, NOTICE_DISMISS_MS)
}

let stop: (() => void) | null = null

/** Follows the shown connectivity for the whole app session. Returns the stop (tests / spikes). */
export function startConnectivityNotice(): () => void {
  stop?.()
  const unsubscribe = useConnectivityStore.subscribe((s, prev) => {
    // The launch seed (`known` turning true) is not a change, and an unchanged state is nothing to say.
    if (!prev.known || !s.known || s.state === prev.state) return
    const books = activityOf(useImportQueueStore.getState().queue).network
    show(noticeFor(s.state === 'offline' ? 'lost' : 'back', { books }))
  })
  stop = () => {
    unsubscribe()
    clearTimer()
    stop = null
  }
  return stop
}

/** Test / spike seam. */
export function resetConnectivityNoticeForTests(): void {
  stop?.()
  nextId = 1
  useConnectivityNoticeStore.setState({ current: null })
}
