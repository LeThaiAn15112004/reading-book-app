import { ipcMain, shell, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  DropboxAuthService,
  DropboxDownloadService,
  generatePkcePair as generateDropboxPkcePair,
  type DropboxStoredTokens,
} from '../host-adapters/services/dropbox/index.js'
import {
  GoogleDriveAuthService,
  GoogleDriveDownloadService,
  generateGoogleDrivePkcePair,
  type GoogleDriveStoredTokens,
} from '../host-adapters/services/google-drive/index.js'
import {
  OneDriveAuthService,
  OneDriveDownloadService,
  generateOneDrivePkcePair,
  type OneDriveStoredTokens,
} from '../host-adapters/services/onedrive/index.js'
import type { DownloadProgressListener } from '../host-adapters/services/download-progress.js'
import {
  GOOGLE_OAUTH_LOOPBACK_REDIRECT_URI,
  OAUTH_REDIRECT_URI,
  isSupportedExtension,
} from '@core/config'
import {
  getCloudProviderAvailability,
  loadDropboxOAuthCredentials,
  loadGoogleDriveOAuthCredentials,
  loadOneDriveOAuthCredentials,
} from '../config/cloud-oauth-config'
import { sanitizeFilename } from '../files/metadata-filename'
import { openGoogleOAuthViaLoopback } from '../oauth/google-loopback-server'
import { getLibraryStore } from '../persistence/sqlite-library-store'
import { SafeStorageTokenStore } from '../security/token-vault'
import { guardedFetch } from '../network/guarded-fetch'
import { resolveFailure, startEarlyCheck } from '../network/connectivity-monitor'
import { connectionFailureOf } from '../host-adapters/external-libraries/network-errors.js'
import type { CloudDownloadFetch } from '../host-adapters/services/download-fetch.js'
import { isNetworkFailureError } from '@core'
import { beginCancellable, cancelInFlight, endCancellable } from './import-cancel'
import {
  cancelledResult,
  duplicateResult,
  importDownloadedFile,
  importFailure,
} from './import.ipc'
import type {
  CloudCatalogEntryDto,
  CloudConnectResult,
  CloudProviderAvailabilityDto,
  CloudDownloadProgressDto,
  CloudDownloadResult,
  CloudProviderDto,
  OkResult,
} from './api-types'
import { CloudChannels } from './channels'
import { tMain } from '../i18n/main-translate'

/**
 * Fixed custom-scheme redirect URI, shared with the mobile app (see
 * `packages/config/oauth-redirect.ts`). Register this exact URI in the Dropbox/OneDrive OAuth app
 * consoles. The consent flow runs in the system browser (`shell.openExternal`); the OS hands
 * control back to this app via the `readmate-reader://` scheme registered in
 * `electron-builder.json5`, and `main.ts` forwards the callback URL to `handleOAuthCallbackUrl`
 * below.
 *
 * Google Drive does NOT use this — its "Desktop app" OAuth client type rejects custom URI scheme
 * redirects (`Error 400: invalid_request`). It uses the loopback flow in
 * `../oauth/google-loopback-server.ts` instead, via `GOOGLE_OAUTH_LOOPBACK_REDIRECT_URI`.
 */
const REDIRECT_URI = OAUTH_REDIRECT_URI

/** Resolvers for connect() calls awaiting their OAuth deep-link callback, keyed by `state`. */
const pendingAuths = new Map<
  string,
  (value: { code: string; state?: string } | { error: string }) => void
>()

const OAUTH_CALLBACK_TIMEOUT_MS = 10 * 60 * 1000

function isCloudProvider(value: unknown): value is CloudProviderDto {
  return value === 'google_drive' || value === 'dropbox' || value === 'onedrive'
}

