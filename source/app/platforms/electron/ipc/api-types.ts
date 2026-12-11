/** Narrow Desktop API exposed to the renderer via contextBridge (`window.api`). */

import type { CaughtError, QueueSnapshot, StepTiming, ZipImportPreview, ZipImportSelection } from '@core'

/** Spec 016: one developer step timing line (format, size, duration only — see core `perf/step-timing`). */
export type StepTimingDto = StepTiming
/** Spec 024: a caught error — where and a short code, never a message, path or user content. */
export type CaughtErrorDto = CaughtError

/**
 * Spec 016 (FR-006, contracts/import-ipc.md): what a "first page" cover is drawn from, without sending the whole book.
 * `text`: TXT / MD (≤ 4 000 chars from the first 64 KiB); `html`: an EPUB's first spine documents (the renderer takes
 * the text of the first one that has any, as before); `pdf`: page 1 is read by ranges with `readBookRange`.
 */
export type CoverSourceDto =
  | { ok: true; kind: 'text'; text: string }
  | { ok: true; kind: 'html'; documents: string[] }
  | { ok: true; kind: 'pdf'; sizeBytes: number }
  | { ok: false; errorCode: 'not_found' | 'missing_file' | 'path_denied' | 'read_failed' | 'nothing_to_render' }

/** Spec 016: `1 ≤ length ≤ 1 048 576`, `offset ≥ 0`, `offset + length ≤ size` (else `range`). */
export type BookRangeResultDto =
  | { ok: true; data: ArrayBuffer; sizeBytes: number }
  | { ok: false; errorCode: 'not_found' | 'missing_file' | 'path_denied' | 'range' | 'read_failed' }

/** Spec 016 (FR-006): the saved cover's URL, so the Library patches that one entry instead of reloading the list. */
export type SetGeneratedCoverResultDto = { ok: true; coverUrl: string } | { ok: false }

export type DocumentFormatDto =
  | 'epub'
  | 'pdf'
  | 'txt'
  | 'md'
  | 'mp3'
  | 'm4a'
  | 'm4b'
  | 'aac'
  | 'wav'
  | 'flac'
  | 'ogg'
  | 'opus'

export interface AppInfo {
  name: string
  version: string
  platform: NodeJS.Platform
  /** FR-017: a verified audio decoder ships for this OS + CPU architecture; false hides audiobook transcription. */
  transcriptionSupported: boolean
}

/**
 * Settings → Notifications: OS-level notification support from Electron's `Notification.isSupported()`.
 * Electron cannot read per-app OS settings (Windows Focus Assist / "notifications off for this app"),
 * so `supported: true` means the platform can show them, not that the user will see every one.
 */
export type NotificationSupportDto = { supported: boolean }

/** Settings → Notifications → Reading Reminders. `time` is local wall-clock `HH:MM` (24h). */
export type ReadingReminderPrefsDto = { enabled: boolean; time: string }

/**
 * Settings → Notifications, owned by Main (the reading-reminder worker runs there):
 * `enabled` is the master "Enable Notifications" switch; reminders only fire while it is on.
 */
export type NotificationPrefsDto = { enabled: boolean; reminder: ReadingReminderPrefsDto }

/** `ok: false` = the prefs file couldn't be written; `prefs` is then the unchanged current value. */
export type NotificationPrefsResult = { ok: boolean; prefs: NotificationPrefsDto }

/** Main → renderer when a reading-reminder notification is clicked: open this book in the Reader. */
export type ReminderOpenBookDto = { bookId: string; title: string }

/** Settings → Notifications → "Send test reminder". `blocked` = notifications are off / unsupported. */
export type TestReminderResult = { status: 'sent' | 'blocked' | 'failed' }

/**
 * Spec 010 (data-model §7): Start at Login of the Microsoft Store build is the package's startup task; its Windows
 * state. Only `enabled` / `disabled` can be changed by the app; the others belong to the user (Windows Settings →
 * Startup), a policy, or Windows (`managedByWindows`: the state could not be read).
 */
export type StartAtLoginState =
  | 'enabled'
  | 'disabled'
  | 'disabledByUser'
  | 'disabledByPolicy'
  | 'enabledByPolicy'
  | 'managedByWindows'

/**
 * Settings → Background / System Tray → Start at Login. The OS login-item list is the source of
 * truth (`app.getLoginItemSettings()`); `supported: false` on Linux, where Electron can't set it.
 * `state` is set by the Store build only; the direct build sends `{ supported, enabled }`.
 */
export type StartAtLoginDto = { supported: boolean; enabled: boolean; state?: StartAtLoginState }

/**
 * Settings → Background & System Tray. `runInBackground` (close button hides the window) only
 * applies while `showTray` is on — Main forces it off otherwise.
 */
export type BackgroundPrefsDto = { showTray: boolean; runInBackground: boolean }

/** `ok: false` = the prefs file couldn't be written; `prefs` is then the unchanged current value. */
export type BackgroundPrefsResult = { ok: boolean; prefs: BackgroundPrefsDto }

/** How this copy of the app is distributed (Electron `process.mas` / `process.windowsStore`). */
export type UpdateChannelDto = 'mac-app-store' | 'microsoft-store' | 'direct'

/**
 * Settings → Advanced → Updates result. `unavailable` = no update provider exists for this
 * channel yet (nothing was checked); `failed` = a provider exists but the check errored.
 */
export type UpdateCheckResultDto =
  | { status: 'up-to-date'; currentVersion: string; channel: UpdateChannelDto }
  | {
      status: 'update-available'
      currentVersion: string
      latestVersion?: string
      channel: UpdateChannelDto
    }
  | {
      status: 'unavailable'
      reason: 'no-provider'
      currentVersion: string
      channel: UpdateChannelDto
    }
  | { status: 'failed'; currentVersion: string; channel: UpdateChannelDto }

export interface GoogleOAuthClientConfigDto {
  clientType: 'installed' | 'web'
  clientId: string
  projectId?: string
  authUri?: string
  tokenUri?: string
  authProviderCertUrl?: string
  redirectUris: readonly string[]
  scopes: readonly string[]
  hasClientSecret: boolean
}

/** Shelf / nav reading status (user-marked completed; not derived from %). */
export type ReadingStatusDto = 'reading' | 'completed' | 'not-started'

/** Plain book metadata for IPC (not a domain class). */
export interface BookSummaryDto {
  id: string
  title: string
  format: DocumentFormatDto
  /** Renderer-safe cover URL (`rb-cover://…`); never an absolute filesystem path. */
  coverUrl?: string
  addedAt: string
  updatedAt: string
  /** Display author(s); optional until import metadata lands (G2). */
  author?: string
  /** Original filename for Library search (FR-08). */
  fileName?: string
  /** File size in bytes (Library card MB). */
  fileSizeBytes?: number
  /** Short blurb for Library list / Book info. */
  description?: string
  /** Genre / subject names (from books.genres_json). */
  genres?: string[]
  /** Page or spine-section count when known. */
  pageCount?: number
  /**
   * Last stored signature check; absent = not checked yet. May predate an edit of the file — call
   * `library.checkSignature` for a status that is guaranteed to match the file on disk.
   */
  signature?: BookSignatureDto
  isFavorite?: boolean
  readingStatus?: ReadingStatusDto
  /** Human-readable last-read location; when set, enables Continue Reading. */
  lastReadLocation?: string
  lastReadAt?: string
  /** Reading progress 0–100 stored by the Reader; set only with `lastReadLocation`. */
  progressPercent?: number
  noteCount?: number
  /** Cloud Sources provenance — set only for books downloaded from a linked provider. */
  sourceProvider?: CloudProviderDto
  externalId?: string
  /**
   * `managed`: an app-owned copy the app may delete. `referenced`: the user's own file, registered
   * by path — the app never deletes it, and it can go missing if the user moves it.
   */
  fileStorage: BookFileStorageDto
  /** Multi-chapter audiobook: number of chapter files (absent for every other book). */
  chapterCount?: number
  /** Spec 022: audiobook length in seconds, sent by the phone only (Desktop never sets it). */
  durationSeconds?: number
}

export type BookFileStorageDto = 'managed' | 'referenced'

/**
 * Digital-signature verification status of a book file (never a statement about annotations):
 * `unsigned` — no signature found · `valid` — signature intact (signer's certificate is NOT
 * checked against a trust store) · `invalid` — signature present but does not verify ·
 * `unsupported` — this format / signature type cannot be verified, so nothing is claimed.
 */
export type SignatureStatusDto = 'unsigned' | 'valid' | 'invalid' | 'unsupported'

export interface BookSignatureDto {
  status: SignatureStatusDto
  signerName?: string
  /** ISO-8601 signing time claimed by the signature. */
  signedAt?: string
  /** ISO-8601 time the verification ran. */
  checkedAt?: string
}

export interface CheckSignatureResult {
  ok: boolean
  signature?: BookSignatureDto
  errorCode?: OpenBookErrorCode
}

export interface OkResult {
  ok: boolean
}

/** Screen region for the Snapshot tool, in CSS px relative to the reader window's viewport
 *  (same coordinate space as `PointerEvent.clientX/clientY`) — never a filesystem path or image
 *  data, which never needs to cross into Main for this feature. */
export interface SnapshotRegionDto {
  x: number
  y: number
  width: number
  height: number
}

// ─── Cloud Sources ──────────────────────────────────────────────────────────

export type CloudProviderDto = 'google_drive' | 'dropbox' | 'onedrive'

/**
 * Spec 010 KL-1: why a Cloud Source is not offered. `coming_soon` = a packaged build (Google Drive, until a
 * token-exchange service exists); `not_configured` = development without that provider's OAuth client.
 */
export type CloudProviderUnavailableReasonDto = 'coming_soon' | 'not_configured'

/** Which Cloud Sources this build offers (`cloud:getProviderAvailability`). */
export type CloudProviderAvailabilityDto = Record<
  CloudProviderDto,
  { available: boolean; reason?: CloudProviderUnavailableReasonDto }
>

export interface CloudCatalogEntryDto {
  externalId: string
  sourceProvider: CloudProviderDto
  title: string
  authorNames?: string[]
  formatHint?: string
  downloadUrl?: string
  previewUrl?: string
  coverUrl?: string
  fileSizeBytes?: number
  publishedDate?: string
  description?: string
  mimeType?: string
}

