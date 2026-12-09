/**
 * Spec 021 (US3, FR-007, research R7): removing what a translation-model download left behind when it stopped.
 *
 * transformers.js caches a model as `{modelsDir}/<org>/<name>/…`, one file at a time: a download that lost the
 * connection leaves the files that finished, which are not a usable model (`is_pipeline_cached` is false until every
 * file is there). The folder of THAT model only is removed; nothing else under `modelsDir` is touched.
 *
 * No `electron` import (the network spike runs it on a temp folder).
 */
import fs from 'node:fs/promises'
import path from 'node:path'

/** `<org>/<name>` with plain name characters only — never `..`, a separator or an absolute path. */
const MODEL_ID_RE = /^[\w.-]+\/[\w.-]+$/

export function isSafeTranslationModelId(modelId: string): boolean {
  if (!MODEL_ID_RE.test(modelId)) return false
  return modelId.split('/').every((part) => part !== '.' && part !== '..')
}

/** Removes `{modelsDir}/<org>/<name>` (and the `<org>` folder when it is left empty). False for a refused id. */
export async function removeTranslationModelFolder(modelsDir: string, modelId: string): Promise<boolean> {
  if (!isSafeTranslationModelId(modelId)) return false
  const [org, name] = modelId.split('/') as [string, string]
  const root = path.resolve(modelsDir)
  const target = path.resolve(root, org, name)
  if (path.dirname(path.dirname(target)) !== root) return false
  await fs.rm(target, { recursive: true, force: true })
  await fs.rmdir(path.dirname(target)).catch(() => {
    // Not empty (another model of the same organisation) or already gone.
  })
  return true
}