interface CloudKit {
  getAuthorizationUrl(state: string, codeChallenge: string): string
  exchangeCode(code: string, codeVerifier: string): Promise<void>
  getValidAccessToken(): Promise<string | null>
  revoke(): Promise<void>
  downloadToFile(
    accessToken: string,
    remoteId: string,
    localPath: string,
    onProgress?: DownloadProgressListener,
    signal?: AbortSignal,
  ): Promise<void>
}

/**
 * Spec 021 (research R3, R5): every cloud download goes through the guarded fetch (15 s without a response, 30 s
 * without data) and starts the reachability check 10 s into a request without headers, like a URL import.
 */
const cloudDownloadFetch: CloudDownloadFetch = (input, init) =>
  guardedFetch(input, init, { onSlowResponse: startEarlyCheck })

function buildGoogleDriveKit(): CloudKit {
  const creds = loadGoogleDriveOAuthCredentials()
  const authService = new GoogleDriveAuthService({
    credentials: creds ? { clientId: creds.clientId, clientSecret: creds.clientSecret } : undefined,
    tokenStore: new SafeStorageTokenStore<GoogleDriveStoredTokens>('google_drive'),
  })
  const downloadService = new GoogleDriveDownloadService({ fetchImpl: cloudDownloadFetch })
  return {
    // Google's Desktop-app OAuth client policy rejects custom URI scheme redirects — this must be
    // the loopback URI caught by `openGoogleOAuthViaLoopback` below, not the shared `REDIRECT_URI`.
    getAuthorizationUrl: (state, codeChallenge) =>
      authService.getAuthorizationUrl({
        redirectUri: GOOGLE_OAUTH_LOOPBACK_REDIRECT_URI,
        state,
        codeChallenge,
        accessType: 'offline',
        prompt: 'consent',
      }),
    exchangeCode: async (code, codeVerifier) => {
      await authService.exchangeCodeForTokens({
        code,
        redirectUri: GOOGLE_OAUTH_LOOPBACK_REDIRECT_URI,
        codeVerifier,
      })
    },
    getValidAccessToken: () => authService.getValidAccessToken(),
    revoke: () => authService.revokeToken(),
    downloadToFile: async (accessToken, remoteId, localPath, onProgress, signal) => {
      await downloadService.downloadToFile(accessToken, remoteId, localPath, onProgress, signal)
    },
  }
}

function buildDropboxKit(): CloudKit {
  const creds = loadDropboxOAuthCredentials()
  const authService = new DropboxAuthService({
    credentials: creds ?? undefined,
    tokenStore: new SafeStorageTokenStore<DropboxStoredTokens>('dropbox'),
  })
  const downloadService = new DropboxDownloadService({ fetchImpl: cloudDownloadFetch })
  return {
    getAuthorizationUrl: (state, codeChallenge) =>
      authService.getAuthorizationUrl({
        redirectUri: REDIRECT_URI,
        state,
        codeChallenge,
        codeChallengeMethod: 'S256',
        tokenAccessType: 'offline',
      }),
    exchangeCode: async (code, codeVerifier) => {
      await authService.exchangeCodeForTokens({ code, redirectUri: REDIRECT_URI, codeVerifier })
    },
    getValidAccessToken: () => authService.getValidAccessToken(),
    revoke: () => authService.revokeToken(),
    downloadToFile: async (accessToken, remoteId, localPath, onProgress, signal) => {
      await downloadService.downloadToFile(accessToken, remoteId, localPath, onProgress, signal)
    },
  }
}