/** One downloaded translation model on disk (`{userData}/models/<org>/<name>`). */
export interface TranslationModelDto {
  /** e.g. `Xenova/opus-mt-en-vi`. */
  id: string
  bytes: number
}

/** One downloaded speech model for audiobook transcription (`{userData}/transcription-models/<id>`). */
export interface SpeechModelDto {
  /** `whisper-tiny` | `whisper-base` | `whisper-small`. */
  id: string
  label: string
  bytes: number
}

/** Settings → Storage usage. Sizes in bytes; computed in Main. */
export interface StorageUsageDto {
  /** Managed-books folder, for display only (Open Folder goes through Main, not this string). */
  booksFolderPath: string
  /** App-owned book copies (URL / cloud downloads). Referenced books are not counted. */
  booksBytes: number
  /** browserCacheBytes + searchIndexBytes — what Clear Cache removes. */
  cacheBytes: number
  browserCacheBytes: number
  /** book_chunks + FTS5 inside the database; null when it could not be measured. */
  searchIndexBytes: number | null
  translationModelsBytes: number
  /** Downloaded speech (transcription) models. */
  speechModelsBytes: number
  /** Everything else in the app data folder (database, covers, settings…). */
  otherBytes: number
  totalBytes: number
  translationModels: TranslationModelDto[]
  speechModels: SpeechModelDto[]
}

export interface ClearCacheResult {
  ok: boolean
  errorCode?: 'busy' | 'failed'
  errorMessage?: string
}

export interface RemoveTranslationModelResult {
  ok: boolean
  errorCode?: 'busy' | 'not_found' | 'failed'
  errorMessage?: string
}

/** Same shape as removing a translation model: `busy` while a transcription is queued or running. */
export type RemoveSpeechModelResult = RemoveTranslationModelResult

export interface CloudConnectResult {
  ok: boolean
  errorMessage?: string
}

export interface CloudDownloadResult {
  ok: boolean
  bookId: string | null
  errorCode?: ImportErrorCode
  errorMessage?: string
  /** Spec 021: with `errorCode: 'offline'`, whether the download had started (counts as an attempt). */
  downloadStarted?: boolean
}

/** Streamed byte progress for one in-flight cloud download (main → renderer). */
export interface CloudDownloadProgressDto {
  externalId: string
  sourceProvider: CloudProviderDto
  receivedBytes: number
  /** Total size from the provider's Content-Length header, or null when unknown. */
  totalBytes: number | null
}

export interface UpdateBookMetadataInput {
  id: string
  title: string
  author?: string
  genres?: string[]
  description?: string
  pageCount?: number
}

export interface CollectionSummaryDto {
  id: string
  name: string
  description?: string
  bookIds: string[]
  createdAt: string
  updatedAt: string
}

/** `library:addBooksToCollection` (spec 015): one transaction; `added` in the order given. */
export interface AddBooksToCollectionResultDto {
  ok: boolean
  added: string[]
  /** Unknown id, repeated in the request, or already in the collection. */
  skipped: string[]
}

/** `library:removeBookFromCollection`: `sortOrder` of the removed link, so Undo can restore the position. */
export interface RemoveFromCollectionResultDto {
  ok: boolean
  sortOrder?: number
}

/** Stable codes for library.openBookContent failures (T3.4). */
export type OpenBookErrorCode =
  | 'not_found'
  | 'missing_file'
  | 'path_denied'
  | 'read_failed'
  /** Markdown file above `MD_MAX_FILE_BYTES`. */
  | 'too_large'
  /** Spec 017: a cloud-drive placeholder whose content is not downloaded yet (Desktop). */
  | 'not_available_offline'
  /** Spec 017: the file's size changed while it was read (Desktop); retryable — the retry reads the new version. */
  | 'file_changed'

/**
 * Book file bytes for the renderer. Never includes a filesystem path —
 * Main resolves and validates the registered `books.file_path` itself.
 */
export interface OpenBookContentResult {
  ok: boolean
  bookId: string
  format?: DocumentFormatDto
  /** Binary payload for engines (e.g. epubjs ArrayBuffer open). */
  data?: ArrayBuffer
  byteLength?: number
  errorCode?: OpenBookErrorCode
  /** Short user-facing message when ok is false. */
  errorMessage?: string
  /** Spec 017 (R3): the failure may pass (busy / interrupted read); the Reader retries it once by itself. */
  retryable?: boolean
}

/** Stable codes for library.relinkBook outcomes other than success. */
export type RelinkBookErrorCode =
  /** User closed the file dialog — not an error to surface. */
  | 'cancelled'
  | 'not_found'
  /** Chosen file isn't the book's format, or lives in the app's own data folder. */
  | 'wrong_file'
  /** Chosen file's SHA-256 differs from the one recorded for this book. */
  | 'hash_mismatch'
  | 'read_failed'

export interface RelinkBookResult {
  ok: boolean
  errorCode?: RelinkBookErrorCode
  /** Short user-facing message when ok is false and the user didn't cancel. */
  errorMessage?: string
}

/**
 * Stable codes for import failures (URL / cloud download, format, dedup, file access, persist).
 * Mirrors `ImportErrorCode` in book-reader-sdk; the Library UX (docs/ui-ux-flows.md §9) maps each
 * code to a toast, an inline error or a dialog.
 */
export type ImportErrorCode =
  | 'scheme'
  /** No bytes received for the idle-timeout window. Retryable. */
  | 'timeout'
  | 'too_large'
  /** Transport failure (DNS, reset, too many redirects, cloud API error). Retryable. */
  | 'network'
  | 'not_direct_file'
  | 'http_status'
  | 'unsupported_format'
  /** SHA-256 (or cloud provider + externalId) already in library (BR-03); bookId is the existing row. */
  | 'duplicate'
  /** File was read but its content/metadata could not be parsed. */
  | 'corrupted'
  /** OS refused to read the file (EACCES / EPERM). */
  | 'access_denied'
  /** File vanished between being picked and being read (ENOENT). */
  | 'missing_file'
  /** Picked file lives inside the app's own data folder. */
  | 'inside_app_data'
  /** An audiobook ZIP was picked: the renderer opens the ZIP import preview (`zipImport:inspectPicked`). */
  | 'audiobook_zip'
  /** Copying into the library sandbox or writing the database row failed. Retryable. */
  | 'save_failed'
  /** Cloud provider is not linked, or its token could not be refreshed. */
  | 'not_connected'
  /** User cancelled an in-flight download. */
  | 'cancelled'
  /** Spec 016: the file changed (size / modified time) or vanished while it was being imported. Retryable. */
  | 'file_changed'
  /** Spec 016: the phone app was stopped by the system while this import ran (shown after a relaunch). Retryable. */
  | 'interrupted'
  /** Spec 017 (US4): a cloud-drive placeholder ("online-only") that cannot be read now. Retryable once it is synced. */
  | 'not_available_offline'
  /** Spec 021: no internet connection (confirmed by the reachability check); a URL / cloud job waits for it. */
  | 'offline'
  /** Spec 021 (R2): this server did not answer although the internet works. Not retried by itself. */
  | 'server_unreachable'
  /** Spec 021: three started download attempts lost the connection. Retryable (Try again resets the count). */
  | 'connection_dropped'
  /** Spec 021: a restored cloud job whose provider is no longer linked. */
  | 'cloud_account_unlinked'

/** Main → renderer: which step a Library import is on (sent only after a file was picked). */
export interface ImportProgressDto {
  stage: 'downloading' | 'importing'
  /** Display name only (basename) — never a full path. */
  filename?: string
  /** Bytes received so far while downloading. */
  receivedBytes?: number
  /** Content-Length when known. */
  totalBytes?: number | null
  /** Spec 016: the queue job this event belongs to (absent for imports started outside the queue). */
  jobId?: string
  /** Spec 016: the current step; `stage` is kept for one release. */
  step?: ImportStepDto
  /** Spec 016: bytes done in the current step (read, copied or downloaded). */
  doneBytes?: number
}

/** Spec 016: one file of a multi-file pick. `pickId` is empty for `zip` / `unsupported` items (they are not run). */
export interface PickedItemDto {
  pickId: string
  /** File name only (user data, never translated). */
  name: string
  sizeBytes: number
  kind: 'book' | 'zip' | 'unsupported'
  format?: DocumentFormatDto
}

export type PickFilesResultDto =
  | { status: 'cancelled' }
  | { status: 'failed'; errorMessage: string }
  | { status: 'picked'; items: PickedItemDto[]; notAdded: number }

export type CancelImportJobResultDto = { ok: boolean; reason?: 'saving' | 'unknown' }

/** Spec 016: steps of one import job, in order (`downloading` for URL / cloud, `copying` on the phone). */
/** `verifying` is sent by the phone only (spec 022: an audiobook's native probe); Desktop never sends it. */
export type ImportStepDto = 'downloading' | 'copying' | 'checking' | 'verifying' | 'reading' | 'saving'

export interface ImportResult {
  ok: boolean
  bookId: string | null
  errorCode?: ImportErrorCode
  /** Short user-facing message when ok is false. */
  errorMessage?: string
  /** Spec 021: with `errorCode: 'offline'`, whether the download had started (counts as an attempt). */
  downloadStarted?: boolean
}

/** Clone-safe reading session for IPC (T4.3). Location is Location.toString() JSON. */
export interface ReadingSessionStateDto {
  bookId: string
  /** Machine-readable Location JSON when the session has a resumable location. */
  lastReadLocation?: string
  /** Human-readable label for Library / Continue Reading. */
  lastReadLabel?: string
  /** Scrubber map 0–100; not "% complete". */
  percent: number
  fontFamily?: string
  fontSize?: number
  fontWeight?: string
  lineHeight?: number
  textAlign?: string
  layoutMode?: string
  pageTurnMode?: string
  marginsEnabled?: boolean
  marginPreset?: string
  isLandscape?: boolean
  /** ISO timestamp — maps from DB `updated_at` / DTO `lastReadAt`. */
  updatedAt: string
}

/** A file embedded in a PDF (document-level or a page's FileAttachment annotation). No bytes, no path. */
export interface AttachmentDto {
  id: string
  name: string
  size: number | null
  description: string | null
  /** 1-based; null for document-level attachments. */
  page: number | null
  source: 'document' | 'page'
}

