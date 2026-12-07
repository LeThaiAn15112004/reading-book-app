/**
 * Spec 020-7 (T019 / T021, FR-018i — parent FR-017 exception): on the computer a model download outlives the panel.
 *
 *   npm run spike:translation:main
 *
 * Drives the REAL `translation-service.ts` (Main) with a scriptable `node:worker_threads` Worker and fake windows, and
 * the REAL `translation.worker.ts` with a fake parent port and a fake engine loader (no model, no network):
 *   (a) after `cancelTranslation(id)` of a request whose model is loading, the later progress of that model still
 *       reaches the window, up to `ready`;
 *   (b) a window that never asked for that model gets nothing;
 *   (c) `releaseTranslationWorker()` refuses while a model load runs, and accepts after `ready`;
 *   (d) a load failure clears the watchers (later progress of that model goes nowhere);
 *   (e) worker: switching pair while the first model loads PARKS it (not disposed); it finishes loading, is then
 *       unloaded, and a request for it while parked takes it back.
 */
import assert from 'node:assert/strict'
import { register } from 'node:module'

const stub = (name) => new URL(`./stubs/${name}`, import.meta.url).href
register(
  'data:text/javascript,' +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        const parent = context.parentURL ?? ''
        if (specifier === 'node:worker_threads' && parent.endsWith('/translation/translation-service.ts')) {
          return { url: ${JSON.stringify(stub('main-worker-threads.mjs'))}, shortCircuit: true }
        }
        if (specifier === 'node:worker_threads' && parent.endsWith('/translation/translation.worker.ts')) {
          return { url: ${JSON.stringify(stub('worker-port.mjs'))}, shortCircuit: true }
        }
        if (specifier === '../host-adapters/translation' && parent.endsWith('/translation/translation.worker.ts')) {
          return { url: ${JSON.stringify(stub('engine.mjs'))}, shortCircuit: true }
        }
        if (specifier.endsWith('/network/connectivity-monitor')) {
          return { url: ${JSON.stringify(stub('connectivity.mjs'))}, shortCircuit: true }
        }
        return next(specifier, context)
      }
    `),
)

const spike = (globalThis.__translationSpike ??= { workers: [] })
const service = await import('../../translation/translation-service.ts')
const { TranslationChannels } = await import('../../ipc/channels.ts')

const results = []
async function check(name, fn) {
  try {
    await fn()
    results.push(['PASS', name])
  } catch (error) {
    results.push(['FAIL', name, error instanceof Error ? error.message : String(error)])
  }
}

function fakeWindow(name) {
  return {
    name,
    sent: [],
    destroyed: false,
    isDestroyed() {
      return this.destroyed
    },
    send(channel, payload) {
      this.sent.push({ channel, payload })
    },
    progress() {
      return this.sent.filter((s) => s.channel === TranslationChannels.progress).map((s) => s.payload)
    },
  }
}

const tick = () => new Promise((r) => setImmediate(r))
const EN_VI = 'Xenova/opus-mt-en-vi'
const VI_EN = 'Xenova/opus-mt-vi-en'

function currentWorker() {
  const w = spike.workers[spike.workers.length - 1]
  assert.ok(w, 'a worker was started')
  return w
}

await check('(a) progress after a cancel still reaches the window, up to ready', async () => {
  const win = fakeWindow('reader')
  const done = service.translate({ requestId: 'r1', text: 'Hello', sourceLang: 'en', targetLang: 'vi' }, win)
  const worker = currentWorker()
  worker.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'initiate', file: 'config.json' } })
  assert.equal(win.progress().length, 1, 'progress while pending')
  service.cancelTranslation('r1')
  const settled = await done
  assert.equal(settled.state, 'error')
  assert.equal(settled.code, 'ABORTED')
  worker.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'progress', progress: 40, loadedBytes: 40, totalBytes: 100 } })
  worker.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'ready' } })
  const statuses = win.progress().map((p) => p.status)
  assert.deepEqual(statuses, ['initiate', 'progress', 'ready'])
  assert.ok(win.progress().every((p) => p.modelId === EN_VI && p.requestId === 'r1'), 'tagged with the model and the original request')
  // After `ready` the watchers are cleared: a stray event goes nowhere.
  worker.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'done' } })
  assert.equal(win.progress().length, 3)
})

await check('(b) a window that never asked gets nothing', async () => {
  const asker = fakeWindow('asker')
  const other = fakeWindow('other')
  const done = service.translate({ requestId: 'r2', text: 'Xin chào', sourceLang: 'vi', targetLang: 'en' }, asker)
  const worker = currentWorker()
  service.cancelTranslation('r2')
  await done
  worker.reply({ type: 'progress', id: 'r2', modelId: VI_EN, event: { status: 'initiate' } })
  worker.reply({ type: 'progress', id: 'r2', modelId: VI_EN, event: { status: 'ready' } })
  assert.equal(asker.progress().length, 2)
  assert.equal(other.sent.length, 0)
})

await check('(c) releaseTranslationWorker refuses while a model load runs, accepts after ready', async () => {
  const win = fakeWindow('reader')
  const done = service.translate({ requestId: 'r3', text: 'Hello', sourceLang: 'en', targetLang: 'vi' }, win)
  const worker = currentWorker()
  worker.reply({ type: 'progress', id: 'r3', modelId: EN_VI, event: { status: 'initiate' } })
  service.cancelTranslation('r3')
  await done
  assert.equal(service.releaseTranslationWorker(), false, 'refused while loading')
  assert.equal(worker.terminated, false)
  worker.reply({ type: 'progress', id: 'r3', modelId: EN_VI, event: { status: 'ready' } })
  assert.equal(service.releaseTranslationWorker(), true, 'accepted once ready')
  assert.equal(worker.terminated, true)
})

await check('(d) a load failure clears the watchers', async () => {
  const win = fakeWindow('reader')
  const done = service.translate({ requestId: 'r4', text: 'Hello', sourceLang: 'en', targetLang: 'vi' }, win)
  const worker = currentWorker()
  worker.reply({ type: 'progress', id: 'r4', modelId: EN_VI, event: { status: 'initiate' } })
  worker.reply({ type: 'error', id: 'r4', code: 'MODEL_LOAD_FAILED', message: 'boom' })
  const settled = await done
  assert.equal(settled.code, 'MODEL_LOAD_FAILED')
  const before = win.progress().length
  worker.reply({ type: 'progress', id: 'r4', modelId: EN_VI, event: { status: 'progress', progress: 10 } })
  assert.equal(win.progress().length, before, 'nothing after the failure')
  assert.equal(service.releaseTranslationWorker(), true, 'no load running after a failure')
})

await check('(e) worker: a pair switch parks the loading model; it finishes, is unloaded, and can be taken back', async () => {
  await import('../../translation/translation.worker.ts')
  const port = spike.port
  assert.ok(port, 'worker port stub in place')
  port.emit('message', { type: 'translate', id: 'w1', text: 'Hello', route: { modelId: EN_VI, multilingual: false }, allowDownload: true })
  for (let i = 0; i < 5 && spike.loads.length < 1; i++) await tick()
  assert.equal(spike.loads.length, 1, 'first model loading')
  // The reader switches pair while en → vi still loads.
  port.emit('message', { type: 'cancel', id: 'w1' })
  port.emit('message', { type: 'translate', id: 'w2', text: 'Xin chào', route: { modelId: VI_EN, multilingual: false }, allowDownload: true })
  for (let i = 0; i < 5 && spike.loads.length < 2; i++) await tick()
  assert.equal(spike.loads.length, 2, 'second model loading')
  assert.deepEqual(spike.disposed, [], 'the first load is not disposed while it loads')
  // en → vi keeps reporting its progress (its files are being completed).
  const before = port.sent.filter((m) => m.type === 'progress' && m.modelId === EN_VI).length
  spike.loads[0].progress({ status: 'progress', progress: 100, file: 'onnx/encoder_model_quantized.onnx' })
  assert.ok(port.sent.filter((m) => m.type === 'progress' && m.modelId === EN_VI).length > before, 'parked load still reports')
  spike.loads[0].finish()
  for (let i = 0; i < 10 && !spike.disposed.includes(EN_VI); i++) await tick()
  assert.deepEqual(spike.disposed, [EN_VI], 'unloaded once its load settled')
  spike.loads[1].finish()
  for (let i = 0; i < 10 && !port.sent.some((m) => m.type === 'result' && m.id === 'w2'); i++) await tick()
  assert.ok(port.sent.some((m) => m.type === 'result' && m.id === 'w2'), 'the new pair translates')

  // Taken back: switch away while a model loads, then ask for it again before it finishes.
  port.emit('message', { type: 'translate', id: 'w3', text: 'Hallo', route: { modelId: 'Xenova/opus-mt-de-en', multilingual: false }, allowDownload: true })
  for (let i = 0; i < 5 && spike.loads.length < 3; i++) await tick()
  port.emit('message', { type: 'translate', id: 'w4', text: 'Hola', route: { modelId: 'Xenova/opus-mt-es-en', multilingual: false }, allowDownload: true })
  for (let i = 0; i < 5 && spike.loads.length < 4; i++) await tick()
  port.emit('message', { type: 'translate', id: 'w5', text: 'Hallo', route: { modelId: 'Xenova/opus-mt-de-en', multilingual: false }, allowDownload: true })
  for (let i = 0; i < 5; i++) await tick()
  assert.equal(spike.loads.length, 4, 'no second load of the parked model')
  spike.loads[2].finish()
  for (let i = 0; i < 10 && !port.sent.some((m) => m.type === 'result' && m.id === 'w5'); i++) await tick()
  assert.ok(port.sent.some((m) => m.type === 'result' && m.id === 'w5'), 'the parked model was taken back and translates')
  assert.ok(!spike.disposed.includes('Xenova/opus-mt-de-en'), 'a model taken back is not disposed')
  spike.loads[3].finish()
  for (let i = 0; i < 10 && !spike.disposed.includes('Xenova/opus-mt-es-en'); i++) await tick()
  assert.ok(spike.disposed.includes('Xenova/opus-mt-es-en'), 'the model left loading is unloaded once loaded')
})

for (const [status, name, detail] of results) console.log(`${status}  ${name}${detail ? `\n      ${detail}` : ''}`)
const failed = results.filter((r) => r[0] === 'FAIL').length
console.log(failed ? `\n${failed} of ${results.length} checks FAILED` : `\nAll ${results.length} checks passed.`)
process.exit(failed ? 1 : 0)