function buildOneDriveKit(): CloudKit {
  // No `tenantId` is passed here: `OneDriveAuthService` defaults to the `common` OAuth endpoint,
  // which accepts personal Microsoft accounts (@outlook.com, @hotmail.com, @live.com) as well as
  // work/school accounts, instead of forcing sign-in through one fixed organization tenant. This
  // requires the app registration in Entra ID to allow "Accounts in any organizational directory
  // and personal Microsoft accounts" (see `docs/software/SDS.md` for the OneDrive setup notes).
  const creds = loadOneDriveOAuthCredentials()
  const authService = new OneDriveAuthService({
    credentials: { redirectUri: REDIRECT_URI, ...creds },
    tokenStore: new SafeStorageTokenStore<OneDriveStoredTokens>('onedrive'),
  })
  const downloadService = new OneDriveDownloadService({ fetchImpl: cloudDownloadFetch })
  return {
    getAuthorizationUrl: (state, codeChallenge) =>
      authService.getAuthorizationUrl({ redirectUri: REDIRECT_URI, state, codeChallenge, codeChallengeMethod: 'S256' }),
    exchangeCode: async (code, codeVerifier) => {
      await authService.exchangeCodeForTokens({ code, redirectUri: REDIRECT_URI, codeVerifier })
    },
    getValidAccessToken: () => authService.getValidAccessToken(),
    revoke: () => authService.logout(),
    downloadToFile: async (accessToken, remoteId, localPath, onProgress, signal) => {
      await downloadService.downloadToFile(accessToken, remoteId, localPath, onProgress, signal)
    },
  }
}

let kits: Record<CloudProviderDto, CloudKit> | null = null

/** Lazily built so `app.getPath('userData')` (used by the token vault) is only touched after `app.whenReady()`. */
function getKits(): Record<CloudProviderDto, CloudKit> {
  if (!kits) {
    kits = {
      google_drive: buildGoogleDriveKit(),
      dropbox: buildDropboxKit(),
      onedrive: buildOneDriveKit(),
    }
  }
  return kits
}

const pkceGenerators: Record<CloudProviderDto, () => Promise<{ codeVerifier: string; codeChallenge: string }>> = {
  google_drive: generateGoogleDrivePkcePair,
  dropbox: generateDropboxPkcePair,
  onedrive: generateOneDrivePkcePair,
}

/**
 * Opens the provider's consent screen in the system browser and waits for the OS to hand the
 * `readmate-reader://` callback back to `handleOAuthCallbackUrl` (routed there from `main.ts`'s
 * `open-url` / `second-instance` handlers). Times out so a closed/abandoned browser tab can't leak
 * a pending promise forever.
 */
function openOAuthExternal(
  authUrl: string,
  state: string,
): Promise<{ code: string; state?: string } | { error: string }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingAuths.delete(state)
      resolve({ error: 'Sign-in timed out. Please try connecting again.' })
    }, OAUTH_CALLBACK_TIMEOUT_MS)

    pendingAuths.set(state, (value) => {
      clearTimeout(timer)
      resolve(value)
    })

    shell.openExternal(authUrl).catch(() => {
      clearTimeout(timer)
      pendingAuths.delete(state)
      resolve({ error: tMain('main.messages.cloud.browserFailed') })
    })
  })
}

/**
 * Routes a `readmate-reader://oauth/callback` URL delivered via `open-url` (macOS) or
 * `second-instance` (Windows/Linux) back to the `connect()` call awaiting it. Returns whether the
 * URL was a recognized, still-pending OAuth callback, so `main.ts` can decide whether to also treat
 * it as some other kind of deep link in the future.
 */
export function handleOAuthCallbackUrl(url: string): boolean {
  if (!url.startsWith(REDIRECT_URI)) return false

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }

  const state = parsed.searchParams.get('state')
  const resolve = state ? pendingAuths.get(state) : undefined
  if (!state || !resolve) return false
  pendingAuths.delete(state)

  const error = parsed.searchParams.get('error')
  if (error) {
    resolve({ error: parsed.searchParams.get('error_description') ?? error })
    return true
  }

  const code = parsed.searchParams.get('code')
  if (!code) {
    resolve({ error: tMain('main.messages.cloud.noCode') })
    return true
  }

  resolve({ code, state })
  return true
}