export type AttachmentErrorCodeDto =
  | 'invalid_request'
  | 'not_found'
  | 'attachment_not_found'
  | 'missing_file'
  | 'read_failed'
  | 'extract_failed'
  | 'empty'
  | 'too_large'
  | 'blocked'
  | 'write_failed'
  | 'access_denied'
  | 'open_failed'
  | 'busy'
  | 'canceled'

export interface AttachmentFailureDto {
  ok: false
  errorCode: AttachmentErrorCodeDto
  errorMessage: string
  fileName?: string
}

export type ListAttachmentsResult =
  | { ok: true; items: AttachmentDto[]; truncated: boolean }
  | AttachmentFailureDto

export type AttachmentActionResult = { ok: true; fileName: string } | AttachmentFailureDto

/** Why the book's PDF may not be written now (mirrors `WriteBlockReason`), or `changed`: another program saved it meanwhile. */
export type PdfAttachmentBlockReasonDto = 'managed_copy' | 'read_only' | 'encrypted' | 'unsupported_pdf' | 'signed' | 'changed'

/** attachments:create (specs/007-pdf-file-attachment contracts §1). The renderer never sends a path or a name. */
export interface CreatePdfAttachmentRequestDto {
  bookId: string
  /** 0-based page. */
  pageIndex: number
  /** The icon's top-left, normalised 0–1 on the displayed page. */
  point: { x: number; y: number }
}

export type CreatePdfAttachmentResultDto =
  | { ok: true; highlight: HighlightDto }
  | { ok: false; code: 'cancelled' }
  | { ok: false; code: 'blocked'; reason: PdfAttachmentBlockReasonDto; signerName?: string }
  | { ok: false; code: 'empty' | 'read_failed' | 'source_changed'; fileName?: string }
  | { ok: false; code: 'too_large'; sizeBytes: number; limitBytes: number; fileName?: string }
  | { ok: false; code: 'too_large_for_pdf'; sizeBytes: number; pdfSizeBytes: number; limitBytes: number; fileName?: string }
  | { ok: false; code: 'write_failed'; errno?: string }
  | { ok: false; code: 'verify_failed' | 'unsupported_pdf' | 'encrypted' | 'not_found' | 'invalid_request' | 'busy' }

/** attachments:change (contracts §2). Only Readmate-made attachments (`notes` rows of style kind `attachment`). */
export type ChangePdfAttachmentRequestDto =
  | { bookId: string; rowId: string; op: 'move'; rect: { x: number; y: number; width: number; height: number } }
  | { bookId: string; rowId: string; op: 'delete' }

export type ChangePdfAttachmentResultDto =
  | { ok: true; highlight?: HighlightDto }
  | { ok: false; code: 'blocked'; reason: PdfAttachmentBlockReasonDto; signerName?: string }
  | { ok: false; code: 'not_found' | 'not_editable' | 'verify_failed' | 'unsupported_pdf' | 'encrypted' | 'invalid_request' }
  | { ok: false; code: 'write_failed'; errno?: string }

/** A graphic object inside the PDF (validated shape: `parsePdfGraphicObject` in the SDK). */
export type PdfGraphicObjectDto = import('@core').PdfGraphicObject
export type PdfGraphicOpDto = import('@core').PdfGraphicOp
export type PdfGraphicFailureCodeDto = 'not_found' | 'not_allowed' | 'managed_copy' | 'read_only' | 'encrypted' | 'unsupported_pdf' | 'signed' | 'locked' | 'changed' | 'verify_failed' | 'failed'
export type ListPdfGraphicsResult = { ok: true; objects: PdfGraphicObjectDto[]; complete: boolean } | { ok: false; errorCode: PdfGraphicFailureCodeDto }
export type ApplyPdfGraphicResult = { ok: true; objects: PdfGraphicObjectDto[]; sha256: string } | { ok: false; errorCode: PdfGraphicFailureCodeDto; signerName?: string }

/** Listening progress of an audiobook (`reading_state_json.audioProgress`); seconds, not a Location. */
export interface AudioProgressDto {
  positionSeconds: number
  /** Present once the player has seen a finite duration. */
  durationSeconds?: number
  playbackRate: number
  /** How the timeline was shown (display only — the position is canonical). */
  scope?: 'book' | 'chapter'
  chapterId?: string
  /** Multi-chapter audiobooks: the track the position belongs to. Absent = the single-file meaning. */
  trackId?: string
  updatedAt: string
}

/** Input for overlay:saveAudioProgress. Main validates it and stamps `updatedAt` itself. */
export interface SaveAudioProgressInput {
  bookId: string
  positionSeconds: number
  durationSeconds?: number
  playbackRate: number
  scope?: 'book' | 'chapter'
  /** String sets it, null clears it, absent keeps what is stored. */
  chapterId?: string | null
  /** Multi-chapter audiobooks: the track being played (`positionSeconds` is then within that track). Main rejects it for single-file books and requires it for multi-chapter ones. */
  trackId?: string
}

/** A chapter exactly as the file declares it (seconds, unvalidated — the renderer validates against the duration). */
export interface AudioChapterDto {
  id?: string
  title?: string
  startSeconds: number
  endSeconds?: number
}

export interface AudioChaptersResult {
  ok: boolean
  chapters: AudioChapterDto[]
}

/** One track of a multi-chapter audiobook. Deliberately no file name, source path or file path. */
export interface AudioTrackDto {
  id: string
  title: string
  /** `null` when it could not be determined. */
  durationSeconds: number | null
}

export interface AudioTracksResult {
  ok: boolean
  tracks: AudioTrackDto[]
}

export interface AudioBookmarkDto {
  id: string
  label: string
  positionSeconds: number
  /** The user's own text; absent = a plain marker. */
  note?: string
  chapterId?: string
  chapterOffsetSeconds?: number
  createdAt: string
  /** Multi-track audiobook Notes only: the stable track id (`book_audio_chapters.id`); `positionSeconds` is then seconds inside that track. */
  trackId?: string
}

/** Input for overlay:saveSessionState — location and typography/layout are independent. */
export interface SaveReadingSessionStateInput {
  bookId: string
  lastReadLocation?: string
  lastReadLabel?: string
  percent?: number
  fontFamily?: string
  fontSize?: number
  fontWeight?: string
  lineHeight?: number
  textAlign?: string
  layoutMode?: string
  pageTurnMode?: string
  marginsEnabled?: boolean
  marginPreset?: string
  isLandscape?: boolean
  updatedAt?: string
}

/**
 * Clone-safe bookmark for IPC (FR-11). `locatorRef` is the jump target serialized the same way
 * `ReadingSessionStateDto.lastReadLocation` is — `Location.toString()` JSON, plus the
 * `chapterIndex` the reader was on when the bookmark was placed.
 */
export interface BookmarkDto {
  id: string
  bookId: string
  locatorRef: string
  label?: string
  excerpt?: string
  createdAt: string
}

/** Input for overlay:saveBookmark — omit `id` to insert, pass it to update that bookmark. */
export interface SaveBookmarkInput {
  bookId: string
  id?: string
  locatorRef: string
  label?: string
  excerpt?: string
  createdAt?: string
}

export interface DeleteBookmarkInput {
  bookId: string
  id: string
}

/**
 * Clone-safe highlight/underline for IPC. `locatorRef` is the jump target serialized the same
 * way `BookmarkDto.locatorRef` is (a range CFI, plus `chapterIndex`); `selectionTextRef` is the
 * JSON of the captured `{before?, highlight?, after?}` selection context, when present.
 */
export interface HighlightDto {
  id: string
  bookId: string
  locatorRef: string
  styleKind: import('@core').HighlightStyleKind
  colorHex: string
  note?: string
  tags: string[]
  selectionTextRef?: string
  /**
   * PDF text markup only: JSON `PdfAnnotation` — `{ pageIndex (0-based), rects: normalized 0–1 }`
   * (see `app-models/pdf-highlight.ts`). Absent on EPUB highlights.
   */
  pdfAnnotationRef?: string
  /**
   * TXT markup only: JSON `TxtAnnotation` — `{ startOffset, endOffset }` into the book's canonical
   * text (see `txt/txt-text.ts`). Absent on EPUB / PDF highlights.
   */
  txtAnnotationRef?: string
  /**
   * Markdown markup only: JSON `MdAnnotation` — `{ startSegment, startOffset, endSegment, endOffset, caret? }`
   * (see `md/md-annotations.ts`). Absent on every other format.
   */
  mdAnnotationRef?: string
  createdAt: string
  updatedAt: string
}

/** Input for overlay:saveHighlight — omit `id` to insert, pass it to update that highlight. */
export interface SaveHighlightInput {
  bookId: string
  id?: string
  locatorRef: string
  styleKind: import('@core').HighlightStyleKind
  colorHex: string
  note?: string
  tags?: string[]
  selectionTextRef?: string
  /**
   * PDF text markup only (JSON `PdfAnnotation`). Validated in Main: finite normalized rects, sane
   * page indices and sizes, and a `page-rect` `locatorRef` on the annotation's first page.
   */
  pdfAnnotationRef?: string
  /**
   * TXT markup only (JSON `TxtAnnotation`). TXT rows are written by `txt:commit`, in the same
   * transaction as the text revision they refer to — `overlay:saveHighlight` refuses them.
   */
  txtAnnotationRef?: string
  /**
   * Markdown markup only (JSON `MdAnnotation`). Validated in Main: whole non-negative indices, a start
   * before the end (equal for a caret), and a `text-offset` `locatorRef` (`blockId` `md`) at the start.
   */
  mdAnnotationRef?: string
  createdAt?: string
}

export interface DeleteHighlightInput {
  bookId: string
  id: string
}

/** One PDF freehand Ink stroke (a `notes` row of type `ink`). */
export interface InkDto {
  id: string
  bookId: string
  /** `page-rect` locator JSON on the stroke's page. */
  locatorRef: string
  colorHex: string
  /** 0–1. */
  opacity: number
  /** JSON `PdfInkStroke` (normalized points, width as a fraction of the page width). */
  pdfInkRef: string
  createdAt: string
  updatedAt: string
}

/** Input for overlay:saveInk — omit `id` to insert, pass it to update that stroke. Validated in Main. */
export interface SaveInkInput {
  bookId: string
  id?: string
  locatorRef: string
  colorHex: string
  opacity?: number
  pdfInkRef: string
  createdAt?: string
}

