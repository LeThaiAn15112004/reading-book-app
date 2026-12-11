import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import { isSafeExternalUrl } from '@core'
import type {
  AppInfo,
  GoogleOAuthClientConfigDto,
  OkResult,
  SnapshotRegionDto,
} from './api-types'
import { AppChannels } from './channels'
import { applyChromeThemeToWindow } from '../theme/titlebar-overlay'
import { loadGoogleOAuthClientConfig } from '../config/google-oauth-config'
import { isTranscriptionPlatformSupported } from '../transcription/ffmpeg-artifacts'
import { handleSetUiLanguage } from '../i18n/main-i18n'
import { isTimingEnabled, recordRendererTiming } from '../perf/timing-log'
import { setReaderOpening } from '../perf/reader-opening-gate'
import { recordRendererError } from '../errors/error-log-file'
import { relaunchApp } from '../errors/relaunch'

function windowFromEvent(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

/** Renderer input is untrusted: keep only a well-formed, positive-size rectangle. */
function toSnapshotRegion(input: unknown): SnapshotRegionDto | null {
  if (!input || typeof input !== 'object') return null
  const { x, y, width, height } = input as Record<string, unknown>
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return null
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

function notifyFullscreen(win: BrowserWindow, fullscreen: boolean): void {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send(AppChannels.fullscreenChanged, fullscreen)
}

/** Smoke / health IPC for G0 acceptance (`ping` / `getAppInfo`). */
export function registerAppIpc(): void {
  ipcMain.removeHandler(AppChannels.ping)
  ipcMain.handle(AppChannels.ping, (): 'pong' => 'pong')

  ipcMain.removeHandler(AppChannels.getAppInfo)
  ipcMain.handle(AppChannels.getAppInfo, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    transcriptionSupported: isTranscriptionPlatformSupported(),
  }))

  ipcMain.removeHandler(AppChannels.getGoogleOAuthConfig)
  ipcMain.handle(
    AppChannels.getGoogleOAuthConfig,
    (): GoogleOAuthClientConfigDto | null => loadGoogleOAuthClientConfig(),
  )

  ipcMain.removeHandler(AppChannels.setChromeTheme)
  ipcMain.handle(
    AppChannels.setChromeTheme,
    (event, theme: unknown): OkResult => {
      const win = windowFromEvent(event)
      if (!win) return { ok: false }
      applyChromeThemeToWindow(win, theme)
      return { ok: true }
    },
  )

  // Spec 012: App Language preference from the renderer (untrusted input; nothing changes on a bad value).
  ipcMain.removeHandler(AppChannels.setUiLanguage)
  ipcMain.handle(AppChannels.setUiLanguage, (_event, preference: unknown) => handleSetUiLanguage(preference))

  ipcMain.removeHandler(AppChannels.getFullscreen)
  ipcMain.handle(AppChannels.getFullscreen, (event): boolean => {
    return windowFromEvent(event)?.isFullScreen() ?? false
  })

  ipcMain.removeHandler(AppChannels.setFullscreen)
  ipcMain.handle(
    AppChannels.setFullscreen,
    (
      event,
      value: unknown,
    ): { ok: boolean; fullscreen: boolean } => {
      const win = windowFromEvent(event)
      if (!win) return { ok: false, fullscreen: false }
      win.setFullScreen(Boolean(value))
      const fullscreen = win.isFullScreen()
      return { ok: true, fullscreen }
    },
  )

  ipcMain.removeHandler(AppChannels.toggleFullscreen)
  ipcMain.handle(
    AppChannels.toggleFullscreen,
    (event): { ok: boolean; fullscreen: boolean } => {
      const win = windowFromEvent(event)
      if (!win) return { ok: false, fullscreen: false }
      const fullscreen = !win.isFullScreen()
      win.setFullScreen(fullscreen)
      return { ok: true, fullscreen }
    },
  )

  ipcMain.removeHandler(AppChannels.openExternalLink)
  ipcMain.handle(AppChannels.openExternalLink, async (_event, url: unknown): Promise<OkResult> => {
    // Renderer input is untrusted: only http(s) / mailto, bounded, no whitespace or control chars.
    if (!isSafeExternalUrl(url)) return { ok: false }
    try {
      await shell.openExternal(url)
      return { ok: true }
    } catch {
      return { ok: false }
    }
  })

  // Spec 016: developer step timing (READMATE_TIMING=1). The renderer's lines are untrusted and re-validated.
  ipcMain.removeHandler(AppChannels.getTimingEnabled)
  ipcMain.handle(AppChannels.getTimingEnabled, (): boolean => isTimingEnabled())

  ipcMain.removeHandler(AppChannels.recordTiming)
  ipcMain.handle(AppChannels.recordTiming, (_event, line: unknown): OkResult => ({ ok: recordRendererTiming(line) }))

  // Spec 024: one caught error from the renderer (untrusted, re-validated) → the local log only.
  ipcMain.removeHandler(AppChannels.reportError)
  ipcMain.handle(AppChannels.reportError, (_event, error: unknown): OkResult => ({ ok: recordRendererError(error) }))

  // Spec 024 (FR-021): "Restart the app" — save the session first, then relaunch.
  ipcMain.removeHandler(AppChannels.relaunch)
  ipcMain.handle(AppChannels.relaunch, (event): OkResult => {
    void relaunchApp(windowFromEvent(event))
    return { ok: true }
  })

  // Spec 016 (FR-015): background work in Main waits for the opening book's first page (≤ 10 s).
  ipcMain.removeHandler(AppChannels.setReaderOpening)
  ipcMain.handle(AppChannels.setReaderOpening, (_event, input: unknown): OkResult => ({ ok: setReaderOpening(input) }))

  ipcMain.removeHandler(AppChannels.captureSnapshot)
  ipcMain.handle(
    AppChannels.captureSnapshot,
    async (event, input: unknown): Promise<OkResult> => {
      const region = toSnapshotRegion(input)
      const win = windowFromEvent(event)
      if (!region || !win || win.isDestroyed()) return { ok: false }
      try {
        const image = await win.webContents.capturePage(region)
        if (image.isEmpty()) return { ok: false }
        clipboard.writeImage(image)
        return { ok: true }
      } catch {
        return { ok: false }
      }
    },
  )
}

/**
 * Esc exits fullscreen (works even when focus is inside an EPUB iframe) and fullscreen changes are
 * pushed to the renderer. The *toggle* key is no longer handled here: Toggle Fullscreen is a
 * customizable renderer shortcut (`view.toggleFullscreen`, F11 by default) that calls
 * `AppChannels.toggleFullscreen`, so a second F11 handler would toggle twice.
 */
export function installFullscreenShortcuts(target: BrowserWindow): void {
  target.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    if (input.key === 'Escape' && target.isFullScreen()) {
      target.setFullScreen(false)
      event.preventDefault()
    }
  })

  target.on('enter-full-screen', () => {
    notifyFullscreen(target, true)
  })
  target.on('leave-full-screen', () => {
    notifyFullscreen(target, false)
  })
}
