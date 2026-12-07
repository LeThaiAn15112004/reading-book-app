/**
 * Spec 020-7 T026: the host `translationModels.*` service (`contracts/host-translation-models.md` § Tests) on an in-memory
 * file system, a scriptable fake `fetch` (ranges, a 200 instead of a 206, 4xx, network errors), and fake lifecycle /
 * network sources. Only model ids, revisions, paths, sizes and hashes cross the boundary — never a book.
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ByteReader, ByteWriter } from '../host/file-service'
import { HostServiceError } from '../host/protocol'
import { MODELS_STATE_FILE, readModelsState } from '../host/translation-models-file'
import {
  CHUNK_BYTES as DEFAULT_CHUNK_BYTES,
  EVENT_INTERVAL_MS,
  SPACE_MARGIN_BYTES,
  createTranslationModelsService,
  type FetchResponse,
  type ModelStatus,
  type ModelsFs,
  type TranslationModelsEvent,
} from '../host/translation-models-service'

const MB = 1024 * 1024
/** Small ranges so the pure-JS hash stays fast; the 4 MiB default is checked separately. */
const CHUNK_BYTES = 1024

class ModelsMemoryFs implements ModelsFs {
  readonly files = new Map<string, Uint8Array>()
  available = 50 * 1024 * MB
  exists(rel: string) {
    return this.files.has(rel) || [...this.files.keys()].some((p) => p.startsWith(`${rel}/`))
  }
  fileSize(rel: string) {
    return this.files.get(rel)?.length
  }
  mkdirp() {}
  remove(rel: string) {
    this.files.delete(rel)
    for (const p of [...this.files.keys()]) if (p.startsWith(`${rel}/`)) this.files.delete(p)
  }
  async move(from: string, to: string) {
    const bytes = this.files.get(from)
    if (!bytes) throw new Error(`no ${from}`)
    this.files.delete(from)
    this.files.set(to, bytes)
  }
  readRange(rel: string, offset: number, length: number) {
    return (this.files.get(rel) ?? new Uint8Array()).slice(offset, offset + length)
  }
  writeFile(rel: string, bytes: Uint8Array) {
    this.files.set(rel, bytes.slice())
  }
  openAppend(rel: string): ByteWriter {
    return {
      write: (bytes) => {
        const before = this.files.get(rel) ?? new Uint8Array()
        const next = new Uint8Array(before.length + bytes.length)
        next.set(before)
        next.set(bytes, before.length)
        this.files.set(rel, next)
      },
      close: () => {},
    }
  }
  openRead(): ByteReader {
    throw new Error('unused')
  }
  availableBytes() {
    return this.available
  }
  paths() {
    return [...this.files.keys()].sort()
  }
}

type Rule = (url: string, range: [number, number] | null) => FetchResponse | Error | undefined

class FakeHub {
  readonly content = new Map<string, Uint8Array>()
  readonly requests: { url: string; range: string | undefined }[] = []
  rules: Rule[] = []
  /** Resolves each fetch only when `release()` is called (to observe a running download). */
  hold = false
  private waiting: (() => void)[] = []
  release() {
    const next = this.waiting.shift()
    next?.()
  }
  fetch = async (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }): Promise<FetchResponse> => {
    const header = init.headers.Range
    this.requests.push({ url, range: header })
    if (this.hold) await new Promise<void>((resolve) => this.waiting.push(resolve))
    if (init.signal?.aborted) throw new Error('aborted')
    const match = header ? /^bytes=(\d+)-(\d+)$/.exec(header) : null
    const range: [number, number] | null = match ? [Number(match[1]), Number(match[2])] : null
    for (const rule of this.rules) {
      const out = rule(url, range)
      if (out instanceof Error) throw out
      if (out) return out
    }
    const body = this.content.get(url)
    if (!body) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
    if (!range) return { status: 200, url, arrayBuffer: async () => body.slice().buffer }
    if (range[0] >= body.length) return { status: 416, url, arrayBuffer: async () => new ArrayBuffer(0) }
    const part = body.slice(range[0], Math.min(range[1] + 1, body.length))
    return { status: 206, url, arrayBuffer: async () => part.buffer }
  }
}