async function connect(provider: CloudProviderDto): Promise<CloudConnectResult> {
  // Spec 010 KL-1: a provider this build does not offer (Google Drive in a packaged build) never starts a sign-in.
  if (!getCloudProviderAvailability()[provider].available) {
    return { ok: false, errorMessage: tMain('main.messages.cloud.unavailable') }
  }
  const kit = getKits()[provider]
  const state = randomUUID()
  const { codeVerifier, codeChallenge } = await pkceGenerators[provider]()
  const authUrl = kit.getAuthorizationUrl(state, codeChallenge)

  // Google Drive: loopback HTTP server (RFC 8252) — required by its Desktop-app OAuth policy.
  // Dropbox / OneDrive: OS deep link back through the `readmate-reader://` custom scheme.
  const result =
    provider === 'google_drive'
      ? await openGoogleOAuthViaLoopback(authUrl, state, OAUTH_CALLBACK_TIMEOUT_MS)
      : await openOAuthExternal(authUrl, state)
  if ('error' in result) {
    return { ok: false, errorMessage: result.error }
  }

  try {
    await kit.exchangeCode(result.code, codeVerifier)
    return { ok: true }
  } catch (err) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) }
  }
}

async function disconnect(provider: CloudProviderDto): Promise<OkResult> {
  await getKits()[provider].revoke()
  return { ok: true }
}

async function getAccessToken(provider: CloudProviderDto): Promise<string | null> {
  return getKits()[provider].getValidAccessToken()
}

/** The raw id/path each provider's download API expects, recovered from the catalog entry. */
function remoteIdFor(provider: CloudProviderDto, entry: CloudCatalogEntryDto): string {
  if (provider === 'dropbox' && entry.downloadUrl) {
    return entry.downloadUrl
  }
  if (provider === 'google_drive') {
    if (entry.externalId.startsWith('google_drive_')) {
      return entry.externalId.slice('google_drive_'.length)
    }
    if (entry.externalId.startsWith('gdrive_')) {
      return entry.externalId.slice('gdrive_'.length)
    }
    return entry.externalId
  }

  const prefix = `${provider}_`
  return entry.externalId.startsWith(prefix)
    ? entry.externalId.slice(prefix.length)
    : entry.externalId
}

/**
 * Sends progress ticks back to the requesting window; a no-op once it's gone.
 * Falls back to the catalog entry's `fileSizeBytes` (already fetched from the
 * provider's metadata during sync) when the download response has no
 * `Content-Length`, so the ring can stay determinate even then.
 */
function progressSenderFor(
  sender: WebContents,
  provider: CloudProviderDto,
  entry: CloudCatalogEntryDto,
): DownloadProgressListener {
  const fallbackTotal =
    entry.fileSizeBytes != null && entry.fileSizeBytes > 0 ? entry.fileSizeBytes : null
  return (receivedBytes, totalBytes) => {
    if (sender.isDestroyed()) return
    const payload: CloudDownloadProgressDto = {
      externalId: entry.externalId,
      sourceProvider: provider,
      receivedBytes,
      totalBytes: totalBytes ?? fallbackTotal,
    }
    sender.send(CloudChannels.downloadProgress, payload)
  }
}

type DownloadOutcome = 'done' | 'cancelled'

/**
 * Runs a provider download and settles early on user cancel (`signal`). Spec 021: the guarded fetch owns the time
 * limits (no response / no data), so there is no idle timer here any more; the signal also aborts the request. A
 * download that does not stop at once keeps running in the background: `settled` resolves once it really finishes, so
 * its temp dir can go then.
 */
