/** What every bridge group is built from (spec 008, M4). One instance per page load. */
import type { BootValues } from '../host/protocol'
import type { SqlDriver } from '../db/sql-driver'
import type { MobileLibraryStore } from '../stores/library-store'
import type { MobileOverlayStore } from '../stores/overlay-store'
import type { BookContentSource } from './book-content'
import type { HostClient, WriteQueue } from './host-client'
import type { BookIndexer } from '../indexing/book-indexer'
import type { AudioCheckpointReconciler } from './audio-checkpoint'

/**
 * Spec 020-9: what a TXT book's commits are checked against, set by `txt.open` (the computer's Main keeps the same
 * per-book session). Dropped when the book is removed.
 */
export interface TxtSession {
  revision: number
  text: string
  /** The hash of the book's original file, written once into `txt_documents.source_sha256`. */
  sourceSha256?: string
}

export interface BridgeContext {
  client: HostClient
  boot: BootValues
  db: SqlDriver
  library: MobileLibraryStore
  overlay: MobileOverlayStore
  content: BookContentSource
  /** Every write goes through it (`contracts/mobile-bridge.md`, Rules). */
  writes: WriteQueue
  newId: () => string
  /** Spec 020-5: the WebView's book text indexer (import enqueues, removal cancels, the reader's `ensure`). */
  bookIndexer: BookIndexer
  /** Spec 020-9: open TXT sessions by book id (`bridge/txt.ts`). */
  txtSessions: Map<string, TxtSession>
  /** Spec 022 (T057): brings the native player's progress checkpoint into SQLite (absent in tests that do not need it). */
  audioCheckpoints?: AudioCheckpointReconciler
}

/** A non-blank trimmed string, or undefined. The renderer is not trusted with types, as on Desktop's Main. */
export function idOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
