/**
 * Spec 016 (FR-013 / FR-013a, SC-006, research R11): at startup, before the IPC handlers, remove what an import cut
 * short by a quit, crash or shutdown may have left — only inside the app's own folders:
 *   - `{userData}/books/{uuid}/` folders that no `books` row points into (a `.partial` ZIP folder is left to the ZIP
 *     importer's own sweep);
 *   - `{userData}/covers/*` files no `books.cover_path` references;
 *   - download temp folders `{tmp}/reading-book-*` older than one hour.
 * Spec 021 (FR-007, SC-002, research R8) adds what a lost connection, quit or crash may leave of a download:
 *   - URL download temp files `{tmp}/rb-import-*` older than one hour (the OS temp folder may be shared);
 *   - speech-model download folders `{userData}/transcription-models/.partial-*`, at once (only this app writes there);
 *   - transformers.js writes in progress `{userData}/models/**` + `*.tmp.*` files, at once. Nothing else under
 *     `models/` is touched.
 * A referenced book's file lives outside these folders and is never looked at.
 */
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { getDatabase } from '../persistence/db'
import { getBooksSandboxPath, getCoversPath } from './sandbox'

const TEMP_PREFIX = 'reading-book-'
/** Spec 021: the URL fetcher's temp file (`http-url-fetcher.ts`). */
const URL_TEMP_FILE_PREFIX = 'rb-import-'
/** Spec 021: the speech-model manager's download folder (`transcription/model-manager.ts`). */
const SPEECH_PARTIAL_PREFIX = '.partial-'
/** Spec 021: a transformers.js file still being written (`<name>.tmp.<random>`). */
const MODEL_TEMP_RE = /\.tmp\./
/** How deep the translation models folder is walked (`models/<org>/<model>/onnx/<file>` is 4). */
const MODEL_WALK_DEPTH = 8
const TEMP_MAX_AGE_MS = 60 * 60 * 1000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const norm = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))

export type SweepReport = {
  bookDirs: number
  covers: number
  tempDirs: number
  /** Spec 021: `{tmp}/rb-import-*` files. */
  tempFiles: number
  /** Spec 021: `transcription-models/.partial-*` folders. */
  speechPartials: number
  /** Spec 021: `models/**` `*.tmp.*` files. */
  modelTempFiles: number
}

export type SweepSources = {
  /** `books.file_path` and `books.cover_path` of every row. */
  rows: () => { filePath: string | null; coverPath: string | null }[]
  booksDir: string
  coversDir: string
  tempDir: string
  /** Spec 021: `{userData}/transcription-models`. */
  transcriptionModelsDir: string
  /** Spec 021: `{userData}/models` (translation models). */
  translationModelsDir: string
  now: number
}

/** Spec 021: removes `*.tmp.*` files under `dir` (walks folders only, never follows links, bounded depth). */
async function removeModelTempFiles(dir: string, depth: number): Promise<number> {
  if (depth < 0) return 0
  let removed = 0
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) removed += await removeModelTempFiles(full, depth - 1)
    else if (entry.isFile() && MODEL_TEMP_RE.test(entry.name)) {
      await fsp.rm(full, { force: true }).then(
        () => (removed += 1),
        () => {},
      )
    }
  }
  return removed
}

export async function sweepImportLeftovers(sources?: Partial<SweepSources>): Promise<SweepReport> {
  const s: SweepSources = {
    rows: () =>
      getDatabase()
        .prepare('SELECT file_path AS filePath, cover_path AS coverPath FROM books')
        .all() as { filePath: string | null; coverPath: string | null }[],
    booksDir: getBooksSandboxPath(),
    coversDir: getCoversPath(),
    tempDir: os.tmpdir(),
    transcriptionModelsDir: path.join(path.dirname(getBooksSandboxPath()), 'transcription-models'),
    translationModelsDir: path.join(path.dirname(getBooksSandboxPath()), 'models'),
    now: Date.now(),
    ...sources,
  }
  const report: SweepReport = { bookDirs: 0, covers: 0, tempDirs: 0, tempFiles: 0, speechPartials: 0, modelTempFiles: 0 }
  let rows: { filePath: string | null; coverPath: string | null }[]
  try {
    rows = s.rows()
  } catch (err) {
    console.warn('[import-sweep] could not read the library; nothing removed', err)
    return report
  }
  const usedDirs = new Set(rows.filter((r) => r.filePath).map((r) => norm(path.dirname(r.filePath!))))
  const usedCovers = new Set(rows.filter((r) => r.coverPath).map((r) => norm(r.coverPath!)))

  for (const name of await fsp.readdir(s.booksDir).catch(() => [] as string[])) {
    if (!UUID_RE.test(name)) continue // only `{uuid}` folders the importer creates
    const dir = path.join(s.booksDir, name)
    if (usedDirs.has(norm(dir))) continue
    const entries = await fsp.readdir(dir).catch(() => null)
    if (!entries || entries.some((e) => e.endsWith('.partial'))) continue
    await fsp.rm(dir, { recursive: true, force: true }).then(
      () => (report.bookDirs += 1),
      () => {},
    )
  }

  for (const name of await fsp.readdir(s.coversDir).catch(() => [] as string[])) {
    const file = path.join(s.coversDir, name)
    if (usedCovers.has(norm(file))) continue
    const info = await fsp.stat(file).catch(() => null)
    if (!info?.isFile()) continue
    await fsp.rm(file, { force: true }).then(
      () => (report.covers += 1),
      () => {},
    )
  }

  for (const name of await fsp.readdir(s.tempDir).catch(() => [] as string[])) {
    if (name.startsWith(TEMP_PREFIX)) {
      const dir = path.join(s.tempDir, name)
      const info = await fsp.stat(dir).catch(() => null)
      if (!info?.isDirectory() || s.now - info.mtimeMs < TEMP_MAX_AGE_MS) continue
      await fsp.rm(dir, { recursive: true, force: true }).then(
        () => (report.tempDirs += 1),
        () => {},
      )
    } else if (name.startsWith(URL_TEMP_FILE_PREFIX)) {
      const file = path.join(s.tempDir, name)
      const info = await fsp.lstat(file).catch(() => null)
      if (!info?.isFile() || s.now - info.mtimeMs < TEMP_MAX_AGE_MS) continue
      await fsp.rm(file, { force: true }).then(
        () => (report.tempFiles += 1),
        () => {},
      )
    }
  }

  for (const name of await fsp.readdir(s.transcriptionModelsDir).catch(() => [] as string[])) {
    if (!name.startsWith(SPEECH_PARTIAL_PREFIX)) continue
    const dir = path.join(s.transcriptionModelsDir, name)
    const info = await fsp.lstat(dir).catch(() => null)
    if (!info?.isDirectory()) continue
    await fsp.rm(dir, { recursive: true, force: true }).then(
      () => (report.speechPartials += 1),
      () => {},
    )
  }

  report.modelTempFiles = await removeModelTempFiles(s.translationModelsDir, MODEL_WALK_DEPTH)
  return report
}
