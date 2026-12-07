/**
 * 020-7 spike stub of `../host-adapters/translation` for translation.worker.ts: each model load is a promise the spike
 * settles by hand; disposals are recorded.
 */
const registry = (globalThis.__translationSpike ??= { workers: [] })
registry.loads = []
registry.disposed = []

export function createTransformersTranslationEngineLoader() {
  return ({ modelId, onProgress }) =>
    new Promise((resolve, reject) => {
      const load = {
        modelId,
        progress: (event) => onProgress?.(event),
        finish: () =>
          resolve({
            translate: async (segments) => segments.map((s) => `[${modelId}] ${s}`),
            dispose: async () => {
              registry.disposed.push(modelId)
            },
          }),
        fail: (error) => reject(error),
      }
      registry.loads.push(load)
      onProgress?.({ status: 'initiate', file: 'config.json' })
    })
}

export async function isTranslationModelCached() {
  return true
}
