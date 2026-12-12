/**
 * Mac App Store sandbox (docs/implementation_plan/mac_app_store_packaging.md §4.1): a file the user picked in a
 * dialog is readable only until the app quits. A security-scoped bookmark kept from that dialog opens it again, so
 * referenced books stay referenced. Every other build does nothing here.
 *
 * Bookmarks are kept by absolute path in `{userData}/file-bookmarks.json`. Access is started the first time a path is
 * needed (`resolveBookFile`) and kept for the life of the process: the book's watcher, workers and writer all use it.
 */
import { app } from 'electron'
import path from 'node:path'
import { readJsonPrefsFile, writeJsonPrefsFile } from '../prefs/json-prefs-file'

const BOOKMARKS_FILE = 'file-bookmarks.json'

let bookmarks: Record<string, string> | null = null
const started = new Set<string>()

export function isMacSandbox(): boolean {
  return process.mas === true
}

/** Spread into the options of every dialog whose file is opened again after a restart. */
export function bookmarkDialogOptions(): { securityScopedBookmarks?: boolean } {
  return isMacSandbox() ? { securityScopedBookmarks: true } : {}
}

function load(): Record<string, string> {
  if (bookmarks) return bookmarks
  bookmarks = {}
  const raw = readJsonPrefsFile(BOOKMARKS_FILE)
  if (raw && typeof raw === 'object') {
    for (const [file, bookmark] of Object.entries(raw)) if (typeof bookmark === 'string') bookmarks[file] = bookmark
  }
  return bookmarks
}

/** Keeps the bookmarks of a dialog result (`bookmarks[i]` belongs to `filePaths[i]`). */
export function rememberFileAccess(picked: { filePaths: string[]; bookmarks?: string[] }): void {
  if (!isMacSandbox() || !picked.bookmarks?.length) return
  const all = load()
  picked.filePaths.forEach((filePath, i) => {
    const bookmark = picked.bookmarks?.[i]
    if (!bookmark) return
    const key = path.resolve(filePath)
    all[key] = bookmark
    // The dialog itself grants access for this run.
    started.add(key)
  })
  try {
    writeJsonPrefsFile(BOOKMARKS_FILE, all)
  } catch (err) {
    console.warn('[file-access] bookmarks not saved', err)
  }
}

/** Call before touching a user's file. A path without a bookmark is left alone (the read then fails as usual). */
export function ensureFileAccess(filePath: string): void {
  if (!isMacSandbox()) return
  const key = path.resolve(filePath)
  if (started.has(key)) return
  const bookmark = load()[key]
  if (!bookmark) return
  try {
    app.startAccessingSecurityScopedResource(bookmark)
    started.add(key)
  } catch (err) {
    console.warn('[file-access] bookmark no longer opens', err)
  }
}
