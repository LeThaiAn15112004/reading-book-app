/**
 * Spec 020-7 (T034): the phone's translation worker — a module Web Worker in the WebView, started lazily by
 * `bridge/translation.ts` on the first translation. ONNX inference is seconds of CPU per paragraph: here it only blocks
 * this thread, never the reader (SC-009b). The logic is `translation-worker-core.ts`.
 */
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { createTranslationWorkerCore } from './translation-worker-core'
import type { TranslationWorkerMessage, TranslationWorkerRequest } from './translation-worker-protocol'
import { createWebTranslationEngineLoader } from './web-translation-engine'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<TranslationWorkerRequest>) => void) | null
  postMessage(message: TranslationWorkerMessage): void
}

const core = createTranslationWorkerCore({
  createLoader: ({ baseUrl, token }) => createWebTranslationEngineLoader({ baseUrl, token, wasm: { mjs: ortMjsUrl, wasm: ortWasmUrl } }),
  post: (message) => scope.postMessage(message),
})

scope.onmessage = (event) => {
  void core.handle(event.data)
}
