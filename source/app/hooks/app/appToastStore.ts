import { create } from 'zustand'
import type { MessageKey, Params } from '@core'

/**
 * Spec 020-7 (research R9): ONE app-wide message, shown on whatever screen the reader is on (both hosts). Used for
 * "{model} is ready" (FR-018f / FR-018i). A new message replaces the current one; each one hides after 4 s.
 *
 * `announceOnce(id, …)` shows a message at most once per id within `ONCE_WINDOW_MS`, so two listeners of the same event
 * (the reader's translation store and the app-wide model watcher) never announce it twice.
 */
export const APP_TOAST_MS = 4000
const ONCE_WINDOW_MS = 15_000

export type AppToastMessage = { id: number; key: MessageKey; params?: Params }

type AppToastState = {
  message: AppToastMessage | null
  show: (key: MessageKey, params?: Params) => void
  announceOnce: (id: string, key: MessageKey, params?: Params) => void
  dismiss: () => void
}

let timer: ReturnType<typeof setTimeout> | null = null
const announced = new Map<string, number>()

export const useAppToastStore = create<AppToastState>()((set, get) => ({
  message: null,
  show: (key, params) => {
    const id = (get().message?.id ?? 0) + 1
    set({ message: { id, key, params } })
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (get().message?.id === id) set({ message: null })
    }, APP_TOAST_MS)
  },
  announceOnce: (onceId, key, params) => {
    const now = Date.now()
    const last = announced.get(onceId)
    if (last !== undefined && now - last < ONCE_WINDOW_MS) return
    announced.set(onceId, now)
    get().show(key, params)
  },
  dismiss: () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    set({ message: null })
  },
}))
