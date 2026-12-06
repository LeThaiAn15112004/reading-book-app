import {
  isNetworkFailureError,
  type NetworkFailure,
  type NetworkVerdict,
  type UrlDocumentFetcher,
  type UrlFetchOptions,
  type UrlFetchResult,
} from '@core'
import { NO_DATA_LIMIT_MS } from '@core/config'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'
import { pipeline } from 'node:stream/promises'
import { tMain } from '../i18n/main-translate'
import { guardedFetch } from '../network/guarded-fetch'
import { resolveFailure, startEarlyCheck } from '../network/connectivity-monitor'

/** Stable error codes for FR-13 / E4 (mapped to ImportResult). */
export type UrlFetchErrorCode =
  | 'scheme'
  | 'too_large'
  | 'not_direct_file'
  /** The server said no (HTTP error, redirect without a target, too many redirects, empty body). */
  | 'http_status'
  /** The caller aborted `options.signal`. */
  | 'cancelled'
  /** Spec 021: no connection (confirmed by the reachability check); the job waits for it. */
  | 'offline'
  /** Spec 021: this server did not answer although the internet works (R2); never retried by itself. */
  | 'server_unreachable'
  /** The downloaded bytes could not be written to the temp file. */
  | 'save_failed'

export class UrlFetchError extends Error {
  readonly code: UrlFetchErrorCode
  /** Spec 021: with `offline`, whether the download had started (response headers received). */
  readonly downloadStarted: boolean

  constructor(code: UrlFetchErrorCode, message: string, downloadStarted = false) {
    super(message)
    this.name = 'UrlFetchError'
    this.code = code
    this.downloadStarted = downloadStarted
  }
}

/**
 * Spec 021: the no-data limit of every download now lives in the guarded fetch (`NO_DATA_LIMIT_MS`); kept as an alias
 * for the cloud download race until it moves to the guarded fetch too.
 */
export const DOWNLOAD_IDLE_TIMEOUT_MS = NO_DATA_LIMIT_MS
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024
export const MAX_REDIRECTS = 5

const ALLOWED_SCHEMES = new Set(['https:'])

function assertHttpsUrl(raw: string): URL {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new UrlFetchError('scheme', tMain('main.messages.import.invalidUrl'))
  }
  if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
    throw new UrlFetchError('scheme', tMain('main.messages.import.httpsOnly'))
  }
  return parsed
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  return mime === 'text/html' || mime === 'application/xhtml+xml'
}

function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const base = path.basename(name).replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim()
  return base || 'downloaded-document'
}

