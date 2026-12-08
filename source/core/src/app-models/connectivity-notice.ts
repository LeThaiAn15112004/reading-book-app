/**
 * Spec 021 (FR-015, research R10, data-model "Connectivity notice"): what to announce when the shown connectivity
 * changes. Only URL / cloud imports running or waiting are counted — a change with none affected shows nothing, and
 * model downloads are never counted (they explain themselves in their own panel).
 */
import type { MessageRef } from '../i18n/translate.js'

export type ConnectivityChange = 'lost' | 'back'

export function noticeFor(change: ConnectivityChange, affected: { books: number }): MessageRef | null {
  const count = Math.max(0, Math.floor(affected.books))
  if (count === 0) return null
  return change === 'lost'
    ? { key: 'network.notice.lost', params: { count } }
    : { key: 'network.notice.backShort', params: { count } }
}
