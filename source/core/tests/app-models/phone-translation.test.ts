import { describe, expect, it } from 'vitest'
import {
  DOWNLOAD_SPACE_MARGIN_BYTES,
  MODEL_FILE_SET,
  downloadPrompt,
  modelDisplayName,
  phoneTranslationRoute,
} from '../../src/app-models/phone-translation'
import { TRANSLATION_MODEL_MANIFEST } from '../../src/config/translation-model-manifest'
import { NLLB_MODEL_ID, resolveTranslationRoute } from '../../src/services/translation'

const EN_VI = 'Xenova/opus-mt-en-vi'
const MB = 1024 * 1024

describe('phoneTranslationRoute (020-7 FR-018a / FR-018c)', () => {
  it('routes a pair with its own model to that model and its manifest entry', () => {
    const route = phoneTranslationRoute('en', 'vi', { multilingualAllowed: false })
    expect(route.kind).toBe('route')
    if (route.kind !== 'route') return
    expect(route.route).toEqual({ modelId: EN_VI, multilingual: false })
    expect(route.model).toBe(TRANSLATION_MODEL_MANIFEST[EN_VI])
  })

  it('keeps a multilingual-only pair for the computer while the flag is off', () => {
    expect(phoneTranslationRoute('vi', 'ja', { multilingualAllowed: false })).toEqual({ kind: 'computer-only' })
  })

  it('routes it to NLLB with the computer’s FLORES hints once the flag is on', () => {
    const route = phoneTranslationRoute('vi', 'ja', { multilingualAllowed: true })
    expect(route.kind).toBe('route')
    if (route.kind !== 'route') return
    expect(route.route).toEqual(resolveTranslationRoute('vi', 'ja'))
    expect(route.route).toMatchObject({ modelId: NLLB_MODEL_ID, sourceLang: 'vie_Latn', targetLang: 'jpn_Jpan' })
    expect(route.model.modelId).toBe(NLLB_MODEL_ID)
  })

  it('refuses an unknown code and the same language on both sides', () => {
    expect(phoneTranslationRoute('xx', 'vi', { multilingualAllowed: true })).toEqual({ kind: 'unsupported' })
    expect(phoneTranslationRoute('en', 'qq', { multilingualAllowed: true })).toEqual({ kind: 'unsupported' })
    expect(phoneTranslationRoute('en', 'en', { multilingualAllowed: true })).toEqual({ kind: 'unsupported' })
    expect(phoneTranslationRoute('EN', 'en', { multilingualAllowed: false })).toEqual({ kind: 'unsupported' })
  })
})

describe('downloadPrompt (020-7 FR-018, R10)', () => {
  const model = TRANSLATION_MODEL_MANIFEST[EN_VI]!

  it('uses a 200 MB margin', () => {
    expect(DOWNLOAD_SPACE_MARGIN_BYTES).toBe(200 * MB)
  })

  it('asks, with the size and whether the phone is on mobile data, when the model fits with the margin', () => {
    expect(downloadPrompt(model, { cellular: true, freeBytes: model.totalBytes + 200 * MB })).toEqual({
      kind: 'ask',
      sizeBytes: model.totalBytes,
      cellular: true,
    })
    expect(downloadPrompt(model, { cellular: false, freeBytes: 10_000 * MB })).toEqual({
      kind: 'ask',
      sizeBytes: model.totalBytes,
      cellular: false,
    })
  })

  it('says there is not enough space below the margin', () => {
    const freeBytes = model.totalBytes + 200 * MB - 1
    expect(downloadPrompt(model, { cellular: false, freeBytes })).toEqual({
      kind: 'no-space',
      sizeBytes: model.totalBytes,
      freeBytes,
    })
  })
})

describe('modelDisplayName', () => {
  it('names a pair model by its languages through the catalogue params, never a literal', () => {
    expect(modelDisplayName(EN_VI)).toEqual({
      key: 'reader.tools.translate.pairName',
      params: { source: 'English', target: 'Vietnamese' },
    })
    expect(modelDisplayName('Xenova/opus-mt-en-jap')).toEqual({
      key: 'reader.tools.translate.pairName',
      params: { source: 'English', target: 'Japanese' },
    })
  })

  it('names the multilingual model by its own key', () => {
    expect(modelDisplayName(NLLB_MODEL_ID)).toEqual({ key: 'reader.tools.translate.multilingualModel' })
  })

  it('falls back to the model id for an unknown model (never throws)', () => {
    expect(modelDisplayName('Someone/else')).toEqual({ key: 'reader.tools.translate.unknownModel', params: { id: 'Someone/else' } })
  })
})

describe('MODEL_FILE_SET', () => {
  it('is exactly the six q8 files', () => {
    expect([...MODEL_FILE_SET].sort()).toEqual(
      [
        'config.json',
        'generation_config.json',
        'tokenizer.json',
        'tokenizer_config.json',
        'onnx/encoder_model_quantized.onnx',
        'onnx/decoder_model_merged_quantized.onnx',
      ].sort(),
    )
  })
})