export interface DeleteInkInput {
  bookId: string
  id: string
}

/** Why an annotated-PDF export did not produce a file. */
export type ExportAnnotatedPdfErrorCode =
  | 'cancelled'
  | 'not_found'
  | 'encrypted'
  | 'signed_needs_confirmation'
  | 'unsupported_pdf'
  | 'verify_failed'
  | 'same_as_source'
  | 'source_changed'
  | 'no_space'
  | 'permission_denied'
  | 'busy'
  | 'write_failed'

/** Outcome of overlay:exportAnnotatedPdf. No paths: `fileName` is the chosen file's base name only. */
export interface ExportAnnotatedPdfResult {
  ok: boolean
  fileName?: string
  /** Annotations added / rewritten / removed / kept as they were in the source. */
  summary?: { added: number; replaced: number; removed: number; kept: number }
  /** Typewriter notes left out of the file because they cannot be drawn (see the note's "not in the file" reason); they stay in the app. */
  skippedTypewriter?: number
  errorCode?: ExportAnnotatedPdfErrorCode
  message?: string
  /** For `signed_needs_confirmation`: the source's signature verdict and signer. */
  signatureStatus?: string
  signerName?: string
}

/** A two-way conflict on one annotation (pdf_annotation_two_way_sync.md §5). */
export interface PdfAnnotationConflictDto {
  noteId: string
  kind: 'both-changed' | 'removed-in-file'
  /** The fields both sides changed differently (`both-changed`). */
  fields?: ('kind' | 'color' | 'text' | 'geometry')[]
}

/**
 * What happened to the PDF write a sync cycle needed (annotations are always written into the book's
 * own PDF; there is no switch). `written`; `locked` (another app holds the file, retried a bounded
 * number of times); `failed`; or why the file may not be written — nothing is written then and the
 * data stays pending in Readmate: `managed_copy` (an app-owned copy), `read_only`, `encrypted`,
 * `unsupported_pdf`, `signed` (needs the user's confirmation: `overlay:confirmSignedPdfWrite`).
 */
export type PdfWriteStatusDto =
  | 'written'
  | 'locked'
  | 'failed'
  | 'managed_copy'
  | 'read_only'
  | 'encrypted'
  | 'unsupported_pdf'
  | 'signed'

/** Where a Typewriter note stands in the PDF file (specs/005-typewriter-note, contracts §3). `in_file` = written. */
export interface TypewriterFileStatusDto {
  id: string
  code: 'in_file' | 'file_not_writable' | 'unsupported_characters' | 'font_unavailable' | 'does_not_fit'
  /** `unsupported_characters`: the characters no shipped font can draw. */
  characters?: string[]
}

/** overlay:resolvePdfAnnotationConflict */
export interface ResolvePdfAnnotationConflictResult {
  ok: boolean
  updated?: HighlightDto
  deletedId?: string
}

/** Outcome of overlay:watchPdfEmbeddedAnnotations (the sync itself is reported by the push event). */
export interface WatchPdfEmbeddedAnnotationsResult {
  ok: boolean
  /** `not_found`: unknown book, not a PDF, or its file can't be read right now. */
  errorCode?: 'not_found' | 'unavailable'
}

/**
 * Pushed (overlay:pdfEmbeddedAnnotationsChanged) after a sync of the watched PDF's embedded
 * annotations: on open, and after every settled change of the file that changed rows.
 */
/** A page-level file attachment made by another reader (specs/007-pdf-file-attachment contracts §3). */
export interface PdfPageAttachmentDto {
  /** `page-{page}-{ordinal}-{hash12}` — what attachments:open / saveAs take. */
  attachmentId: string
  /** 0-based page. */
  pageIndex: number
  /** Icon box normalised 0–1 to the displayed page. */
  rect: { x: number; y: number; width: number; height: number }
  /** Sanitised file name. */
  name: string
  /** Actual size of the content in the file; null when it holds none. */
  sizeBytes: number | null
  /** PDF.js id — hide its canvas appearance only when the event's file is the displayed one. */
  objectId: string
}

export interface PdfEmbeddedAnnotationsChangedDto {
  bookId: string
  reason: 'open' | 'file-change' | 'app-change'
  /** Rows created for annotations seen for the first time. */
  inserted: HighlightDto[]
  /** Imported rows rewritten (color, comment, position, size… changed in the file). */
  updated: HighlightDto[]
  /** Imported rows deleted because their annotation left the file (complete scans only). */
  deletedIds: string[]
  /**
   * PDF.js ids whose own appearance the reader should stop drawing — only for the open sync and
   * only when the scanned file is byte-identical to the one displayed; empty otherwise.
   */
  hiddenObjectIds: string[]
  /** The scan read every page (a precondition for deletions). */
  complete: boolean
  /** Two-way sync: conflicts detected by this cycle (both sides changed the same field differently). */
  conflicts: PdfAnnotationConflictDto[]
  /** The file write this cycle needed, when it needed one (see `PdfWriteStatusDto`). */
  writeStatus?: PdfWriteStatusDto
  /** For `writeStatus: 'signed'`: the signer, when known. */
  signerName?: string
  /** Typewriter notes this cycle tried to write, with the result for each (a note not listed was not touched). */
  typewriterStatus?: TypewriterFileStatusDto[]
  /** Diagnostics: ms from the first file event (null for the open sync) and of the scan. */
  /**
   * File attachments OTHER readers put on pages (Readmate's own arrive as rows): shown, opened and saved, never
   * edited (specs/007-pdf-file-attachment contracts §3). Present on every event; replaces the previous list.
   */
  pageAttachments?: PdfPageAttachmentDto[]
  timing: { totalMs: number; scanMs: number }
}

/** Outcome of asking Main to chunk a book's text for search (returns before the work finishes). */
export interface EnsureBookIndexResult {
  /**
   * ready = chunks already exist; indexing = a background worker is running (a
   * `BookIndexStatusDto` follows); unsupported = format has no text extractor yet; error = failed.
   */
  state: 'ready' | 'indexing' | 'unsupported' | 'error'
}

/** Main → renderer push while a book is being chunked in the background. */
export interface BookIndexStatusDto {
  bookId: string
  state: 'indexing' | 'done' | 'error'
  chunkCount?: number
  errorMessage?: string
  /** Spec 020-5: sent with `indexing` after each part is written or skipped. */
  progress?: { partsDone: number; partsTotal: number | null }
  /** Spec 020-5 (R11, phone only): indexing stopped after its part because memory runs low; it resumes later. */
  paused?: 'memoryLow'
}

/** Reading order (Foxit-style list) or FTS5 bm25 relevance of the containing chunk. */
export type BookSearchOrderDto = 'position' | 'relevance'

export interface BookSearchRequestDto {
  bookId: string
  /** Raw user input. Matched by the shared matcher; candidates from the FTS5 `trigram` index or an ordered scan. */
  query: string
  matchCase?: boolean
  matchDiacritics?: boolean
  wholeWords?: boolean
  order?: BookSearchOrderDto
  /** Paging over the ordered matches — the total count is always exact. */
  offset?: number
  limit?: number
  /**
   * Spec 020-5: continue an ordered scan answered in windows from this chunk index (`scan.next` of the previous
   * answer). Only the phone answers in windows; Desktop answers in one call.
   */
  scanFrom?: number
}

/** Spec 020-5: parts of a book that were not indexed (over the size limit, or failed twice), by unit. */
export interface SkippedPartsDto {
  count: number
  unit: 'page' | 'section'
}

export interface BookSearchMatchDto {
  /** 1-based rank in reading order ("occurrence 5 of 42"), whatever the requested order. */
  occurrence: number
  /** 1-based number of the first matched word within the whole book. */
  wordIndex: number
  chunkIndex: number
  /** EPUB spine index / 0-based PDF page (0 for single-flow formats) — from `location_start`. */
  chapterIndex: number
  /** 0-based rank of this match among the matches of its chapter. */
  chapterOccurrence: number
  /** Matches in that chapter, so the renderer can verify its own count before trusting the rank. */
  chapterMatchCount: number
  /** Short context around the match, pre-split so the UI can emphasise it without HTML. */
  snippet: { before: string; match: string; after: string }
  /** FTS5 bm25() of the containing chunk — lower is more relevant. */
  score: number
}

export type BookSearchResultDto =
  | {
      state: 'ok'
      totalMatches: number
      /** Words in the whole book (denominator for "word 1,250 of 98,400"). */
      totalWords: number
      offset: number
      matches: BookSearchMatchDto[]
      hasMore: boolean
      elapsedMs: number
      /**
       * Spec 020-5: the index is still being written (`building`) or its writing is paused because the phone runs low
       * on memory (`paused`); the matches come from the parts already done.
       */
      index?: { state: 'building' | 'paused'; partsDone: number; partsTotal: number | null }
      /** Spec 020-5: parts of the book that could not be searched. */
      notSearched?: SkippedPartsDto
      /**
       * Spec 020-5: a scan answered in windows — `matches` are the WINDOW's (all of them, `offset` 0, `hasMore` false);
       * `next` = the chunk index to continue from (`scanFrom`), null = the book was read to its end. Absent when the
       * answer covers the whole book.
       */
      scan?: { next: number | null }
    }
  /** The book isn't chunked yet; a background worker was started — retry after `bookIndex:status` done. */
  | { state: 'indexing' }
  /** No text extractor for this format yet (DOCX, DOC…). */
  | { state: 'unsupported' }
  /** Extraction ran but the book has no text at all (scanned / image-only PDF or EPUB). */
  | { state: 'noText' }
  | { state: 'error'; message: string }

/** Spec 020-5: words of one language. */
export interface WordCountLanguageDto {
  lang: string
  words: number
}

/** Spec 020-5: the chapter range the renderer counts (chapterIndex `from` … `to`, inclusive), with its label. */
export interface WordCountRangeDto {
  kind: 'chapter'
  from: number
  to: number
  label: string
}

/** Foxit-style Word Count statistics — see `word-count-service.ts` for how each is derived from
 *  the `book_chunks` index. */
