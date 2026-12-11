/** Typed wrappers for app:* IPC via api. */

import { api } from '../platforms/api'
export const appApi = {
  ping: () => api.ping(),
  getAppInfo: () => api.getAppInfo(),
  getGoogleOAuthConfig: () => api.getGoogleOAuthConfig(),
  setChromeTheme: (theme: string) => api.setChromeTheme(theme),
  /**
   * Spec 012: App Language preference → Main. Never throws or rejects: Mobile has no Main (NOT_AVAILABLE_ON_PLATFORM)
   * and the renderer's own translation does not depend on the answer.
   */
  setUiLanguage: async (preference: Parameters<typeof api.setUiLanguage>[0]) => {
    try {
      return await api.setUiLanguage(preference)
    } catch {
      return null
    }
  },
  getFullscreen: () => api.getFullscreen(),
  setFullscreen: (value: boolean) => api.setFullscreen(value),
  toggleFullscreen: () => api.toggleFullscreen(),
  onFullscreenChanged: (handler: (fullscreen: boolean) => void) =>
    api.onFullscreenChanged(handler),
  /** Main asks renderer to flush reading session before close (T4.2). */
  onRequestFlushSession: (handler: () => void | Promise<void>) =>
    api.onRequestFlushSession(handler),
  /** Snapshot tool: crop `region` (viewport CSS px) and copy it to the clipboard. */
  captureSnapshot: (region: Parameters<typeof api.captureSnapshot>[0]) =>
    api.captureSnapshot(region),
  /** Open an http(s) / mailto link from a document in the OS default handler (validated in Main). */
  openExternalLink: (url: string) => api.openExternalLink(url),
  /** Spec 016: developer step timing on? Never throws (false on any failure). */
  getTimingEnabled: async (): Promise<boolean> => {
    try {
      return await api.getTimingEnabled()
    } catch {
      return false
    }
  },
  /** Spec 016 (FR-015): tell the host which book is opening (null once its first page is drawn). Never throws. */
  setReaderOpening: async (bookId: string | null): Promise<void> => {
    try {
      await api.setReaderOpening({ bookId })
    } catch {
      // best effort
    }
  },
  /** Spec 016: one step timing line → Main / the phone log. Never throws. */
  recordTiming: async (line: Parameters<typeof api.recordTiming>[0]): Promise<void> => {
    try {
      await api.recordTiming(line)
    } catch {
      // timing is best effort
    }
  },
  /** Spec 024: one caught error → the host's local log (never sent anywhere). Never throws. */
  reportError: async (error: Parameters<typeof api.reportError>[0]): Promise<void> => {
    try {
      await api.reportError(error)
    } catch {
      // logging is best effort
    }
  },
  /** Spec 024 (FR-021): "Restart the app" — the host saves the session, then restarts. Never throws. */
  relaunch: async (): Promise<void> => {
    try {
      await api.relaunch()
    } catch {
      // nothing else to do: the error page stays
    }
  },
}

export type SnapshotRegion = Parameters<typeof api.captureSnapshot>[0]
