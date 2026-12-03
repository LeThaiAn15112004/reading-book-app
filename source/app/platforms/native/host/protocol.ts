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

export type HostEventName = 'lifecycle' | 'back' | 'importProgress' | 'audio'

export interface HostEvent {
  v: 1
  event: HostEventName
  payload: unknown
}

/** `lifecycle` payload. */
export interface LifecyclePayload {
  state: 'background' | 'active'
}

/** `importProgress` payload, sent while `files.stage` copies and `files.hashStaged` reads. */
export interface ImportProgressPayload {
  stagingId: string
  step: 'copying' | 'hashing'
  doneBytes: number
  /** Spec 016: `null` while the native digest runs (it reports no intermediate progress). */
  totalBytes: number | null
}

// ---- spec 022: the `audio` service and event (specs/022-mobile-audiobooks/contracts/host-audio-service.md) ----

export type AudioPlaybackState = 'opening' | 'ready' | 'playing' | 'paused' | 'ended' | 'error'

export type AudioSleep = { kind: 'off' } | { kind: 'at'; atEpochMs: number } | { kind: 'position'; seconds: number }

export type AudioSessionEndReason = 'closed' | 'replaced' | 'dismissed' | 'removed'

export interface AudioSessionInfo {
  skipBackSeconds?: number
  skipForwardSeconds?: number
  metadata?: { title: string; author?: string; hasCover: boolean }
  chapters?: { startSeconds: number; title: string }[]
  labels?: { play: string; pause: string; skipBack: string; skipForward: string }
}

export interface AudioOpenArgs {
  bookId: string
  startSeconds: number
  playbackRate: number
  volume: number
  muted: boolean
}

export interface AudioOpenResult {
  sessionId: string
  /** True when the native player already held this book: nothing restarted. */
  attached: boolean
  state: AudioPlaybackState
  positionSeconds: number
  durationSeconds: number | null
}

export interface AudioSessionSnapshot {
  sessionId: string
  bookId: string
  state: AudioPlaybackState
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  volume: number
  muted: boolean
  buffering: boolean
  sleep: AudioSleep
}

export interface AudioStateResult {
  session: AudioSessionSnapshot | null
  /** Whether the system shows the app's notifications (the media controls), for the research R7 hint. */
  notificationsEnabled: boolean
}

export interface AudioCheckpointEntry {
  bookId: string
  positionSeconds: number
  durationSeconds: number | null
  playbackRate: number
  updatedAt: string
}

/** `audio` host event payload. Every one names the session it belongs to. */
export type AudioEventPayload =
  | { sessionId: string; type: 'state'; state: AudioPlaybackState; positionSeconds: number; durationSeconds: number | null; playbackRate: number; buffering: boolean }
  | { sessionId: string; type: 'time'; positionSeconds: number }
  | { sessionId: string; type: 'ended'; positionSeconds: number }
  | { sessionId: string; type: 'error'; code: string }
  | { sessionId: string; type: 'sleepFired'; positionSeconds: number }
  | { sessionId: string; type: 'sessionEnded'; reason: AudioSessionEndReason }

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
  /** Spec 022: the audio file cannot be played by the native player. */
  | 'NOT_PLAYABLE'
  /** Spec 022: the `sessionId` is not the running listening session (stale). */
  | 'NO_SESSION'
  /** Spec 022: the platform has no native audio player (iOS stub, Expo Go, a build without the module). */
  | 'NOT_AVAILABLE_ON_PLATFORM'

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