export type WordCountStatsDto =
  | {
      state: 'ok'
      words: number
      charactersWithSpaces: number
      charactersNoSpaces: number
      /** Paragraph count — the stable, index-derived analog of "lines" for reflowable text. */
      lines: number
      nonAsianWords: number
      /** CJK ideographs / Kana / Hangul, counted per character (those scripts have no spaces). */
      asianCharacters: number
      /** Spec 020-5: the book's words per language (BCP 47 tag or `und-<Script>`), most words first. */
      byLanguage: WordCountLanguageDto[]
      /** Spec 020-5: the range the renderer asked for (the current chapter, or page). */
      chapter?: { label: string; words: number; byLanguage: WordCountLanguageDto[] }
      /** Spec 020-5: parts that could not be counted (`count` 0 when none). */
      notCounted: SkippedPartsDto
    }
  /**
   * The book isn't indexed yet; a background worker was started — retry after `bookIndex:status` done. Spec 020-5: the
   * parts written so far, when known.
   */
  | { state: 'indexing'; partsDone?: number; partsTotal?: number | null }
  /** No text extractor for this format yet (DOCX, DOC…). */
  | { state: 'unsupported' }
  /** Extraction ran but the book has no text at all (scanned / image-only PDF or EPUB). */
  | { state: 'noText' }
  | { state: 'error'; message: string }

/** Annotation import / export (specs/006-annotation-import-export/data-model.md "Results"). */
export type AnnotationTransferErrorCode =
  | 'not_found'
  | 'empty'
  | 'cancelled'
  | 'not_annotation_file'
  | 'damaged'
  | 'newer_version'
  | 'format_mismatch'
  | 'book_missing'
  | 'file_unavailable'
  | 'target_not_confirmed'
  | 'stale_preview'
  | 'write_failed'

export type AnnotationTransferFailure = { ok: false; errorCode: AnnotationTransferErrorCode; message?: string }

export type AnnotationExportResult = { ok: true; exported: number } | AnnotationTransferFailure

export interface AnnotationNotPlacedDto {
  type?: string
  quote?: string
  reason: string
}

export interface AnnotationImportPreviewDto {
  sessionId: string
  /** The book the file was exported from, as the file says. */
  fileBook: { title: string; author?: string; format: 'epub' | 'pdf' | 'txt' | 'md' }
  /** The book the import was started from (Reader menu), when any. */
  startedFrom?: { bookId: string; title: string }
  /** The proposed or chosen target; null while the file's book is missing and nothing was chosen. */
  target: { bookId: string; title: string; author?: string; matchedBy: 'sha256' | 'title' | 'chosen' } | null
  /** True until the user calls `setTarget`: the file's book differs from `startedFrom`, or is not in the library. */
  requiresChoice: boolean
  fileBookMissing?: { title: string; author?: string }
  toAdd: number
  present: number
  notPlaced: AnnotationNotPlacedDto[]
}

export type AnnotationImportPreviewResult = { ok: true; preview: AnnotationImportPreviewDto } | AnnotationTransferFailure

export type AnnotationImportResult = { ok: true; added: number; present: number; notPlaced: number } | AnnotationTransferFailure

export interface AnnotationTransferProgressDto {
  sessionId: string
  phase: 'reading' | 'planning' | 'committing'
  done: number
  total: number
}

/** Spec 012: App Language preference sent to Main (`app:setUiLanguage`). */
export type UiLanguagePreferenceDto = 'system' | 'vi' | 'en'

export type SetUiLanguageResultDto =
  | { ok: true; effective: 'vi' | 'en' }
  | { ok: false; code: 'INVALID_ARGUMENT' | 'WRITE_FAILED' }

/** Spec 018 (contracts/mini-player-ipc.md): what the floating window and the tray show. Plain data only. */
export type MiniPlayerStateDto = {
  bookId: string
  /** Book title. */
  title: string
  /** Current chapter / track title. */
  subtitle: string | null
  author: string | null
  /** The `rb-cover://` URL the renderer already has. */
  coverUrl: string | null
  playing: boolean
  status: 'ready' | 'switching' | 'trackFailed'
  /** Seconds in the shown span: the current track for multi-track books, else the whole file. */
  positionSeconds: number
  durationSeconds: number | null
  skipBackSeconds: number
  skipForwardSeconds: number
  canPrevious: boolean
  canNext: boolean
  theme: 'night' | 'sepia' | 'paper'
  uiLanguage: 'en' | 'vi'
}

export type MiniPlayerCommandDto =
  | { type: 'toggle' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'skipBack' }
  | { type: 'skipForward' }
  | { type: 'previous' }
  | { type: 'next' }
  | { type: 'seek'; positionSeconds: number }
  | { type: 'retryTrack' }
  | { type: 'openPlayer' }
  | { type: 'endSession' }

export type MiniPlayerPrefsDto = {
  /** Open the floating window by itself when the main window is minimised or hidden (default on). */
  autoOpen: boolean
}

export type MiniPlayerOpenResult = { ok: true } | { ok: false; code: 'no_session' }

/** The floating window's own preload API (`window.miniPlayerWindow`); it has no `window.api`. */
export interface MiniPlayerWindowApi {
  onState(handler: (state: MiniPlayerStateDto | null) => void): () => void
  command(command: MiniPlayerCommandDto): void
  returnToApp(): void
  close(): void
  minimize(): void
}

/** Spec 021 (contracts/connectivity-ipc.md): the SHOWN connectivity state, as Main sends it. */
export type ConnectivityDto = {
  state: 'online' | 'offline'
  reason: 'os-signal' | 'network-failure' | null
  /** When the shown state last changed (ms since the epoch). */
  since: number
}

/** The failure kinds the renderer may report (the cloud file list); anything else is refused. */
export type ConnectivityFailureKindDto = 'no-response' | 'connection-lost' | 'unreachable'

/**
 * Answer to `connectivity:reportFailure`: what the reachability check found (FR-005). `offline`: nothing is reachable —
 * the app now shows itself offline. `server_unreachable`: the internet works, only that server did not answer — the
 * caller says so itself. No `verdict` when the report was refused or the check could not finish.
 */
export type ConnectivityReportResultDto = { ok: boolean; verdict?: 'offline' | 'server_unreachable' }

/** Spec 025 (contracts/purchase-port.md): the purchase DTOs — the same plain shapes as the phone host service. */
export type {
  HostBuyResult as PurchaseResultDto,
  HostOffer as PurchaseOfferDto,
  HostPurchaseEvidence as PurchaseEvidenceDto,
} from '../../native/host/purchases-types'