function bytesOf(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size)
  for (let i = 0; i < size; i++) out[i] = (i * 31 + seed * 7) & 0xff
  return out
}
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const REV = 'a'.repeat(40)

/** A model with a small JSON file and one bigger file (several chunks). */
function makeModel(hub: FakeHub, modelId: string, seed: number, big = CHUNK_BYTES * 2 + 123) {
  const files = [
    { path: 'config.json', bytes: bytesOf(300, seed) },
    { path: 'onnx/encoder_model_quantized.onnx', bytes: bytesOf(big, seed + 1) },
  ]
  for (const f of files) hub.content.set(`https://huggingface.co/${modelId}/resolve/${REV}/${f.path}`, f.bytes)
  return {
    modelId,
    revision: REV,
    files: files.map((f) => ({ path: f.path, sizeBytes: f.bytes.length, sha256: sha(f.bytes) })),
    bytes: files,
  }
}

const entry = (m: ReturnType<typeof makeModel>) => ({ modelId: m.modelId, revision: m.revision, files: m.files })

function setup(fs = new ModelsMemoryFs(), hub = new FakeHub()) {
  const events: TranslationModelsEvent[] = []
  let lifecycle: ((s: 'background' | 'active') => void) | null = null
  let networkListener: ((c: boolean) => void) | null = null
  const net = { connected: true, cellular: false }
  let clock = 0
  const service = createTranslationModelsService({
    fs,
    fetch: hub.fetch,
    network: { info: async () => ({ ...net }), onChange: (l) => ((networkListener = l), () => {}) },
    lifecycle: { onChange: (l) => ((lifecycle = l), () => {}) },
    emit: (e) => events.push(e),
    now: () => clock,
    sleep: async () => {},
    chunkBytes: CHUNK_BYTES,
  })
  return {
    fs,
    hub,
    service,
    events,
    net,
    advance: (ms: number) => (clock += ms),
    goBackground: () => lifecycle!('background'),
    goActive: () => lifecycle!('active'),
    setConnected: (c: boolean) => {
      net.connected = c
      networkListener!(c)
    },
  }
}

const statesOf = (events: TranslationModelsEvent[], id: string) => events.filter((e) => e.status.modelId === id).map((e) => e.status.state)

describe('translationModels.download — validation (contract table)', () => {
  let t: ReturnType<typeof setup>
  let model: ReturnType<typeof makeModel>
  beforeEach(() => {
    t = setup()
    model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
  })

  const refused = async (args: unknown) => expect(await t.service.download(args)).toEqual({ ok: false, code: 'INVALID_ARGUMENT' })

  it('refuses a bad modelId, revision, file list, size or hash, and starts nothing', async () => {
    for (const modelId of ['nope', '../x/y', 'Xenova/..', 'Xenova/a b', 'a/b/c', `${'x'.repeat(65)}/y`]) await refused({ ...entry(model), modelId })
    for (const revision of ['main', 'A'.repeat(40), 'a'.repeat(39)]) await refused({ ...entry(model), revision })
    await refused({ ...entry(model), files: [] })
    await refused({ ...entry(model), files: Array.from({ length: 9 }, () => model.files[0]) })
    await refused({ ...entry(model), files: [{ ...model.files[0]!, path: 'evil.bin' }] })
    await refused({ ...entry(model), files: [{ ...model.files[0]!, path: '../config.json' }] })
    await refused({ ...entry(model), files: [model.files[0], model.files[0]] })
    for (const sizeBytes of [0, 1.5, -1, 2 * 1024 * MB + 1]) await refused({ ...entry(model), files: [{ ...model.files[0]!, sizeBytes }] })
    await refused({
      ...entry(model),
      files: [
        { path: 'onnx/encoder_model_quantized.onnx', sizeBytes: 2 * 1024 * MB, sha256: 'a'.repeat(64) },
        { path: 'onnx/decoder_model_merged_quantized.onnx', sizeBytes: 1024 * MB + 1, sha256: 'a'.repeat(64) },
      ],
    })
    await refused({ ...entry(model), files: [{ ...model.files[0]!, sha256: 'xyz' }] })
    expect(t.hub.requests).toEqual([])
    expect(t.service.list().models).toEqual([])
  })

  it('refuses a bad modelId for status / cancel / remove', async () => {
    expect(() => t.service.status({ modelId: '../etc' })).toThrow(HostServiceError)
    await expect(t.service.cancel({ modelId: 'x' })).rejects.toThrow(HostServiceError)
    await expect(t.service.remove({ modelId: 1 })).rejects.toThrow(HostServiceError)
  })
})

