/**
 * The one channel between the WebView and the host (spec 008, `contracts/host-services.md`): small JSON messages,
 * version 1. This file is plain TypeScript with no React Native import, so the WebView bridge imports its types and
 * the vitest suite runs the host's dispatcher on Node.
 */

export const RPC_VERSION = 1

export interface RpcRequest {
  v: 1
  id: string
  service: string
  method: string
  args: unknown
}

export interface RpcError {
  code: HostErrorCode | string
  message: string
}

export type RpcResponse =
  | { v: 1; id: string; ok: true; result: unknown }
  | { v: 1; id: string; ok: false; error: RpcError }

export type HostEventName =
  | 'lifecycle'
  | 'back'
  | 'importProgress'
  | 'audio'
  | 'readAloud'
  | 'ads'
  /** Spec 025: the store changed (renewal, approval, refund); the WebView asks `purchases.status` again. */
  | 'purchases'
  | 'translationModels'
  | 'touch'
  /** Spec 026: chapters unpacked so far by `zip.extractEntries` (`ZipProgressPayload`). */
  | 'zipProgress'

/**
 * `audio` payload (spec 022, `specs/022-mobile-audiobooks/contracts/host-audio-service.md`): an event of the native
 * audiobook player, always with the `sessionId` it belongs to. Types live with the service (`host/audio-service.ts`).
 */
export type { AudioNativeEvent as AudioEventPayload } from './audio-service'

/**
 * `readAloud` payload (spec 020-6, `specs/020-phone-reader-tools/020-6-read-aloud/contracts/host-read-aloud.md`): an event
 * of the native speech queue, always with its `sessionId`. Types live with the service (`host/read-aloud-service.ts`).
 */
export type { ReadAloudNativeEvent as ReadAloudEventPayload } from './read-aloud-service'

/**
 * `translationModels` payload (spec 020-7, `specs/020-phone-reader-tools/020-7-translate/contracts/host-translation-models.md`):
 * `{ type: 'changed', status }` — a model's download state. Types live with the service.
 */
export type { TranslationModelsEvent as TranslationModelsEventPayload } from './translation-models-service'

/** `ads` payload (spec 023, `specs/023-mobile-ads/contracts/host-ads-service.md`): banner / interstitial / consent states. */
export type { AdsEvent as AdsEventPayload } from './ads-types'

export interface HostEvent {
  v: 1
  event: HostEventName
  payload: unknown
}

/**
 * `touch` payload (spec 020-7 FR-018d): whether a finger is on the WebView, seen by the host. Android's long-press
 * selection cancels the page's own pointer / touch events, so the page cannot see the finger lift that ends a
 * selection; the host sees every touch. Sent on each change only.
 */
export interface TouchPayload {
  down: boolean
}

/** `lifecycle` payload. */
export interface LifecyclePayload {
  /** `memoryLow` (spec 020-5, R10): the OS says memory is running low while the app is in the foreground. */
  state: 'background' | 'active' | 'memoryLow'
}

/** `importProgress` payload, sent while `files.stage` copies and `files.hashStaged` reads. */
export interface ImportProgressPayload {
  stagingId: string
  step: 'copying' | 'hashing'
  doneBytes: number
  /** Spec 016: `null` while the native digest runs (it reports no intermediate progress). */
  totalBytes: number | null
}

/**
 * Values the WebView needs before the UI starts. `baseUrl` and `token` are null in Expo Go, where there is no local
 * server: book bytes then come through the development-only `files.readChunk` (`devChunks`).
 */
export interface BootValues {
  v: 1
  platform: 'android' | 'ios'
  osVersion: string
  appVersion: string
  baseUrl: string | null
  token: string | null
  devChunks: boolean
  /**
   * Spec 027: a development build of the native app (`__DEV__`). The WebView UI is always a production Vite build, so it
   * cannot tell by itself; development builds offer audio formats still `pending` and audiobooks on iPhone. Optional:
   * absent (an older host) = not a development build.
   */
  development?: boolean
}

/** Stable failure codes. Each service documents which it can return. */
export type HostErrorCode =
  | 'UNKNOWN_METHOD'
  | 'BAD_REQUEST'
  | 'INVALID_ARGUMENT'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'NO_SPACE'
  | 'CANCELLED'
  | 'READ_FAILED'
  | 'WRITE_FAILED'
  | 'TOO_LARGE'
  | 'BOOK_TOO_LARGE_FOR_DEV'
  | 'SQL_FAILED'
  | 'RESULT_TOO_LARGE'
  | 'NOT_ALLOWED'
  | 'INTERNAL'
  /** Spec 022: the native player could not play the file (probe or open). */
  | 'NOT_PLAYABLE'
  /** Spec 022: the `sessionId` is not the running native session (stale). */
  | 'NO_SESSION'
  /** Spec 022: the native module is not on this platform / in this build (iOS stub, Expo Go). */
  | 'NOT_AVAILABLE_ON_PLATFORM'
  /** Spec 020-6: no text-to-speech engine is installed / initialised on the phone. */
  | 'ENGINE_UNAVAILABLE'
  /** Spec 026: a ZIP entry failed its checks while unpacking (local header, size, CRC-32). */
  | 'INTEGRITY'

/** Thrown by a service method; the dispatcher turns it into `{ ok: false, error }`. */
export class HostServiceError extends Error {
  constructor(
    readonly code: HostErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'HostServiceError'
  }
}

/** The development-only chunk route (`files.readChunk`): limits shared by the host and the bridge. */
export const DEV_CHUNK_MAX_BYTES = 1024 * 1024
export const DEV_BOOK_MAX_BYTES = 20 * 1024 * 1024

/** Global the bridge installs so the host can deliver responses and events with `injectJavaScript`. */
export const WEBVIEW_RECEIVER = '__readmateHostReceive'