export interface DesktopApi {
  /**
   * Spec 025: in-app purchases owned by Main (Mac App Store helper; Microsoft Store later). Optional: absent on builds
   * that sell nowhere and in the mini-player window; the shared UI then treats purchases as unavailable.
   */
  purchases?: {
    store(): Promise<'apple' | 'microsoft' | null>
    status(productIds: string[]): Promise<import('../../native/host/purchases-types').HostPurchaseEvidence>
    offers(productIds: string[]): Promise<
      { ok: true; offers: import('../../native/host/purchases-types').HostOffer[] } | { ok: false; code: 'UNAVAILABLE' | 'STORE_ERROR' }
    >
    buy(productIds: string[], productId: string): Promise<import('../../native/host/purchases-types').HostBuyResult>
    restore(productIds: string[]): Promise<import('../../native/host/purchases-types').HostBuyResult>
    manage(): Promise<{ ok: boolean }>
    /** Subscribes to `purchases:changed`; returns the unsubscribe. */
    onChanged(handler: () => void): () => void
  }
  /**
   * Spec 021: the connectivity state owned by Main. Optional: the phone has none (research R13), and the shared UI
   * treats a missing group as online.
   */
  connectivity?: {
    get(): Promise<ConnectivityDto>
    /** Subscribes to `connectivity:changed`; returns the unsubscribe. */
    onChanged(handler: (dto: ConnectivityDto) => void): () => void
    reportFailure(kind: ConnectivityFailureKindDto): Promise<ConnectivityReportResultDto>
  }
  /**
   * Spec 016 (FR-013b): the phone keeps its unfinished import jobs across launches. Spec 021 (FR-013): Desktop has
   * it too, for its URL / cloud jobs only (`importQueue:load` / `save`). Optional: the mini-player window has none.
   */
  importQueue?: {
    load(): Promise<QueueSnapshot | null>
    save(snapshot: QueueSnapshot): Promise<OkResult>
  }
  ping(): Promise<'pong'>
  getAppInfo(): Promise<AppInfo>
  /** Sanitized Google OAuth client config loaded from local client_secret_*.json. */
  getGoogleOAuthConfig(): Promise<GoogleOAuthClientConfigDto | null>
  /** Update Windows/Linux caption button colors to match app theme. */
  setChromeTheme(theme: 'night' | 'sepia' | 'paper' | string): Promise<OkResult>
  /** Spec 012: tell Main the App Language preference (it keeps a mirror in `{userData}/ui-language.json`). */
  setUiLanguage(preference: UiLanguagePreferenceDto): Promise<SetUiLanguageResultDto>
  /** Whether the app window is currently fullscreen. */
  getFullscreen(): Promise<boolean>
  /** Enter or leave OS-level window fullscreen. */
  setFullscreen(value: boolean): Promise<{ ok: boolean; fullscreen: boolean }>
  /** Toggle OS-level window fullscreen. */
  toggleFullscreen(): Promise<{ ok: boolean; fullscreen: boolean }>
  /**
   * Subscribe to fullscreen enter/leave (F11, Esc, button, or OS chrome).
   * Returns unsubscribe.
   */
  onFullscreenChanged(handler: (fullscreen: boolean) => void): () => void
  /**
   * Subscribe to Main's pre-close flush request (T4.2).
   * Handler should await session flush; preload acks when the promise settles.
   * Returns unsubscribe.
   */
  onRequestFlushSession(handler: () => void | Promise<void>): () => void
  /** Crops `region` from the reader window (via `webContents.capturePage`) and copies the result
   *  to the OS clipboard as an image — the Snapshot tool. Works uniformly across formats since it
   *  captures composited pixels, not the underlying DOM/canvas. */
  captureSnapshot(region: SnapshotRegionDto): Promise<OkResult>
  /** Opens an http(s) / mailto link from a document in the OS default handler. Main re-validates
   *  the URL; anything else is refused (`ok: false`). */
  openExternalLink(url: string): Promise<OkResult>
  /** Spec 016: whether developer step timing is on (Desktop: `READMATE_TIMING=1`; phone: dev build + `readmate.devTiming`). */
  getTimingEnabled(): Promise<boolean>
  /** Spec 016: records one renderer step timing line; `ok: false` when timing is off or the line is invalid. */
  recordTiming(line: StepTimingDto): Promise<OkResult>
  /** Spec 016 (FR-015): the book being opened (first page not drawn yet), or null; background work waits for it. */
  setReaderOpening(input: { bookId: string | null }): Promise<OkResult>
  /** Spec 024: records one caught error in the local log (never sent anywhere); `ok: false` when the input is invalid. */
  reportError(error: CaughtErrorDto): Promise<OkResult>
  /** Spec 024 (FR-021): save the reading session, then restart the app. */
  relaunch(): Promise<OkResult>
  library: {
    listBooks(): Promise<BookSummaryDto[]>
    getBook(id: string): Promise<BookSummaryDto | null>
    openBookContent(id: string): Promise<OpenBookContentResult>
    /** After user opens Reader — book appears on Reading shelf. */
    markAsReading(id: string): Promise<OkResult>
    markAsCompleted(id: string): Promise<OkResult>
    /** "Read again" (spec 013): status reading, the `Started` label and 0 %; notes and other reading-state keys kept. */
    restartBook(id: string): Promise<OkResult>
    setFavorite(id: string, value: boolean): Promise<OkResult>
    /** Store a PNG rendered by the renderer as the cover; refused when the book already has one. */
    setGeneratedCover(id: string, png: ArrayBuffer): Promise<SetGeneratedCoverResultDto>
    /** Spec 016 (FR-006): what the book's "first page" cover is drawn from (never the whole book). */
    getCoverSource(id: string): Promise<CoverSourceDto>
    /** Spec 016 (FR-006): bytes of a library book's validated file, ≤ 1 MiB per call (PDF page 1 by ranges). */
    readBookRange(input: { bookId: string; offset: number; length: number }): Promise<BookRangeResultDto>
    updateMetadata(input: UpdateBookMetadataInput): Promise<OkResult>
    showInFolder(id: string): Promise<OkResult>
    copyFilePath(id: string): Promise<OkResult>
    /** Remove the database record; the book file (sandbox copy or the user's own) is kept. */
    removeBook(id: string): Promise<OkResult>
    /**
     * Remove the database record and the app-owned sandbox copy. Refused (`ok: false`) for
     * `referenced` books: the user's own file is never deleted by the app.
     */
    deleteBookFile(id: string): Promise<OkResult>
    /** Multi-chapter audiobook: delete its chapter folder, rows and cover (the original ZIP is never touched). `ok: false` keeps the record. */
    removeAudiobook(id: string): Promise<OkResult>
    /**
     * "Locate file": Main opens a file dialog, and re-attaches the book to the chosen file only if
     * its SHA-256 matches the one recorded for `id`. Annotations, progress and search data are keyed
     * by book id, so they carry over untouched.
     */
    relinkBook(id: string): Promise<RelinkBookResult>
    /**
     * Digital-signature status of the book file. Main re-hashes the file and re-verifies whenever
     * it differs from what the stored result was computed for. Verification only — the app cannot
     * sign documents.
     */
    checkSignature(id: string): Promise<CheckSignatureResult>
    listCollections(): Promise<CollectionSummaryDto[]>
    createCollection(input: {
      name: string
      description?: string
    }): Promise<CollectionSummaryDto>
    updateCollection(
      id: string,
      input: { name: string; description?: string },
    ): Promise<CollectionSummaryDto | null>
    deleteCollection(id: string): Promise<OkResult>
    /** `sortOrder` (spec 015 Undo): an integer 0…2^31-1 to insert at that position; omitted = at the end. */
    addBookToCollection(collectionId: string, bookId: string, sortOrder?: number): Promise<OkResult>
    /** Several books at the end of the collection, in the order given, in one transaction (1–2 000 ids). */
    addBooksToCollection(collectionId: string, bookIds: string[]): Promise<AddBooksToCollectionResultDto>
    removeBookFromCollection(
      collectionId: string,
      bookId: string,
    ): Promise<RemoveFromCollectionResultDto>
  }
  import: {
    fromFile(): Promise<ImportResult>
    fromUrl(url: string): Promise<ImportResult>
    /** Cancel the in-flight URL download (no-op when none). */
    cancel(): Promise<OkResult>
    /** Subscribe to step / byte progress of the running import. Returns unsubscribe. */
    onProgress(handler: (progress: ImportProgressDto) => void): () => void
    /** Spec 016: multi-file pick (≤ 50 per pick, `notAdded` beyond); never a path. */
    pickFiles(): Promise<PickFilesResultDto>
    /** Spec 016: import one picked file as queue job `jobId`; progress events carry the job id. */
    runJob(input: { jobId: string; pickId: string }): Promise<ImportResult>
    /** Spec 016: cancel the running queue job; refused (`saving`) while it saves. */
    cancelJob(input: { jobId: string }): Promise<CancelImportJobResultDto>
    /** Spec 017 (US4): forget picks of waiting jobs that were cancelled / dismissed / cleared (unknown ids ignored). */
    releasePicks(input: { pickIds: string[] }): Promise<{ ok: true; released: number }>
    /**
     * Spec 016: running / waiting counts for the quit confirmation (Desktop; the phone ignores it). Spec 021: `network`
     * = how many of them are URL / cloud imports (kept, not cancelled, on Quit).
     */
    reportActivity(input: { running: number; waiting: number; network?: number }): Promise<OkResult>
    /** Spec 016: Main asks the renderer to cancel every import before a confirmed quit. Returns unsubscribe. */
    onCancelAll(handler: () => void): () => void
  }
  graphics: {
    /** Graphic objects inside a PDF book (read-only scan; descriptors only). */
    list(bookId: string): Promise<ListPdfGraphicsResult>
    /** One edit (resize / colour / delete) written into the PDF; the renderer sends ids + a validated op, never bytes or paths. */
    apply(input: { bookId: string; objectId: string; op: PdfGraphicOpDto }): Promise<ApplyPdfGraphicResult>
  }
  attachments: {
    /** Embedded files of a PDF book; read lazily, when the Attachment panel opens. */
    list(bookId: string): Promise<ListAttachmentsResult>
    /** Extract in Main, apply the security policy, open with the OS default app. Renderer sends ids only. */
    open(input: { bookId: string; attachmentId: string }): Promise<AttachmentActionResult>
    /** Separate, explicit Save As (Main-owned dialog) — the way out for a file the policy will not open. */
    saveAs(input: { bookId: string; attachmentId: string }): Promise<AttachmentActionResult>
    /** Place a file on a PDF page: write check → Main-owned file picker → embed → verify (specs/007). */
    create(input: CreatePdfAttachmentRequestDto): Promise<CreatePdfAttachmentResultDto>
    /** Move or delete a Readmate-made page attachment in the PDF (specs/007). */
    change(input: ChangePdfAttachmentRequestDto): Promise<ChangePdfAttachmentResultDto>
  }
  annotationTransfer: {
    /** Number of annotations of a book that Export would write (0 for audiobooks and unknown ids). */
    count(bookId: string): Promise<{ count: number }>
    /** Save the restorable `.readmate-notes.json` (native save dialog in Main). */
    exportRestore(bookId: string): Promise<AnnotationExportResult>
    /** Save the readable Markdown copy (native save dialog in Main). */
    exportReadable(bookId: string): Promise<AnnotationExportResult>
    /** Native open dialog + validation + preview; `bookId` = the book the import was started from. */
    pickFile(input: { bookId?: string }): Promise<AnnotationImportPreviewResult>
    /** The user's explicit choice of target; clears `requiresChoice`. */
    setTarget(sessionId: string, bookId: string): Promise<AnnotationImportPreviewResult>
    /** Re-validates inside the write transaction; `stale_preview` when the book or its annotations changed. */
    confirm(sessionId: string): Promise<AnnotationImportResult>
    discard(sessionId: string): Promise<OkResult>
    cancel(sessionId: string): Promise<OkResult>
    onProgress(handler: (progress: AnnotationTransferProgressDto) => void): () => void
  }
  zipImport: {
    /** Native ZIP picker + inspection in Main. `cancelled` = picker dismissed. */
    pick(): Promise<ZipImportPickResult>
    /** Inspect the ZIP the user just chose in the ordinary "Add file" dialog (Main holds its path; nothing is passed in). */
    inspectPicked(): Promise<ZipImportPickResult>
    /** Data-URL preview of one cover candidate (null when too large / not previewable). */
    coverPreview(input: { sessionId: string; entryId: string }): Promise<ZipImportCoverResult>
    /** Re-validates the selection in Main and hands it to the import stage. */
    confirm(input: { sessionId: string; selection: ZipImportSelection }): Promise<ZipImportConfirmResult>
    /** Drop the preview session (cancel). */
    discard(sessionId: string): Promise<OkResult>
    /** Abort a running inspection. */
    cancelInspect(): Promise<OkResult>
    /** Abort a running import (until the database write). */
    cancelImport(): Promise<OkResult>
    /** Chapters written so far while an import runs. Returns unsubscribe. */
    onProgress(handler: (progress: ZipImportProgressDto) => void): () => void
    /** Fires once a ZIP is picked and inspection starts. Returns unsubscribe. */
    onInspecting(handler: (info: { archiveName: string }) => void): () => void
    /**
     * Spec 026 (phone only; Desktop has none): imports the system stopped before they finished, cleaned up at start.
     * Answered once (then 0).
     */
    interruptedImports?(): Promise<number>
  }
  audio: {
    /** Chapters the file declares (`[]` for none / unreadable). Never guessed. */
    getChapters(bookId: string): Promise<AudioChaptersResult>
    /** The tracks of a multi-chapter audiobook in playback order; `[]` for a single-file book. */
    getTracks(bookId: string): Promise<AudioTracksResult>
    getBookmarks(bookId: string): Promise<AudioBookmarkDto[]>
    /** Replaces the whole list; `ok: false` for a non-audio book or bad input. */
    saveBookmarks(input: { bookId: string; bookmarks: AudioBookmarkDto[] }): Promise<OkResult>
  }
  overlay: {
    getSessionState(bookId: string): Promise<ReadingSessionStateDto | null>
    saveSessionState(input: SaveReadingSessionStateInput): Promise<OkResult>
    /** Audiobook position / rate. Null for a book that is not an audiobook or has none saved. */
    getAudioProgress(bookId: string): Promise<AudioProgressDto | null>
    /** Merges `audioProgress` into the reading state; `ok: false` for a non-audio book or bad input. */
    saveAudioProgress(input: SaveAudioProgressInput): Promise<OkResult>
    listBookmarks(bookId: string): Promise<BookmarkDto[]>
    /** Resolves to null when the input is rejected (bad book id or unparsable locator). */
    saveBookmark(input: SaveBookmarkInput): Promise<BookmarkDto | null>
    deleteBookmark(input: DeleteBookmarkInput): Promise<OkResult>
    listHighlights(bookId: string): Promise<HighlightDto[]>
    /** Resolves to null when the input is rejected (bad book id or unparsable locator). */
    saveHighlight(input: SaveHighlightInput): Promise<HighlightDto | null>
    deleteHighlight(input: DeleteHighlightInput): Promise<OkResult>
    listInk(bookId: string): Promise<InkDto[]>
    /** Resolves to null when the input is rejected (bad book id, locator, colour or stroke). */
    saveInk(input: SaveInkInput): Promise<InkDto | null>
    deleteInk(input: DeleteInkInput): Promise<OkResult>
    /**
     * Sync the embedded annotations of the open PDF now and whenever its file settles after a change
     * in another app (read-only on the file). One watched book per window; watching another replaces it.
     */
    watchPdfEmbeddedAnnotations(bookId: string): Promise<WatchPdfEmbeddedAnnotationsResult>
    unwatchPdfEmbeddedAnnotations(bookId: string): Promise<OkResult>
    /** Subscribe to embedded-annotation sync results. Returns unsubscribe. */
    onPdfEmbeddedAnnotationsChanged(handler: (event: PdfEmbeddedAnnotationsChangedDto) => void): () => void
    /**
     * Save a NEW PDF (native save dialog) holding the book's annotations as standard PDF annotations.
     * The book's own file is never written. A signed source needs `acknowledgeSignature`.
     */
    exportAnnotatedPdf(bookId: string, options?: { acknowledgeSignature?: boolean }): Promise<ExportAnnotatedPdfResult>
    /**
     * The user confirmed writing annotations into this digitally signed PDF (answer to
     * `writeStatus: 'signed'`). Valid until the book is closed; Readmate then writes what is pending.
     */
    confirmSignedPdfWrite(bookId: string): Promise<OkResult>
    listPdfAnnotationConflicts(bookId: string): Promise<PdfAnnotationConflictDto[]>
    resolvePdfAnnotationConflict(bookId: string, noteId: string, choice: 'keep-readmate' | 'use-pdf'): Promise<ResolvePdfAnnotationConflictResult>
  }
  bookIndex: {
    /** Fire-and-forget from the reader after the book is shown; never blocks on chunking. */
    ensure(bookId: string): Promise<EnsureBookIndexResult>
    /** Subscribe to background chunking status pushes. Returns unsubscribe. */
    onStatus(handler: (status: BookIndexStatusDto) => void): () => void
  }
  search: {
    /** Full-text search inside one book (FTS5 + exact occurrence counting). */
    searchBook(request: BookSearchRequestDto): Promise<BookSearchResultDto>
  }
  wordCount: {
    /** Foxit-style Words/Characters/Lines/Asian-characters breakdown, reused straight from the
     *  `book_chunks` index built for search — no separate re-scan of the book text. */
    getStats(bookId: string, range?: WordCountRangeDto): Promise<WordCountStatsDto>
  }
  txt: {
    /**
     * The TXT book's canonical text (the app's edited copy when there is one, else the decoded
     * original file) with its annotations. The original file is only ever read.
     */
    open(bookId: string): Promise<TxtOpenResult>
    /**
     * Save edited text and annotation changes in one step against `baseRevision`. The edited text
     * goes to Main-owned storage, never to the original file; `ok: true` is the only proof of saving.
     */
    commit(input: TxtCommitInput): Promise<TxtCommitResult>
  }
  cloud: {
    /** Opens the provider's OAuth consent screen in a popup and stores tokens securely on success. */
    connect(provider: CloudProviderDto): Promise<CloudConnectResult>
    /** Revokes and clears the securely stored tokens for a provider. */
    disconnect(provider: CloudProviderDto): Promise<OkResult>
    /** A short-lived, auto-refreshed access token for direct provider API calls from the renderer, or null when not connected. */
    getAccessToken(provider: CloudProviderDto): Promise<string | null>
    /** Lazily downloads one catalog entry to the local sandbox and imports it like any other book. */
    downloadAndImport(
      provider: CloudProviderDto,
      entry: CloudCatalogEntryDto,
    ): Promise<CloudDownloadResult>
    /** Cancel the in-flight download of one catalog entry (no-op when none). */
    cancelDownload(externalId: string): Promise<OkResult>
    /** Subscribe to byte progress for the in-flight cloud download(s). Returns unsubscribe. */
    onDownloadProgress(handler: (progress: CloudDownloadProgressDto) => void): () => void
    /** Which providers this build offers (Google Drive is "coming soon" in packaged builds, spec 010 KL-1). */
    getProviderAvailability(): Promise<CloudProviderAvailabilityDto>
  }
  notifications: {
    getSupport(): Promise<NotificationSupportDto>
    getPrefs(): Promise<NotificationPrefsDto>
    setEnabled(enabled: boolean): Promise<NotificationPrefsResult>
    setReminder(patch: Partial<ReadingReminderPrefsDto>): Promise<NotificationPrefsResult>
    resetPrefs(): Promise<NotificationPrefsResult>
    sendTestReminder(): Promise<TestReminderResult>
    /** Subscribe to reminder-notification clicks. Returns unsubscribe. */
    onOpenBook(handler: (target: ReminderOpenBookDto) => void): () => void
  }
  /** Spec 018: the audiobook mini player (floating window, tray entry). */
  miniPlayer: {
    publishState(state: MiniPlayerStateDto | null): void
    open(): Promise<MiniPlayerOpenResult>
    getPrefs(): Promise<MiniPlayerPrefsDto>
    setPrefs(patch: Partial<MiniPlayerPrefsDto>): Promise<MiniPlayerPrefsDto>
    onCommand(handler: (command: MiniPlayerCommandDto) => void): () => void
    onWindowChanged(handler: (change: { open: boolean }) => void): () => void
  }
  background: {
    getPrefs(): Promise<BackgroundPrefsDto>
    setPrefs(patch: Partial<BackgroundPrefsDto>): Promise<BackgroundPrefsResult>
    /** Also turns Start at Login off (its default). */
    resetPrefs(): Promise<BackgroundPrefsResult>
    getStartAtLogin(): Promise<StartAtLoginDto>
    setStartAtLogin(enabled: boolean): Promise<StartAtLoginDto>
    /** Store build only (spec 010): open Windows Settings → Apps → Startup; `{ ok: false }` elsewhere. */
    openStartupSettings(): Promise<OkResult>
    quit(): Promise<OkResult>
  }
  updates: {
    /** Ask the update provider for this distribution channel (none implemented yet). */
    check(): Promise<UpdateCheckResultDto>
  }
  storage: {
    getUsage(): Promise<StorageUsageDto>
    /** Clears Chromium's cache and the rebuildable search index — never books, notes or models. */
    clearCache(): Promise<ClearCacheResult>
    removeTranslationModel(modelId: string): Promise<RemoveTranslationModelResult>
    removeSpeechModel(modelId: string): Promise<RemoveSpeechModelResult>
    openBooksFolder(): Promise<OkResult>
  }
  translation: {
    /** Offline machine translation (worker thread in Main). The first use of a language pair
     *  downloads its model; progress arrives through `onProgress` under the same `requestId`. */
    translate(request: TranslateRequestDto): Promise<TranslateResultDto>
    /** Best-effort: drops a queued request; one already inferring finishes but is discarded. */
    cancel(requestId: string): Promise<void>
    /** Subscribe to model download/load progress for this window's requests. Returns unsubscribe. */
    onProgress(handler: (progress: TranslationProgressDto) => void): () => void
    /** The source language the user last chose by hand for this book (spec 011); `lang: null` = none. */
    getSourceLanguage(bookId: string): Promise<TranslationSourceResultDto>
    /** Remember (a catalog code) or forget (`null`) the source language of one book (spec 011). */
    setSourceLanguage(input: { bookId: string; lang: string | null }): Promise<TranslationSourceSaveResultDto>
  }
  /** Audiobook transcription (spec 004). */
  transcription: TranscriptionApi
}

