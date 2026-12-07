/**
 * Spec 020-7 (T030, `contracts/host-translation-models.md`): `{documents}/translation-models.json`, the host-owned record
 * of the translation model download line and each model's state, so a download survives the app being closed (FR-018e).
 *
 * - Written atomically (temp file, then move).
 * - A missing or unreadable file reads as empty.
 * - On read, a `ready` model whose files are missing or have the wrong size falls back to `missing` (it is dropped):
 *   the hash was checked when the file was downloaded, so the size is enough here.
 *
 * Plain TypeScript (no React Native import): the vitest suite runs it on Node with a fake file system.
 */
import type { HostFs } from './file-service'

export const MODELS_STATE_FILE = 'translation-models.json'
/** Ready model files: `models/{org}/{name}/{file}` (the computer's cache layout). */
export const MODELS_DIR = 'models'
/** Files being downloaded: `models/.partial/{org}/{name}/{file}` — never served. */
export const PARTIAL_DIR = 'models/.partial'

export type StoredModelState = 'waiting' | 'downloading' | 'paused' | 'ready' | 'missing'

export interface StoredModelFile {
  path: string
  sizeBytes: number
  sha256: string
}

export interface StoredModel {
  revision: string
  files: StoredModelFile[]
  state: StoredModelState
  pausedBecause: 'background' | 'offline' | null
  doneBytes: number
  /** Why the model fell back to `missing` (Retry), or was set aside for space. */
  failed: { reason: 'hash_mismatch' | 'http_4xx' | 'no_space' } | null
}

export interface ModelsStateFile {
  version: 1
  /** Confirmed order; the head is the one downloading. */
  line: string[]
  models: Record<string, StoredModel>
}

export type ModelsFileFs = Pick<HostFs, 'fileSize' | 'readRange' | 'writeFile' | 'move' | 'remove'>

export function emptyModelsState(): ModelsStateFile {
  return { version: 1, line: [], models: {} }
}

export const readyFilePath = (modelId: string, file: string) => `${MODELS_DIR}/${modelId}/${file}`
export const partialFilePath = (modelId: string, file: string) => `${PARTIAL_DIR}/${modelId}/${file}`

const STATES: readonly string[] = ['waiting', 'downloading', 'paused', 'ready', 'missing']
const REASONS: readonly string[] = ['hash_mismatch', 'http_4xx', 'no_space']

function sanitizeModel(raw: unknown): StoredModel | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  if (typeof m.revision !== 'string' || !Array.isArray(m.files) || typeof m.state !== 'string' || !STATES.includes(m.state)) return null
  const files: StoredModelFile[] = []
  for (const f of m.files) {
    if (!f || typeof f !== 'object') return null
    const file = f as Record<string, unknown>
    if (typeof file.path !== 'string' || typeof file.sizeBytes !== 'number' || typeof file.sha256 !== 'string') return null
    files.push({ path: file.path, sizeBytes: file.sizeBytes, sha256: file.sha256 })
  }
  const failedReason = (m.failed as { reason?: unknown } | null | undefined)?.reason
  return {
    revision: m.revision,
    files,
    state: m.state as StoredModelState,
    pausedBecause: m.pausedBecause === 'background' || m.pausedBecause === 'offline' ? m.pausedBecause : null,
    doneBytes: typeof m.doneBytes === 'number' && m.doneBytes >= 0 ? m.doneBytes : 0,
    failed: typeof failedReason === 'string' && REASONS.includes(failedReason) ? { reason: failedReason as 'hash_mismatch' } : null,
  }
}

/** Reads the state file; missing / corrupt → empty; a `ready` model with a missing or wrong-size file is dropped. */
export function readModelsState(fs: ModelsFileFs): ModelsStateFile {
  const size = fs.fileSize(MODELS_STATE_FILE)
  if (size === undefined || size === 0) return emptyModelsState()
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8').decode(fs.readRange(MODELS_STATE_FILE, 0, size)))
  } catch {
    return emptyModelsState()
  }
  if (!parsed || typeof parsed !== 'object' || (parsed as { version?: unknown }).version !== 1) return emptyModelsState()
  const raw = parsed as { line?: unknown; models?: unknown }
  const models: Record<string, StoredModel> = {}
  if (raw.models && typeof raw.models === 'object') {
    for (const [id, value] of Object.entries(raw.models as Record<string, unknown>)) {
      const model = sanitizeModel(value)
      if (!model) continue
      if (model.state === 'ready' && !model.files.every((f) => fs.fileSize(readyFilePath(id, f.path)) === f.sizeBytes)) continue
      models[id] = model
    }
  }
  const line = Array.isArray(raw.line)
    ? raw.line.filter((id, i, all): id is string => typeof id === 'string' && all.indexOf(id) === i && models[id] !== undefined && models[id]!.state !== 'ready')
    : []
  return { version: 1, line, models }
}

/** Writes the state file atomically (temp file + move). */
export async function writeModelsState(fs: ModelsFileFs, state: ModelsStateFile): Promise<void> {
  const tmp = `${MODELS_STATE_FILE}.tmp`
  fs.writeFile(tmp, new TextEncoder().encode(JSON.stringify(state)))
  fs.remove(MODELS_STATE_FILE)
  await fs.move(tmp, MODELS_STATE_FILE)
}
