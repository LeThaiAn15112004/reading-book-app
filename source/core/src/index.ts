/**
 * @core — public API.
 *
 * Everything here is platform-agnostic: no `fs`, no SQLite driver, no DOM, no React, no
 * Electron. The host injects I/O through `createBookReaderSdk({ adapters })`.
 */

// Composition root
export {
  createBookReaderSdk,
  type BookReaderSdk,
  type BookReaderSdkConfig,
  type BookReaderSdkOptions,
} from './core/create-sdk.js'
export { SDK_VERSION } from './core/version.js'
export { SdkError, isSdkError, type SdkErrorCode } from './core/errors.js'
export type { SdkEventMap, SdkScope } from './core/events.js'
export type { EventListener, EventSource, Unsubscribe } from './core/event-bus.js'
export {
  bytesToHex,
  createConsoleLogger,
  detectHashAdapter,
  detectIdGenerator,
  detectScheduler,
  silentLogger,
  systemClock,
  uuidV4FromBytes,
} from './core/defaults.js'

// Ports (interfaces the host implements)
export type * from './ports/index.js'

// Domain — models + value objects (packages/domain)
export * from './domain/index.js'
export type * from './domain-ports/index.js'
export { NoOpAiProvider, NoOpExternalLibraryConnector } from './domain-ports/index.js'

// Pure logic
export * from './cfi/index.js'
export * from './annotations/colors.js'
export * from './annotations/history.js'
export * from './ink/index.js'
export * from './annotations/citation.js'
export {
  compareAnchors,
  sortByDocumentOrder,
  groupByChapter,
  filterMarkups,
  collectTags,
  findMarkupsOverlapping,
  findBookmarksAt,
  type MarkupFilter,
} from './annotations/query.js'
export {
  hydrateLocator,
  toNoteLocator,
  packLocator,
  chapterIndexOf,
  anchorFromLocator,
  unpackLocator,
  chapterAnchorLocation,
} from './annotations/locator.js'
export * from './epub/index.js'
export type { AsyncSqlDriver, SqlValue, Statement, SyncSqlDriver } from './db/driver.js'
export * as libraryCodec from './db/library/codec.js'
export * as libraryStatements from './db/library/statements.js'
export * as audioCodec from './db/audio/codec.js'
export * as audioStatements from './db/audio/statements.js'
export * as transcriptCodec from './db/transcript/codec.js'
export * as transcriptStatements from './db/transcript/statements.js'
export * as txtCodec from './db/txt/codec.js'
export * as txtStatements from './db/txt/statements.js'
export * as overlayCodec from './db/overlay/codec.js'
export * as overlayStatements from './db/overlay/statements.js'
export * as bookIndexCodec from './db/book-index/codec.js'
export * as bookIndexStatements from './db/book-index/statements.js'
export type {
  BookChunkRow,
  BookChunkValues,
  BookIndexState,
  BookIndexStateRow,
  BookIndexStatus,
  SkippedPart,
} from './db/book-index/codec.js'
export { assertMigrationOrder, planMigrations, splitSqlStatements } from './db/migrations.js'
export type { Migration, MigrationPlan } from './db/migrations.js'
export * from './persistence/index.js'
export * from './search/index.js'
export * from './text/index.js'
export * from './txt/index.js'
export * from './md/index.js'
export * from './pagination/index.js'
export * from './viewport/index.js'

// Use cases
export type {
  AnnotationService,
  BookmarkService,
  CreateBookmarkInput,
  CreateMarkupInput,
  MarkupPatch,
} from './services/annotation-service.js'
export type { BookUpdate, ImportFileInput, ImportOutcome, LibraryService } from './services/library-service.js'
export type { SessionService } from './services/session-service.js'
// Offline translation. The engine (Transformers.js on desktop) is injected via `loadEngine`;
// see `host-adapters/translation/` for the reference adapter.
export * from './services/translation/index.js'

// State
export { createStoreHook, type LoadStatus, type ReadonlyStore, type UseSyncExternalStore } from './stores/store-types.js'
export type { AnnotationsState } from './stores/annotations-store.js'
export { selectBookmarksAt, type BookmarksState, type ToggleBookmarkResult } from './stores/bookmarks-store.js'
export type { SessionState, SessionPrefs } from './stores/session-store.js'
export type { LibraryImportResult, LibraryState } from './stores/library-store.js'

// App-level (packages/shared) — models, utils, use cases with no host-specific globals.
// Cloud-sync (Dropbox/Google Drive/OneDrive) lives in `host-adapters/` instead: it uses
// `fetch`/`window`/`Buffer` directly, which the SDK core's `types: []` tsconfig forbids.
export * from './app-models/index.js'
export * from './services/index.js'
export * from './app-utils/index.js'
export * from './constants/index.js'
export * from './readers/index.js'
export * from './audio/index.js'
export * from './attachments/index.js'
export * from './transcription/index.js'
// Phone ads (spec 023): pure rules
export * from './ads/index.js'
// Readmate Premium (spec 025): pure rules
export * from './premium/index.js'

// Reference adapters
export {
  createInMemoryFileSystem,
  createInMemoryStorage,
  type InMemoryFileSystem,
  type InMemoryStorage,
} from './testing/in-memory.js'
export * from './typewriter/index.js'
export * from './annotation-transfer/index.js'
export * from './store-import/index.js'

// App interface language (spec 012)
export * from './i18n/index.js'
export * from './settings/index.js'
// Developer-only import / open step timing (spec 016)
export * from './perf/step-timing.js'
// Ranged ZIP reader (spec 016): an ArchiveReader that reads only the requested entries
export * from './zip/ranged-zip.js'
export * from './zip/zip-directory.js'
// Global error handling (spec 024): pure rules
export * from './errors/index.js'
