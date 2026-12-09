/**
 * Spec 021 (FR-013, research R6, data-model "Queue snapshot"): Desktop keeps its URL / cloud import jobs across launches.
 *
 * `importQueue:load` / `importQueue:save` back the same `api.importQueue` group the phone has (spec 016). The file is
 * `{userData}/import-queue.json`, written atomically. The snapshot comes from the renderer, so every job is checked
 * here and rebuilt field by field: only `url` / `cloud` jobs in `waiting` / `running` / `failed` are kept (a Desktop
 * pick id does not survive a restart), at most `MAX_KEPT_NETWORK_JOBS`; an invalid job is dropped, never the whole
 * file. Nothing here is a path, a token or book content.
 */
import { ipcMain } from 'electron'
import type { QueueSnapshot, QueueSnapshotJob } from '@core'
import { MAX_DOWNLOAD_ATTEMPTS, MAX_KEPT_NETWORK_JOBS } from '@core/config'
import { readJsonPrefsFile, writeJsonPrefsFile } from '../prefs/json-prefs-file'
import type { OkResult } from './api-types'
import { ImportQueueChannels } from './channels'

export const IMPORT_QUEUE_FILE = 'import-queue.json'

const MAX_URL_CHARS = 2048
const MAX_TEXT_CHARS = 1024
const KEPT_STATES: ReadonlySet<string> = new Set(['waiting', 'running', 'failed'])
const PROVIDERS: ReadonlySet<string> = new Set(['google_drive', 'dropbox', 'onedrive'])

const isText = (v: unknown, max = MAX_TEXT_CHARS): v is string => typeof v === 'string' && v.length > 0 && v.length <= max
const isOptionalText = (v: unknown): boolean => v === undefined || (typeof v === 'string' && v.length <= MAX_TEXT_CHARS)
const isSize = (v: unknown): v is number | null =>
  v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)

function httpsUrl(v: unknown): string | null {
  if (!isText(v, MAX_URL_CHARS)) return null
  try {
    return new URL(v).protocol === 'https:' ? v : null
  } catch {
    return null
  }
}

function sourceOf(raw: unknown): QueueSnapshotJob['source'] | null {
  if (typeof raw !== 'object' || raw === null) return null
  const s = raw as Record<string, unknown>
  if (s.kind === 'url') {
    const url = httpsUrl(s.url)
    return url ? { kind: 'url', url } : null
  }
  if (s.kind === 'cloud') {
    if (typeof s.provider !== 'string' || !PROVIDERS.has(s.provider)) return null
    if (!isText(s.externalId) || !isText(s.title)) return null
    // A catalogue entry may have no format hint: the job keeps '' (the importer detects the format).
    if (typeof s.formatHint !== 'string' || s.formatHint.length > MAX_TEXT_CHARS) return null
    if (!isOptionalText(s.remoteRef)) return null
    if (s.sizeBytes !== undefined && !isSize(s.sizeBytes)) return null
    return {
      kind: 'cloud',
      provider: s.provider as 'google_drive' | 'dropbox' | 'onedrive',
      externalId: s.externalId,
      title: s.title,
      formatHint: s.formatHint,
      ...(typeof s.remoteRef === 'string' ? { remoteRef: s.remoteRef } : {}),
      ...(s.sizeBytes !== undefined ? { sizeBytes: s.sizeBytes as number | null } : {}),
    }
  }
  return null // pick / zip jobs are never kept on Desktop
}

function jobOf(raw: unknown): QueueSnapshotJob | null {
  if (typeof raw !== 'object' || raw === null) return null
  const j = raw as Record<string, unknown>
  if (!isText(j.id) || !isText(j.name) || typeof j.state !== 'string' || !KEPT_STATES.has(j.state)) return null
  if (!isSize(j.sizeBytes)) return null
  if (typeof j.queuedAt !== 'number' || !Number.isFinite(j.queuedAt)) return null
  const attempts = j.attempts === undefined ? 0 : j.attempts
  if (typeof attempts !== 'number' || !Number.isInteger(attempts) || attempts < 0 || attempts > MAX_DOWNLOAD_ATTEMPTS) return null
  const source = sourceOf(j.source)
  if (!source) return null
  return {
    id: j.id,
    batchId: null,
    source,
    name: j.name,
    sizeBytes: j.sizeBytes,
    state: j.state as QueueSnapshotJob['state'],
    queuedAt: j.queuedAt,
    attempts,
  }
}

/** The kept jobs of an untrusted snapshot, or null when it is not a version-1 snapshot at all. */
export function sanitizeQueueSnapshot(raw: unknown): QueueSnapshot | null {
  if (typeof raw !== 'object' || raw === null) return null
  const s = raw as { version?: unknown; jobs?: unknown }
  if (s.version !== 1 || !Array.isArray(s.jobs)) return null
  const jobs: QueueSnapshotJob[] = []
  for (const item of s.jobs) {
    if (jobs.length >= MAX_KEPT_NETWORK_JOBS) break
    const job = jobOf(item)
    if (job) jobs.push(job)
  }
  return { version: 1, jobs }
}

export function registerImportQueueIpc(): void {
  ipcMain.removeHandler(ImportQueueChannels.load)
  ipcMain.handle(ImportQueueChannels.load, (): QueueSnapshot | null => sanitizeQueueSnapshot(readJsonPrefsFile(IMPORT_QUEUE_FILE)))

  ipcMain.removeHandler(ImportQueueChannels.save)
  ipcMain.handle(ImportQueueChannels.save, (_event, raw: unknown): OkResult => {
    const snapshot = sanitizeQueueSnapshot(raw)
    if (!snapshot) return { ok: false }
    try {
      writeJsonPrefsFile(IMPORT_QUEUE_FILE, snapshot)
      return { ok: true }
    } catch (err) {
      console.warn('[import-queue] could not save the queue', err)
      return { ok: false }
    }
  })
}
