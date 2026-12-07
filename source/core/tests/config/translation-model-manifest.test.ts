import { describe, expect, it } from 'vitest'
import { MODEL_FILE_SET } from '../../src/app-models/phone-translation'
import { TRANSLATION_MODEL_MANIFEST } from '../../src/config/translation-model-manifest'
import { NLLB_MODEL_ID, TRANSLATION_LANGUAGES, resolveTranslationRoute } from '../../src/services/translation'

/** Every model the computer can route to (020-7 research R2): the pair models and NLLB. */
function everyModelId(): string[] {
  const ids = new Set<string>([NLLB_MODEL_ID])
  for (const from of TRANSLATION_LANGUAGES) {
    for (const to of TRANSLATION_LANGUAGES) {
      if (from.code === to.code) continue
      const route = resolveTranslationRoute(from.code, to.code)
      if (route) ids.add(route.modelId)
    }
  }
  return [...ids].sort()
}

describe('translation model manifest (020-7 R2)', () => {
  it('has an entry for every model the catalogue routes to, and no other', () => {
    expect(Object.keys(TRANSLATION_MODEL_MANIFEST).sort()).toEqual(everyModelId())
  })

  it('pins each entry: 40-hex revision, exactly the q8 file set, sizes, SHA-256 and the total', () => {
    for (const [id, entry] of Object.entries(TRANSLATION_MODEL_MANIFEST)) {
      expect(entry.modelId).toBe(id)
      expect(entry.revision, id).toMatch(/^[0-9a-f]{40}$/)
      expect(entry.files.map((f) => f.path).sort(), id).toEqual([...MODEL_FILE_SET].sort())
      for (const file of entry.files) {
        expect(Number.isInteger(file.sizeBytes) && file.sizeBytes >= 1, `${id}/${file.path}`).toBe(true)
        expect(file.sha256, `${id}/${file.path}`).toMatch(/^[0-9a-f]{64}$/)
      }
      expect(entry.totalBytes, id).toBe(entry.files.reduce((sum, f) => sum + f.sizeBytes, 0))
      expect(entry.multilingual, id).toBe(id === NLLB_MODEL_ID)
    }
  })

  it('opus-mt-en-vi totals between 100 and 115 MB (measured 106.6 MB on 2026-12-06)', () => {
    const total = TRANSLATION_MODEL_MANIFEST['Xenova/opus-mt-en-vi']!.totalBytes
    expect(total).toBeGreaterThanOrEqual(100 * 1024 * 1024)
    expect(total).toBeLessThanOrEqual(115 * 1024 * 1024)
  })
})