function raceDownload(
  start: (onProgress: DownloadProgressListener) => Promise<unknown>,
  onProgress: DownloadProgressListener,
  signal: AbortSignal,
): { outcome: Promise<DownloadOutcome>; settled: Promise<void> } {
  let decided = false
  let resolveOutcome!: (value: DownloadOutcome) => void
  let rejectOutcome!: (err: unknown) => void
  const outcome = new Promise<DownloadOutcome>((resolve, reject) => {
    resolveOutcome = resolve
    rejectOutcome = reject
  })

  const decide = (apply: () => void) => {
    if (decided) return
    decided = true
    signal.removeEventListener('abort', onAbort)
    apply()
  }
  const onAbort = () => decide(() => resolveOutcome('cancelled'))

  if (signal.aborted) {
    decide(() => resolveOutcome('cancelled'))
    return { outcome, settled: Promise.resolve() }
  }
  signal.addEventListener('abort', onAbort, { once: true })

  let download: Promise<unknown>
  try {
    download = start((receivedBytes, totalBytes) => {
      if (decided) return
      try {
        onProgress(receivedBytes, totalBytes)
      } catch {
        // A failing progress listener must never break the download.
      }
    })
  } catch (err) {
    download = Promise.reject(err)
  }
  const settled = download.then(
    () => decide(() => resolveOutcome('done')),
    (err: unknown) => decide(() => rejectOutcome(err)),
  )
  return { outcome, settled }
}

/**
 * Spec 021 (FR-004, FR-005): the result of a download that threw. A dead connection is decided by the reachability
 * check — nothing reachable → `offline` (the queue job waits, `downloadStarted` says whether an attempt counts); only
 * this provider → `server_unreachable`. An expired session → `not_connected`. Anything else the provider refused →
 * `http_status`. Never a raw error text.
 */
async function downloadFailure(err: unknown, title: string): Promise<CloudDownloadResult> {
  const connection = isNetworkFailureError(err) ? err : connectionFailureOf(err)
  if (connection) {
    const verdict = await resolveFailure(connection.failure)
    if (verdict.kind === 'cancelled') return cancelledResult()
    if (verdict.kind === 'offline') {
      return { ...importFailure('offline', tMain('main.messages.import.offline')), downloadStarted: verdict.started }
    }
    if (verdict.reason === 'server_unreachable') {
      return importFailure('server_unreachable', tMain('main.messages.import.serverUnreachable'))
    }
    return importFailure('http_status', tMain('main.messages.cloud.downloadFailed', { title }))
  }
  const code = (err as { code?: unknown } | null)?.code
  if (code === 'TOKEN_EXPIRED') return importFailure('not_connected', tMain('main.messages.cloud.notConnected'))
  return importFailure('http_status', tMain('main.messages.cloud.downloadFailed', { title }))
}

function cloudCancelKey(externalId: string): string {
  return `cloud:${externalId}`
}

async function downloadAndImport(
  provider: CloudProviderDto,
  entry: CloudCatalogEntryDto,
  sender: WebContents,
): Promise<CloudDownloadResult> {
  const store = getLibraryStore()
  const existing = await store.findByProviderAndExternalId(provider, entry.externalId)
  if (existing) {
    // Same file already downloaded from this provider: same conflict UX as a SHA-256 duplicate.
    return duplicateResult(existing.id)
  }

  // `entry` comes from the renderer, so it is never trusted for anything path-like: the DTO carries
  // no local path, Main only fetches through the provider's authenticated API into its own temp
  // dir, and the extension is checked before it becomes part of a file name.
  const kit = getKits()[provider]
  let accessToken: string | null
  try {
    accessToken = await kit.getValidAccessToken()
  } catch (err) {
    console.warn('[cloud] could not get an access token', err)
    accessToken = null
  }
  if (!accessToken) {
    return importFailure(
      'not_connected',
      tMain('main.messages.cloud.notConnected'),
    )
  }
  const token = accessToken

  const ext = entry.formatHint?.replace(/^\./, '').toLowerCase()
  if (!ext || !isSupportedExtension(`.${ext}`)) {
    return importFailure('unsupported_format', tMain('main.messages.cloud.unknownFormat'))
  }

  let tempDir: string
  try {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'reading-book-cloud-'))
  } catch (err) {
    console.warn('[cloud] could not create a temp folder', err)
    return importFailure('save_failed', tMain('main.messages.cloud.prepareFailed'))
  }
  const removeTempDir = () => fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {})
  const safeName = sanitizeFilename(entry.title)
  const tempPath = path.join(tempDir, `${safeName}.${ext}`)
  const cancelKey = cloudCancelKey(entry.externalId)
  const controller = beginCancellable(cancelKey)
  let abandoned = false

  try {
    const { outcome, settled } = raceDownload(
      (onProgress) =>
        kit.downloadToFile(token, remoteIdFor(provider, entry), tempPath, onProgress, controller.signal),
      progressSenderFor(sender, provider, entry),
      controller.signal,
    )

    let result: DownloadOutcome
    try {
      result = await outcome
    } catch (err) {
      console.warn('[cloud] download failed', err)
      return await downloadFailure(err, entry.title)
    }

    if (result !== 'done') {
      // The provider call may still be finishing: clean its temp dir up once it does.
      abandoned = true
      void settled.finally(removeTempDir)
      return cancelledResult()
    }

    endCancellable(cancelKey, controller)
    return await importDownloadedFile(tempPath, {
      sourceProvider: provider,
      externalId: entry.externalId,
    })
  } finally {
    endCancellable(cancelKey, controller)
    if (!abandoned) await removeTempDir()
  }
}

