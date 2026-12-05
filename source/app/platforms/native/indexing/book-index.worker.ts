/**
 * The phone's book index worker (spec 020-5, T024; research R8): word splitting off the WebView's main thread so
 * reading stays smooth. One worker per book (`createWorkerPartCounter`); terminating it after the book frees the word
 * lists and the segmenters.
 *
 * In: `{ id, request: { paragraphs, context, partIndex } }`. Out: `{ id, ok, result: { chunks, ftsRows, words } }`.
 */
import type { WordDictionaries } from '@core'
import { countPart, type CountPartRequest } from './count-part'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; request: CountPartRequest }>) => void) | null
  postMessage(message: unknown): void
}

const dicts: WordDictionaries = {}

scope.onmessage = (event) => {
  const { id, request } = event.data
  countPart(request, dicts).then(
    (result) => scope.postMessage({ id, ok: true, result }),
    (error: unknown) => scope.postMessage({ id, ok: false, message: error instanceof Error ? error.message : String(error) }),
  )
}