/** `invalid_request`: empty / malformed input, an audiobook, or a code that is not in the catalog. */
export type TranslationSourceErrorCodeDto = 'invalid_request' | 'not_found'
export type TranslationSourceResultDto =
  | { ok: true; lang: string | null }
  | { ok: false; code: TranslationSourceErrorCodeDto }
export type TranslationSourceSaveResultDto = { ok: true } | { ok: false; code: TranslationSourceErrorCodeDto }

export interface TranslateRequestDto {
  /** Caller-chosen id (UUID) — ties progress events and `cancel` to this request. */
  requestId: string
  text: string
  /** Catalog codes from the SDK's `TRANSLATION_LANGUAGES` (e.g. `en`, `vi`, `zh-TW`). */
  sourceLang: string
  targetLang: string
}

export type TranslationErrorCode =
  | 'NETWORK_UNAVAILABLE'
  /** Spec 021: the pair is not on this device and there is no connection — nothing was started. */
  | 'MODEL_DOWNLOAD_OFFLINE'
  | 'MODEL_LOAD_FAILED'
  | 'TRANSLATION_FAILED'
  | 'INVALID_ARGUMENT'
  | 'ABORTED'
  | 'UNSUPPORTED_LANGUAGE'
  | 'SAME_LANGUAGE'
  | 'WORKER_FAILED'

export type TranslateResultDto =
  | { state: 'ok'; text: string; modelId: string; durationMs: number }
  | { state: 'error'; code: TranslationErrorCode; message: string }