/** Handlers for cloud:* — OAuth connect/disconnect + lazy download-to-import. */
export function registerCloudIpc(): void {
  ipcMain.removeHandler(CloudChannels.connect)
  ipcMain.handle(
    CloudChannels.connect,
    (_event, provider: unknown): Promise<CloudConnectResult> =>
      isCloudProvider(provider)
        ? connect(provider)
        : Promise.resolve({ ok: false, errorMessage: tMain('main.messages.cloud.unknownProvider') }),
  )

  ipcMain.removeHandler(CloudChannels.disconnect)
  ipcMain.handle(
    CloudChannels.disconnect,
    (_event, provider: unknown): Promise<OkResult> =>
      isCloudProvider(provider) ? disconnect(provider) : Promise.resolve({ ok: false }),
  )

  ipcMain.removeHandler(CloudChannels.getAccessToken)
  ipcMain.handle(
    CloudChannels.getAccessToken,
    (_event, provider: unknown): Promise<string | null> =>
      isCloudProvider(provider) ? getAccessToken(provider) : Promise.resolve(null),
  )

  ipcMain.removeHandler(CloudChannels.downloadAndImport)
  ipcMain.handle(
    CloudChannels.downloadAndImport,
    (event, provider: unknown, entry: unknown): Promise<CloudDownloadResult> => {
      if (!isCloudProvider(provider) || !entry || typeof entry !== 'object') {
        return Promise.resolve({ ok: false, bookId: null, errorMessage: tMain('main.messages.common.invalidRequest') })
      }
      const value = entry as Partial<CloudCatalogEntryDto>
      if (
        typeof value.externalId !== 'string' ||
        !value.externalId ||
        typeof value.title !== 'string'
      ) {
        return Promise.resolve({ ok: false, bookId: null, errorMessage: tMain('main.messages.common.invalidRequest') })
      }
      return downloadAndImport(provider, value as CloudCatalogEntryDto, event.sender).catch(
        (err: unknown): CloudDownloadResult => {
          console.warn('[cloud] download-and-import failed', err)
          return importFailure('save_failed', tMain('main.messages.cloud.importFailed', { title: value.title ?? '' }))
        },
      )
    },
  )

  ipcMain.removeHandler(CloudChannels.getProviderAvailability)
  ipcMain.handle(
    CloudChannels.getProviderAvailability,
    (): CloudProviderAvailabilityDto => getCloudProviderAvailability(),
  )

  ipcMain.removeHandler(CloudChannels.cancelDownload)
  ipcMain.handle(
    CloudChannels.cancelDownload,
    (_event, externalId: unknown): OkResult => ({
      ok: typeof externalId === 'string' && cancelInFlight(cloudCancelKey(externalId)),
    }),
  )
}