function parseContentDispositionFilename(header: string | null): string | undefined {
  if (!header) return undefined

  const star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(header)
  if (star?.[1]) {
    try {
      return safeFileName(decodeURIComponent(star[1].trim().replace(/^["']|["']$/g, '')))
    } catch {
      // fall through
    }
  }

  const plain = /filename\s*=\s*("([^"]+)"|([^;]+))/i.exec(header)
  const name = plain?.[2] ?? plain?.[3]?.trim()
  if (name) return safeFileName(name)
  return undefined
}

function basenameFromUrl(url: URL): string | undefined {
  try {
    const base = path.basename(decodeURIComponent(url.pathname))
    if (!base || base === '/' || base === '.' || base === '..') return undefined
    return safeFileName(base)
  } catch {
    return undefined
  }
}

/**
 * Counts bytes (enforcing `maxBytes`) and reports each chunk — used to re-arm the idle timeout
 * and to emit progress.
 */
function createByteCountTransform(
  maxBytes: number,
  onChunk: (receivedBytes: number) => void,
): Transform {
  let total = 0
  return new Transform({
    transform(chunk, _enc, cb) {
      total += chunk.length
      if (total > maxBytes) {
        cb(new UrlFetchError('too_large', tMain('main.messages.import.tooLarge')))
        return
      }
      onChunk(total)
      cb(null, chunk)
    },
  })
}

async function removeQuietly(filePath: string | undefined): Promise<void> {
  if (!filePath) return
  await fsp.rm(filePath, { force: true }).catch(() => {})
}

const CANCELLED_MESSAGE = (): string => tMain('main.messages.import.downloadCancelled')

/** Test seams (the spike); the app uses the real guarded fetch and connectivity monitor. */
export type HttpUrlFetcherDeps = {
  fetchImpl?: typeof fetch
  resolveFailure?: (failure: NetworkFailure) => Promise<NetworkVerdict>
  startEarlyCheck?: () => void
  tempRoot?: () => string
  /** Shortened limits for the spike. */
  noResponseMs?: number
  noDataMs?: number
}

/**
 * Main-process HTTPS direct-file downloader (SDS §2.6 / FR-13 / T2.4).
 * Streams to a temp path with scheme allowlist, size limit, bounded redirects, caller cancel (`options.signal`) and
 * byte progress (`options.onProgress`). Spec 021: every request goes through the guarded fetch (15 s without a
 * response, 30 s without data); a connection-kind failure is turned into `offline` (nothing reachable — the job waits)
 * or `server_unreachable` (only this server) by the connectivity monitor's reachability check. No raw error text
 * reaches the reader (FR-005). T2.10 / FR-007: on any failure the temp file is removed.
 */
export class HttpUrlFetcher implements UrlDocumentFetcher {
  private readonly deps: HttpUrlFetcherDeps

  constructor(deps: HttpUrlFetcherDeps = {}) {
    this.deps = deps
  }

  /** The final error of a guarded-fetch failure, after the reachability check. */
  private async errorOfFailure(failure: NetworkFailure): Promise<UrlFetchError> {
    const verdict = await (this.deps.resolveFailure ?? resolveFailure)(failure)
    switch (verdict.kind) {
      case 'cancelled':
        return new UrlFetchError('cancelled', CANCELLED_MESSAGE())
      case 'offline':
        return new UrlFetchError('offline', tMain('main.messages.import.offline'), verdict.started)
      case 'refused':
        return verdict.reason === 'server_unreachable'
          ? new UrlFetchError('server_unreachable', tMain('main.messages.import.serverUnreachable'))
          : new UrlFetchError('http_status', tMain('main.messages.import.httpStatus', { status: verdict.httpStatus ?? 0 }))
    }
  }

  async fetch(url: string, options: UrlFetchOptions = {}): Promise<UrlFetchResult> {
    let current = assertHttpsUrl(url.trim())
    if (options.signal?.aborted) {
      throw new UrlFetchError('cancelled', CANCELLED_MESSAGE())
    }
    const tempRoot = this.deps.tempRoot?.() ?? app.getPath('temp')
    let tempPath: string | undefined
    let wroteFile = false
    const guard = {
      // The core port types the signal structurally; Main always passes a real AbortSignal.
      signal: options.signal as AbortSignal | undefined,
      noResponseMs: this.deps.noResponseMs,
      noDataMs: this.deps.noDataMs,
      fetchImpl: this.deps.fetchImpl,
      // R2: start the reachability check 10 s into a request without headers, so the verdict is ready at 15 s.
      onSlowResponse: this.deps.startEarlyCheck ?? startEarlyCheck,
    }

    try {
      let redirects = 0
      let response: Response

      for (;;) {
        response = await guardedFetch(
          current.href,
          { method: 'GET', redirect: 'manual', headers: { Accept: '*/*' } },
          guard,
        )

        if (response.status >= 300 && response.status < 400) {
          void response.body?.cancel().catch(() => {})
          const location = response.headers.get('location')
          if (!location) {
            throw new UrlFetchError('http_status', tMain('main.messages.import.redirectWithoutLocation'))
          }
          redirects += 1
          if (redirects > MAX_REDIRECTS) {
            throw new UrlFetchError('http_status', tMain('main.messages.import.tooManyRedirects'))
          }
          // Re-validate scheme on every hop (no http/file downgrade).
          current = assertHttpsUrl(new URL(location, current).href)
          continue
        }

        break
      }

      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        throw new UrlFetchError('http_status', tMain('main.messages.import.httpStatus', { status: response.status }))
      }

      const contentType = response.headers.get('content-type')
      if (isHtmlContentType(contentType)) {
        void response.body?.cancel().catch(() => {})
        throw new UrlFetchError('not_direct_file', tMain('main.messages.import.notDirectFile'))
      }

      let totalBytes: number | null = null
      const contentLengthHeader = response.headers.get('content-length')
      if (contentLengthHeader) {
        const len = Number(contentLengthHeader)
        if (Number.isFinite(len)) {
          if (len > MAX_DOWNLOAD_BYTES) {
            void response.body?.cancel().catch(() => {})
            throw new UrlFetchError('too_large', tMain('main.messages.import.tooLarge'))
          }
          totalBytes = len
        }
      }

      if (!response.body) {
        throw new UrlFetchError('http_status', tMain('main.messages.import.emptyResponse'))
      }

      const suggestedFileName =
        parseContentDispositionFilename(response.headers.get('content-disposition')) ??
        basenameFromUrl(current) ??
        'downloaded-document'

      tempPath = path.join(tempRoot, `rb-import-${randomUUID()}-${suggestedFileName}`)

      const nodeStream = Readable.fromWeb(response.body as unknown as NodeWebReadableStream)
      const counter = createByteCountTransform(MAX_DOWNLOAD_BYTES, (received) => {
        try {
          options.onProgress?.(received, totalBytes)
        } catch {
          // A failing progress listener must never break the download.
        }
      })
      const out = fs.createWriteStream(tempPath)
      wroteFile = true

      try {
        await pipeline(nodeStream, counter, out)
      } catch (err) {
        if (err instanceof UrlFetchError || isNetworkFailureError(err)) throw err
        // Not the network: the temp file could not be written.
        throw new UrlFetchError('save_failed', tMain('main.messages.import.writeDownloadFailed'))
      }

      return {
        tempPath,
        suggestedFileName,
        contentType: contentType ?? undefined,
      }
    } catch (err) {
      if (wroteFile) await removeQuietly(tempPath)
      if (err instanceof UrlFetchError) throw err
      if (isNetworkFailureError(err)) throw await this.errorOfFailure(err.failure)
      if (options.signal?.aborted) throw new UrlFetchError('cancelled', CANCELLED_MESSAGE())
      console.warn('[import] URL download failed', err)
      throw new UrlFetchError('http_status', tMain('main.messages.import.downloadFailed'))
    }
  }
}

export const httpUrlFetcher = new HttpUrlFetcher()