describe('translationModels — downloading', () => {
  it('builds the URL itself, downloads in 4 MiB ranges, checks the hashes and serves only final files', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const answer = await t.service.download(entry(model))
    expect(answer.ok).toBe(true)
    await t.service.idle()
    expect(t.hub.requests.every((r) => r.url.startsWith(`https://huggingface.co/Xenova/opus-mt-en-vi/resolve/${REV}/`))).toBe(true)
    const big = t.hub.requests.filter((r) => r.url.endsWith('encoder_model_quantized.onnx')).map((r) => r.range)
    expect(big).toEqual([`bytes=0-${CHUNK_BYTES - 1}`, `bytes=${CHUNK_BYTES}-${2 * CHUNK_BYTES - 1}`, `bytes=${2 * CHUNK_BYTES}-${2 * CHUNK_BYTES + 122}`])
    expect(t.service.status({ modelId: model.modelId })).toEqual({
      modelId: model.modelId,
      state: 'ready',
      totalBytes: 300 + CHUNK_BYTES * 2 + 123,
      doneBytes: 300 + CHUNK_BYTES * 2 + 123,
    })
    expect(t.fs.paths().filter((p) => p.startsWith('models/'))).toEqual([
      'models/Xenova/opus-mt-en-vi/config.json',
      'models/Xenova/opus-mt-en-vi/onnx/encoder_model_quantized.onnx',
    ])
    expect(t.fs.files.get('models/Xenova/opus-mt-en-vi/onnx/encoder_model_quantized.onnx')).toEqual(model.bytes[1]!.bytes)
    expect(await t.service.download(entry(model))).toEqual({ ok: false, code: 'ALREADY_READY' })
  })

  it('keeps the confirmed order: only the head downloads, the next starts after it', async () => {
    const t = setup()
    const a = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const b = makeModel(t.hub, 'Xenova/opus-mt-vi-en', 2)
    t.hub.hold = true
    await t.service.download(entry(a))
    await t.service.download(entry(b))
    expect(t.service.status({ modelId: b.modelId })).toMatchObject({ state: 'waiting', linePosition: 1 })
    expect(t.service.status({ modelId: a.modelId })).toMatchObject({ state: 'downloading', linePosition: 0 })
    // Confirming one already in the line changes nothing.
    expect((await t.service.download(entry(b))).ok).toBe(true)
    t.hub.hold = false
    while (t.service.status({ modelId: b.modelId }).state !== 'ready') {
      t.hub.release()
      await new Promise((r) => setImmediate(r))
    }
    await t.service.idle()
    const firstOfB = t.hub.requests.findIndex((r) => r.url.includes('vi-en'))
    const lastOfA = t.hub.requests.map((r) => r.url.includes('en-vi')).lastIndexOf(true)
    expect(lastOfA).toBeLessThan(firstOfB)
  })

  it('a hash mismatch deletes the partial files, sets missing + failed and starts the next model', async () => {
    const t = setup()
    const bad = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const next = makeModel(t.hub, 'Xenova/opus-mt-vi-en', 2)
    const tampered = { ...entry(bad), files: bad.files.map((f, i) => (i === 1 ? { ...f, sha256: 'b'.repeat(64) } : f)) }
    await t.service.download(tampered)
    await t.service.download(entry(next))
    await t.service.idle()
    expect(t.service.status({ modelId: bad.modelId })).toMatchObject({ state: 'missing', failed: { reason: 'hash_mismatch' } })
    expect(t.fs.paths().some((p) => p.includes('opus-mt-en-vi'))).toBe(false)
    expect(t.service.status({ modelId: next.modelId }).state).toBe('ready')
  })

  it('a write that does not reach the disk never makes the model ready (hash_mismatch)', async () => {
    // The device bug: an un-awaited async write rejected by the close() after it — the bytes were hashed but not stored.
    class LostWritesFs extends ModelsMemoryFs {
      override openAppend(rel: string): ByteWriter {
        if (!this.files.has(rel)) this.files.set(rel, new Uint8Array())
        return { write: () => {}, close: () => {} }
      }
    }
    const t = setup(new LostWritesFs())
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.service.status({ modelId: model.modelId })).toMatchObject({ state: 'missing', failed: { reason: 'hash_mismatch' } })
    expect(t.fs.paths().some((p) => p.includes('opus-mt-en-vi'))).toBe(false)
  })

  it('a write that throws for lack of space sets the model aside with no_space, like the space check', async () => {
    class FullFs extends ModelsMemoryFs {
      override openAppend(): ByteWriter {
        return {
          write: () => {
            throw new Error('ENOSPC: no space left on device')
          },
          close: () => {},
        }
      }
    }
    const t = setup(new FullFs())
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.service.status({ modelId: model.modelId })).toMatchObject({ state: 'paused', failed: { reason: 'no_space' } })
  })

  it('an HTTP 4xx fails the model (http_4xx); Retry (download again) puts it back in the line', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    t.hub.rules = [(url) => (url.endsWith('config.json') ? { status: 403, arrayBuffer: async () => new ArrayBuffer(0) } : undefined)]
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.service.status({ modelId: model.modelId })).toMatchObject({ state: 'missing', failed: { reason: 'http_4xx' } })
    expect(t.service.list().models.map((m) => m.modelId)).toEqual([model.modelId])
    t.hub.rules = []
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.service.status({ modelId: model.modelId }).state).toBe('ready')
  })

  it('resumes a file at its partial length after re-hashing it, and a 200 on a resume restarts the file', async () => {
    const fs = new ModelsMemoryFs()
    const t = setup(fs)
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const big = model.bytes[1]!.bytes
    fs.files.set('models/.partial/Xenova/opus-mt-en-vi/onnx/encoder_model_quantized.onnx', big.slice(0, CHUNK_BYTES))
    await t.service.download(entry(model))
    await t.service.idle()
    const ranges = t.hub.requests.filter((r) => r.url.endsWith('.onnx')).map((r) => r.range)
    expect(ranges[0]).toBe(`bytes=${CHUNK_BYTES}-${2 * CHUNK_BYTES - 1}`)
    expect(t.service.status({ modelId: model.modelId }).state).toBe('ready')

    // A server answering 200 (the whole file) to a ranged resume: the file starts again from 0.
    const u = setup()
    const m2 = makeModel(u.hub, 'Xenova/opus-mt-vi-en', 3)
    u.fs.files.set('models/.partial/Xenova/opus-mt-vi-en/onnx/encoder_model_quantized.onnx', m2.bytes[1]!.bytes.slice(0, 1000))
    let ignored = false
    u.hub.rules = [
      (url, range) => {
        if (!ignored && url.endsWith('.onnx') && range && range[0] === 1000) {
          ignored = true
          return { status: 200, url, arrayBuffer: async () => m2.bytes[1]!.bytes.slice().buffer }
        }
        return undefined
      },
    ]
    await u.service.download(entry(m2))
    await u.service.idle()
    const onnx = u.hub.requests.filter((r) => r.url.endsWith('.onnx')).map((r) => r.range)
    expect(onnx[0]).toBe('bytes=1000-' + String(1000 + CHUNK_BYTES - 1))
    expect(onnx[1]).toBe(`bytes=0-${CHUNK_BYTES - 1}`)
    expect(u.service.status({ modelId: m2.modelId }).state).toBe('ready')
    expect(u.fs.files.get('models/Xenova/opus-mt-vi-en/onnx/encoder_model_quantized.onnx')).toEqual(m2.bytes[1]!.bytes)
  })

  it('cancelling the head deletes its partial files and starts the next model', async () => {
    const t = setup()
    const a = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const b = makeModel(t.hub, 'Xenova/opus-mt-vi-en', 2)
    t.hub.hold = true
    await t.service.download(entry(a))
    await t.service.download(entry(b))
    t.hub.release() // config.json of a
    await new Promise((r) => setImmediate(r))
    await t.service.cancel({ modelId: a.modelId })
    t.hub.hold = false
    for (let i = 0; i < 50; i++) {
      t.hub.release()
      await new Promise((r) => setImmediate(r))
    }
    await t.service.idle()
    expect(t.service.status({ modelId: a.modelId }).state).toBe('missing')
    expect(t.fs.paths().some((p) => p.includes('opus-mt-en-vi'))).toBe(false)
    expect(t.service.status({ modelId: b.modelId }).state).toBe('ready')
  })

  it('cancelling a waiting model takes it out of the line', async () => {
    const t = setup()
    const a = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const b = makeModel(t.hub, 'Xenova/opus-mt-vi-en', 2)
    t.hub.hold = true
    await t.service.download(entry(a))
    await t.service.download(entry(b))
    await t.service.cancel({ modelId: b.modelId })
    expect(t.service.list().models.map((m) => m.modelId)).toEqual([a.modelId])
    t.hub.hold = false
    for (let i = 0; i < 10; i++) t.hub.release()
    await t.service.idle()
    expect(t.hub.requests.some((r) => r.url.includes('vi-en'))).toBe(false)
  })
})

