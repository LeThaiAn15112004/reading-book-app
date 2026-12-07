/**
 * Spec 020-7 (T033, research R1 / R2): the phone's `TranslationEngineLoader` — Transformers.js (web build) on ONNX Runtime
 * Web (WASM, one thread), run inside the WebView translation worker (`translation.worker.ts`).
 *
 * Rules not to "simplify":
 * - remote models are OFF: the worker never downloads. Model files are read from the host's local server
 *   (`{baseUrl}/models/{token}/{org}/{name}/{file}`), which serves only files the host downloaded and hash-checked;
 *   a missing file fails the load (the store then shows `needs-download`).
 * - no browser cache: the files are already on the phone; a second copy in the WebView's Cache Storage would double them.
 * - one WASM thread: the WebView has no cross-origin isolation (no SharedArrayBuffer), and one thread keeps the reader
 *   responsive (SC-009b).
 *
 * Same `translate` / `dispose` as the computer's `TransformersTranslationEngine`. Takes no book data at construction.
 */
import type { ProgressInfo, TranslationPipeline } from '@huggingface/transformers'
import type { TranslationEngine, TranslationEngineLoader, TranslationEngineTranslateOptions, TranslationLoadProgress } from '@core'

export interface WebTranslationEngineOptions {
  /** The local server, `http://127.0.0.1:{port}`. */
  baseUrl: string
  /** The per-launch token of the local server. */
  token: string
  /** URLs of the bundled ONNX Runtime WASM glue and binary (Vite `?url` assets). */
  wasm: { mjs: string; wasm: string }
}

type TransformersModule = typeof import('@huggingface/transformers')

let modulePromise: Promise<TransformersModule> | null = null

function loadTransformers(): Promise<TransformersModule> {
  modulePromise ??= import('@huggingface/transformers').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

export function createWebTranslationEngineLoader(options: WebTranslationEngineOptions): TranslationEngineLoader {
  return async ({ modelId, onProgress, signal }) => {
    const { env, pipeline } = await loadTransformers()
    env.allowRemoteModels = false
    env.allowLocalModels = true
    env.useBrowserCache = false
    env.localModelPath = `${options.baseUrl.replace(/\/$/, '')}/models/${options.token}/`
    const wasm = env.backends.onnx.wasm
    if (wasm) {
      wasm.wasmPaths = { mjs: options.wasm.mjs, wasm: options.wasm.wasm }
      wasm.numThreads = 1
      wasm.proxy = false
    }
    if (signal?.aborted) throw new Error('Model load aborted')

    const translator = (await pipeline('translation', modelId, {
      dtype: 'q8',
      device: 'wasm',
      local_files_only: true,
      progress_callback: onProgress
        ? (info: ProgressInfo) => {
            if (info.status !== 'ready') onProgress(toLoadProgress(info))
          }
        : undefined,
    })) as TranslationPipeline

    return new WebTranslationEngine(translator)
  }
}

class WebTranslationEngine implements TranslationEngine {
  private translator: TranslationPipeline | null

  constructor(translator: TranslationPipeline) {
    this.translator = translator
  }

  async translate(segments: readonly string[], options: TranslationEngineTranslateOptions): Promise<string[]> {
    if (!this.translator) throw new Error('Translation engine has been disposed')
    if (segments.length === 0) return []
    const output = await this.translator([...segments], {
      // Only multilingual models (NLLB) read these; OPUS-MT pairs ignore them.
      ...(options.sourceLang ? { src_lang: options.sourceLang } : {}),
      ...(options.targetLang ? { tgt_lang: options.targetLang } : {}),
      max_new_tokens: options.maxNewTokens ?? 512,
    })
    return output.map((item) => item.translation_text)
  }

  async dispose(): Promise<void> {
    const translator = this.translator
    this.translator = null
    await translator?.dispose()
  }
}

function toLoadProgress(info: ProgressInfo): TranslationLoadProgress {
  switch (info.status) {
    case 'progress':
      return { status: 'progress', file: info.file, progress: info.progress, loadedBytes: info.loaded, totalBytes: info.total }
    case 'progress_total':
      return { status: 'total', progress: info.progress, loadedBytes: info.loaded, totalBytes: info.total }
    case 'ready':
      return { status: 'ready' }
    default:
      return { status: info.status, file: info.file }
  }
}
