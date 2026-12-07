/**
 * Spec 020-7 T028: the WebView adapter `bridge/translation-models.ts` — `download` sends the core manifest entry
 * unchanged, `remove` refuses `busy` while a translation with that model runs and otherwise releases the model in the
 * worker BEFORE the host deletes it, and `onChange` relays the host events.
 */
import { TRANSLATION_MODEL_MANIFEST } from '@core/config'
import { describe, expect, it } from 'vitest'
import { translationModelsBridge } from '../bridge/translation-models'
import { createFakeHost } from './fake-host'
import { FakeTranslationWorker } from './fake-translation-worker'

const EN_VI = 'Xenova/opus-mt-en-vi'

async function setup() {
  const calls: { method: string; args: unknown; at: number }[] = []
  let clock = 0
  const workers: FakeTranslationWorker[] = []
  const record = (method: string, answer: (args: unknown) => unknown) => (args: unknown) => {
    calls.push({ method, args, at: ++clock })
    return answer(args)
  }
  const host = await createFakeHost({
    translation: {
      createWorker: () => {
        const w = new FakeTranslationWorker()
        const post = w.post.bind(w)
        w.post = (message) => {
          calls.push({ method: `worker.${message.type}`, args: message, at: ++clock })
          post(message)
        }
        workers.push(w)
        return w
      },
    },
    services: {
      translationModels: {
        status: record('status', (args) => ({ modelId: (args as { modelId: string }).modelId, state: 'ready', totalBytes: 1, doneBytes: 1 })),
        download: record('download', () => ({ ok: true, status: { modelId: EN_VI, state: 'waiting', totalBytes: 1, doneBytes: 0 } })),
        remove: record('remove', () => ({ ok: true, freedBytes: 123 })),
        cancel: record('cancel', () => ({ ok: true })),
        list: record('list', () => ({ models: [], totalReadyBytes: 0 })),
      },
    },
  })
  return { host, calls, workers }
}

describe('translationModels adapter (phone)', () => {
  it('download sends the core manifest entry unchanged; an unknown model is refused without a host call', async () => {
    const { calls } = await setup()
    expect(await translationModelsBridge.download(EN_VI)).toEqual({ ok: true })
    const entry = TRANSLATION_MODEL_MANIFEST[EN_VI]!
    expect(calls.find((c) => c.method === 'download')?.args).toEqual({
      modelId: entry.modelId,
      revision: entry.revision,
      files: entry.files.map((f) => ({ path: f.path, sizeBytes: f.sizeBytes, sha256: f.sha256 })),
    })
    expect(await translationModelsBridge.download('Evil/model')).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })
    expect(calls.filter((c) => c.method === 'download')).toHaveLength(1)
  })

  it('remove is refused (busy) while a translation with that model runs', async () => {
    const { host, calls } = await setup()
    void host.api.translation.translate({ requestId: 'r1', text: 'Hello', sourceLang: 'en', targetLang: 'vi' })
    await host.settle()
    expect(await translationModelsBridge.remove(EN_VI)).toEqual({ ok: false, code: 'busy' })
    expect(calls.some((c) => c.method === 'remove')).toBe(false)
    // Still busy after a cancel, until the worker answers.
    await host.api.translation.cancel('r1')
    expect(await translationModelsBridge.remove(EN_VI)).toEqual({ ok: false, code: 'busy' })
  })

  it('remove releases the model in the worker BEFORE asking the host', async () => {
    const { host, calls, workers } = await setup()
    const done = host.api.translation.translate({ requestId: 'r1', text: 'Hello', sourceLang: 'en', targetLang: 'vi' })
    await host.settle()
    workers[0]!.reply({ type: 'result', id: 'r1', text: 'Xin chào', modelId: EN_VI, durationMs: 5 })
    await done
    const removing = translationModelsBridge.remove(EN_VI)
    await host.settle()
    expect(calls.some((c) => c.method === 'remove')).toBe(false)
    workers[0]!.reply({ type: 'released', modelId: EN_VI })
    expect(await removing).toEqual({ ok: true, freedBytes: 123 })
    const release = calls.find((c) => c.method === 'worker.release')!
    const remove = calls.find((c) => c.method === 'remove')!
    expect(release.at).toBeLessThan(remove.at)
  })

  it('remove with no worker started asks the host directly', async () => {
    const { calls } = await setup()
    expect(await translationModelsBridge.remove(EN_VI)).toEqual({ ok: true, freedBytes: 123 })
    expect(calls.map((c) => c.method)).toEqual(['remove'])
  })

  it('onChange relays the host events', async () => {
    const { host } = await setup()
    const seen: unknown[] = []
    const off = translationModelsBridge.onChange((s) => seen.push(s))
    const status = { modelId: EN_VI, state: 'ready', totalBytes: 10, doneBytes: 10 }
    host.emit('translationModels', { type: 'changed', status })
    host.emit('translationModels', { type: 'other' })
    await host.settle()
    off()
    host.emit('translationModels', { type: 'changed', status })
    await host.settle()
    expect(seen).toEqual([status])
  })
})