describe('translationModels — pause, resume, restart', () => {
  it('pauses between chunks in the background and resumes on active', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    t.hub.hold = true
    await t.service.download(entry(model))
    t.hub.release() // config.json
    await new Promise((r) => setImmediate(r))
    t.goBackground()
    t.hub.release() // the chunk in flight lands, then the loop pauses
    await t.service.idle()
    expect(t.service.status({ modelId: model.modelId })).toMatchObject({ state: 'paused', pausedBecause: 'background' })
    const asked = t.hub.requests.length
    t.hub.hold = false
    t.goActive()
    await t.service.idle()
    expect(t.hub.requests.length).toBeGreaterThan(asked)
    expect(t.service.status({ modelId: model.modelId }).state).toBe('ready')
  })

  it('pauses offline when a fetch fails without a connection; the line does not move; it resumes when back online', async () => {
    const t = setup()
    const a = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const b = makeModel(t.hub, 'Xenova/opus-mt-vi-en', 2)
    let down = true
    t.hub.rules = [() => (down ? new Error('Network request failed') : undefined)]
    t.net.connected = false
    await t.service.download(entry(a))
    await t.service.download(entry(b))
    await t.service.idle()
    expect(t.service.status({ modelId: a.modelId })).toMatchObject({ state: 'paused', pausedBecause: 'offline', linePosition: 0 })
    expect(t.service.status({ modelId: b.modelId })).toMatchObject({ state: 'waiting', linePosition: 1 })
    down = false
    t.setConnected(true)
    await t.service.idle()
    expect(t.service.status({ modelId: a.modelId }).state).toBe('ready')
    expect(t.service.status({ modelId: b.modelId }).state).toBe('ready')
  })

  it('a restart resumes the head without a new download request, and keeps the bytes already there', async () => {
    const fs = new ModelsMemoryFs()
    const first = setup(fs)
    const model = makeModel(first.hub, 'Xenova/opus-mt-en-vi', 1)
    first.hub.hold = true
    await first.service.download(entry(model))
    // Let config.json and the first range of the big file land, then stop answering.
    const partialOnnx = 'models/.partial/Xenova/opus-mt-en-vi/onnx/encoder_model_quantized.onnx'
    for (let i = 0; i < 200 && (fs.fileSize(partialOnnx) ?? 0) < CHUNK_BYTES; i++) {
      first.hub.release()
      await new Promise((r) => setImmediate(r))
    }
    expect(fs.fileSize('models/Xenova/opus-mt-en-vi/config.json')).toBe(300)
    expect(fs.fileSize(partialOnnx)).toBe(CHUNK_BYTES)
    // The app is killed here: a new host reads translation-models.json.
    const hub = new FakeHub()
    for (const [k, v] of first.hub.content) hub.content.set(k, v)
    const second = setup(fs, hub)
    expect(second.service.status({ modelId: model.modelId }).linePosition).toBe(0)
    second.service.start()
    await second.service.idle()
    expect(second.service.status({ modelId: model.modelId }).state).toBe('ready')
    expect(hub.requests.some((r) => r.url.endsWith('config.json'))).toBe(false)
    expect(hub.requests[0]!.range).toBe(`bytes=${CHUNK_BYTES}-${2 * CHUNK_BYTES - 1}`)
  })
})