export interface TranslationProgressDto {
  requestId: string
  modelId: string
  /** `total` = aggregate over every model file (drive a single bar from it); `ready` = loaded. */
  status: 'initiate' | 'download' | 'progress' | 'total' | 'done' | 'ready'
  file?: string
  /** 0–100. */
  progress?: number
  loadedBytes?: number
  totalBytes?: number
}

// ---------------------------------------------------------------------------------------------
// TXT reader (docs/implementation_plan/txt_reader.md)
// ---------------------------------------------------------------------------------------------

/** Why txt:open could not produce a text. */
export type TxtOpenErrorCode =
  | 'not_found'
  | 'missing_file'
  | 'path_denied'
  | 'read_failed'
  /** The file is bigger than the reader opens at all (`TXT_MAX_FILE_BYTES`). */
  | 'too_large'

/** What txt:open found that the reader should tell the user about. */
export type TxtOpenNotice =
  /** The original file changed outside Readmate since the book was added / the copy was started. */
  | 'source_changed'
  /** The app's edited copy could not be read — the original file is shown instead. */
  | 'working_copy_lost'
  /** The file isn't valid UTF-8: it was read as Windows-1252, accents may be wrong. */
  | 'legacy_encoding'

/**
 * Open result for a TXT book. `text` is the canonical text (BOM stripped, `\n` line breaks);
 * every offset in `highlights` is a UTF-16 index into it. No paths: the edited copy lives in
 * Main-owned storage and is never addressed by the renderer.
 */
export interface TxtOpenResult {
  ok: boolean
  bookId: string
  text?: string
  /** 0 = the original file; +1 for every committed text change. Pass it back as `baseRevision`. */
  revision?: number
  /** False when the text is longer than `TXT_EDIT_MAX_CHARS` — read and annotate only. */
  editable?: boolean
  /** True when the text comes from the app's edited copy rather than the original file. */
  edited?: boolean
  notices?: TxtOpenNotice[]
  /** Label of the encoding the original file was decoded with (`utf-8`, `utf-16le`, …). */
  encoding?: string
  highlights?: HighlightDto[]
  errorCode?: TxtOpenErrorCode
  errorMessage?: string
}

/** Input for txt:commit — everything that changed since the revision the renderer holds. */
export interface TxtCommitInput {
  bookId: string
  /** Revision the renderer's text is based on (from txt:open / the previous commit). */
  baseRevision: number
  /** The whole new text; absent when only annotations changed. */
  text?: string
  /** Annotation rows to insert or rewrite (`txtAnnotationRef` required). */
  upserts: SaveHighlightInput[]
  deletedIds: string[]
}

export type TxtCommitErrorCode =
  | 'not_found'
  /** The stored revision isn't the one the commit is based on. */
  | 'conflict'
  /** The payload didn't validate (bad offsets, quote mismatch, wrong shape). */
  | 'invalid'
  | 'too_large'
  /** The edited copy couldn't be written (disk full, folder not writable…). */
  | 'write_failed'
  | 'db_failed'

export interface TxtCommitResult {
  ok: boolean
  /** The revision after the commit (unchanged when only annotations were written). */
  revision?: number
  errorCode?: TxtCommitErrorCode
  errorMessage?: string
}

export type ZipImportErrorCodeDto =
  | 'invalid_zip'
  | 'empty_zip'
  | 'too_many_entries'
  | 'too_large'
  | 'unsafe_path'
  | 'path_too_deep'
  | 'duplicate_path'
  | 'unreadable'
  | 'cancelled'
  | 'session_expired'
  | 'archive_changed'
  | 'invalid_selection'
  | 'import_not_available'
  | 'import_failed'
  | 'duplicate'
  | 'invalid_track'
  | 'insufficient_space'

export interface ZipImportFailureDto {
  ok: false
  errorCode: ZipImportErrorCodeDto
  errorMessage: string
  /** For `duplicate`: the library book that already has these tracks. */
  bookId?: string
}

export interface ZipImportProgressDto {
  stage: 'extracting' | 'saving'
  done: number
  total: number
  name?: string
}

export type ZipImportPickResult = { ok: true; preview: ZipImportPreview } | ZipImportFailureDto
export type ZipImportCoverResult = { ok: true; dataUrl: string | null } | ZipImportFailureDto
export type ZipImportConfirmResult = { ok: true; bookId: string } | ZipImportFailureDto

// ---------------------------------------------------------------------------------------------------------------------
// Audiobook transcription (spec 004-audiobook-transcription, contracts/ipc-transcription.md).
// Times are milliseconds inside the passage's own audio file. The renderer only ever passes a `bookId` / `trackId`.
// ---------------------------------------------------------------------------------------------------------------------

export type TranscriptionErrorCodeDto =
  | 'MODEL_MISSING'
  | 'DISK_FULL'
  | 'FILE_MISSING'
  | 'UNSUPPORTED_LANGUAGE'
  | 'NO_SPEECH'
  | 'DECODE_FAILED'
  | 'INVALID_ARGUMENT'
  | 'ABORTED'
  | 'INTERRUPTED'
  | 'INTEGRITY_FAILED'
  /** `features.audiobookTranscriptionEnabled` is off: `start` / `downloadModel` are refused before anything happens. */
  | 'FEATURE_DISABLED'
  /** Spec 021: `downloadModel` while the app is offline — refused before any byte. Never stored. */
  | 'NETWORK_UNAVAILABLE'

export type TranscriptionScopeDto =
  | { kind: 'whole' }
  | { kind: 'track'; trackId: string }
  | { kind: 'range'; trackId?: string; startMs: number; endMs: number }

export interface TranscriptPassageDto {
  id: number
  /** Chapter id of a multi-track audiobook; absent for a single-file one. */
  trackId?: string
  startMs: number
  endMs: number
  text: string
}

export interface TranscriptSummaryDto {
  status: 'partial' | 'complete' | 'failed' | 'cancelled'
  /** `INTERRUPTED` after the app quit/crashed mid-job: the UI offers Resume. */
  lastError?: TranscriptionErrorCodeDto
  /** What the last job was asked to transcribe; absent for older transcripts. Resume starts the same scope again. */
  scope?: TranscriptionScopeDto
  language: string
  modelId: string
  coveredMs: number
  /** Duration of the whole audiobook when known, else 0. */
  totalMs: number
  passageCount: number
}

export interface TranscriptionJobDto {
  jobId: string
  bookId: string
  state: 'queued' | 'preparing' | 'running' | 'done' | 'failed' | 'cancelled'
  /** Whole-job progress over the requested scope. */
  doneMs: number
  totalMs: number
  /** Multi-track books only: the track being processed and its own progress. */
  trackId?: string
  trackDoneMs?: number
  trackTotalMs?: number
  error?: TranscriptionErrorCodeDto
}

export interface TranscriptionModelDto {
  id: string
  label: string
  sizeBytes: number
  installed: boolean
}

/** Whether the audio decoder can run on this system; the dialog does not offer a model download when it cannot. */
export interface TranscriptionDecoderStatusDto {
  available: boolean
  /** `UNSUPPORTED_PLATFORM` | `NOT_BUNDLED` | `INTEGRITY_FAILED` | `NOT_RUNNABLE` | `UNKNOWN` when `available` is false. */
  reason?: string
}

export interface TranscriptionInfoDto {
  decoder: TranscriptionDecoderStatusDto
  transcript: TranscriptSummaryDto | null
  job: TranscriptionJobDto | null
  models: TranscriptionModelDto[]
  /** Language the dialog starts with: the audiobook's own tag when mapped, else the app language, else `auto`. */
  defaultLanguage: string
}

export interface TranscriptionStartRequestDto {
  bookId: string
  scope: TranscriptionScopeDto
  /** Whisper language code, or `auto`. */
  language: string
  modelId: string
  /** Discard the existing transcript first (the UI asks for confirmation). */
  replace?: boolean
}

export interface TranscriptionFailureDto {
  ok: false
  errorCode: TranscriptionErrorCodeDto
  errorMessage: string
}

export type TranscriptionStartResult = { ok: true; jobId: string } | TranscriptionFailureDto
export type TranscriptionDownloadModelResult = { ok: true } | TranscriptionFailureDto

export interface TranscriptionPassagesRequestDto {
  bookId: string
  trackId?: string
  fromMs?: number
  toMs?: number
  /** Default 500, at most 2000. */
  limit?: number
  /** Passages to skip in playback order (paging through a long transcript); default 0. */
  offset?: number
}

export interface TranscriptionSearchHitDto {
  passageId: number
  trackId?: string
  startMs: number
  snippet: string
}

export interface TranscriptionExportOptionsDto {
  /** Prefix every passage with `[hh:mm:ss]` (its start inside its track). Default false. */
  timestamps?: boolean
}

/** `saved: false` with no error = the person cancelled the dialog. Never carries a path. */
export interface TranscriptionExportResult {
  saved: boolean
  errorCode?: TranscriptionErrorCodeDto
  errorMessage?: string
}

export interface TranscriptionPassagesAddedDto {
  bookId: string
  trackId?: string
  fromMs: number
  toMs: number
}

export interface TranscriptionModelProgressDto {
  modelId: string
  loadedBytes: number
  totalBytes: number
}

export interface TranscriptionApi {
  /** `appLanguage` (a BCP 47 tag such as `vi` or `en`) lets Main resolve the default language (FR-005). */
  getInfo(bookId: string, appLanguage?: string): Promise<TranscriptionInfoDto>
  start(request: TranscriptionStartRequestDto): Promise<TranscriptionStartResult>
  cancel(jobId: string): Promise<OkResult>
  downloadModel(modelId: string): Promise<TranscriptionDownloadModelResult>
  getPassages(request: TranscriptionPassagesRequestDto): Promise<TranscriptPassageDto[]>
  /** Full-text search inside one transcript (hits in playback order, each with the start to jump to). */
  search(bookId: string, query: string, limit?: number): Promise<TranscriptionSearchHitDto[]>
  /** Main-owned save dialog and file write; the renderer never sees the path. `saved` is false when the person cancelled. */
  export(bookId: string, options?: TranscriptionExportOptionsDto): Promise<TranscriptionExportResult>
  delete(bookId: string): Promise<OkResult>
  onProgress(handler: (job: TranscriptionJobDto) => void): () => void
  onPassagesAdded(handler: (added: TranscriptionPassagesAddedDto) => void): () => void
  onModelProgress(handler: (progress: TranscriptionModelProgressDto) => void): () => void
}
