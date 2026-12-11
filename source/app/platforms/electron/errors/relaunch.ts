/**
 * Spec 024 (FR-021): "Restart the app". The normal quit path (`quitApp` → before-quit → the window's close handler)
 * already saves the reading session before the window closes; `app.relaunch()` only schedules the new start.
 */
import { app, type BrowserWindow } from 'electron'
import { quitApp } from '../background/background-mode'

export async function relaunchApp(_window: BrowserWindow | null): Promise<void> {
  app.relaunch()
  quitApp()
}