describe('translationModels — remove, space, events, file', () => {
  it('remove answers the freed bytes and deletes the folder; a model that is not ready → NOT_READY', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    expect(await t.service.remove({ modelId: model.modelId })).toEqual({ ok: false, code: 'NOT_READY' })
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.service.list().totalReadyBytes).toBe(300 + CHUNK_BYTES * 2 + 123)
    expect(await t.service.remove({ modelId: model.modelId })).toEqual({ ok: true, freedBytes: 300 + CHUNK_BYTES * 2 + 123 })
    expect(t.fs.paths().some((p) => p.startsWith('models/'))).toBe(false)
    expect(t.service.list()).toEqual({ models: [], totalReadyBytes: 0 })
  })

  it('NO_SPACE when free space is under the remaining bytes + 200 MB', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    const total = 300 + CHUNK_BYTES * 2 + 123
    t.fs.available = total + SPACE_MARGIN_BYTES - 1
    expect(await t.service.download(entry(model))).toEqual({ ok: false, code: 'NO_SPACE' })
    t.fs.available = total + SPACE_MARGIN_BYTES
    expect((await t.service.download(entry(model))).ok).toBe(true)
  })

  it('sends at most one changed event per 500 ms while downloading, plus one on ready', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1, CHUNK_BYTES * 6)
    await t.service.download(entry(model))
    await t.service.idle()
    const states = statesOf(t.events, model.modelId)
    // Clock frozen: the first byte event goes out, the next ones within 500 ms do not.
    expect(states.filter((s) => s === 'downloading').length).toBeLessThanOrEqual(2)
    expect(states[states.length - 1]).toBe('ready')
    expect(EVENT_INTERVAL_MS).toBe(500)
    expect(DEFAULT_CHUNK_BYTES).toBe(4 * MB)
  })

  it('writes translation-models.json atomically and reads it back', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    await t.service.download(entry(model))
    await t.service.idle()
    expect(t.fs.files.has(`${MODELS_STATE_FILE}.tmp`)).toBe(false)
    const read = readModelsState(t.fs)
    expect(read.line).toEqual([])
    expect(read.models[model.modelId]).toMatchObject({ revision: REV, state: 'ready' })
    // A ready model whose file disappeared reads as missing.
    t.fs.remove('models/Xenova/opus-mt-en-vi/config.json')
    expect(readModelsState(t.fs).models[model.modelId]).toBeUndefined()
    // A corrupt file reads as empty.
    t.fs.files.set(MODELS_STATE_FILE, new TextEncoder().encode('{not json'))
    expect(readModelsState(t.fs)).toEqual({ version: 1, line: [], models: {} })
  })

  it('statuses only ever carry model facts', async () => {
    const t = setup()
    const model = makeModel(t.hub, 'Xenova/opus-mt-en-vi', 1)
    await t.service.download(entry(model))
    await t.service.idle()
    const allowed = new Set(['modelId', 'state', 'totalBytes', 'doneBytes', 'pausedBecause', 'failed', 'linePosition'])
    for (const e of t.events) for (const key of Object.keys(e.status as ModelStatus)) expect(allowed.has(key)).toBe(true)
  })
})
