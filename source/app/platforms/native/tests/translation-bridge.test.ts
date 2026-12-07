/**
 * Spec 020-7 T027: the phone `translation` group (`bridge/translation.ts`) — Main's pre-checks, no worker message for a
 * model that is not on the phone, the worker's answers, cancel + progress after it, the memory signals, and the
 * remembered source language with the computer's rules, on the real bridge + `node:sqlite` stores.
 */
import { Book } from '@core'
import { beforeEach, describe, expect, it } from 'vitest'
import type { TranslationProgressDto } from '@app/platforms/electron/ipc/api-types'
import { bookFilePath } from '../stores/library-store'
import { createFakeHost, testUuid, type FakeHost } from './fake-host'
import { FakeTranslationWorker } from './fake-translation-worker'

const EN_VI = 'Xenova/opus-mt-en-vi'

async function setup(states: Record<string, string> = { [EN_VI]: 'ready' }, multilingualAllowed = false) {
  const workers: FakeTranslationWorker[] = []
  const host = await createFakeHost({
    translation: {
      createWorker: () => {
        const w = new FakeTranslationWorker()
        workers.push(w)
        return w
      },
      multilingualAllowed,
    },
    services: {
      translationModels: {
        status: (args) => {
          const modelId = (args as { modelId: string }).modelId
          return { modelId, state: states[modelId] ?? 'missing', totalBytes: 0, doneBytes: 0 }
        },
      },
    },
  })
  return { host, workers, worker: () => workers[workers.length - 1]! }
}

const request = (overrides: Partial<{ requestId: string; text: string; sourceLang: string; targetLang: string }> = {}) => ({
  requestId: 'r1',
  text: 'Hello world',
  sourceLang: 'en',
  targetLang: 'vi',
  ...overrides,
})

async function addBook(host: FakeHost, format: string): Promise<string> {
  const id = testUuid()
  await host.ctx.library.save(
    new Book({
      id,
      title: `Book ${format}`,
      filePath: bookFilePath(id),
      format: format as Book['format'],
      sha256: id.replaceAll('-', '').padEnd(64, '0'),
      addedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
  )
  return id
}

describe('phone translation — pre-checks (as Main)', () => {
  it('SAME_LANGUAGE, UNSUPPORTED_LANGUAGE (incl. a computer-only pair), empty and too-long text', async () => {
    const { host, workers } = await setup()
    expect(await host.api.translation.translate(request({ targetLang: 'en' }))).toMatchObject({ state: 'error', code: 'SAME_LANGUAGE' })
    expect(await host.api.translation.translate(request({ targetLang: 'xx' }))).toMatchObject({ code: 'UNSUPPORTED_LANGUAGE' })
    // vi → ja needs the multilingual model: the flag is off.
    expect(await host.api.translation.translate(request({ sourceLang: 'vi', targetLang: 'ja' }))).toMatchObject({ code: 'UNSUPPORTED_LANGUAGE' })
    expect(await host.api.translation.translate(request({ text: '   ' }))).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(await host.api.translation.translate(request({ text: 'a'.repeat(20_001) }))).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(workers).toEqual([])
  })

  it('a model that is not ready on the phone → MODEL_LOAD_FAILED and no worker message', async () => {
    const { host, workers } = await setup({ [EN_VI]: 'downloading' })
    expect(await host.api.translation.translate(request())).toMatchObject({ state: 'error', code: 'MODEL_LOAD_FAILED' })
    expect(workers).toEqual([])
  })
})

describe('phone translation — the worker', () => {
  let t: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    t = await setup()
  })

  it('a ready model goes to the worker (init first, only text + route) and resolves with its result', async () => {
    const done = t.host.api.translation.translate(request())
    await t.host.settle()
    const w = t.worker()
    expect(w.posted[0]).toEqual({ type: 'init', baseUrl: '', token: '' })
    expect(w.translates()).toEqual([
      { type: 'translate', id: 'r1', text: 'Hello world', route: { modelId: EN_VI, multilingual: false } },
    ])
    w.reply({ type: 'result', id: 'r1', text: 'Xin chào thế giới', modelId: EN_VI, durationMs: 12 })
    expect(await done).toEqual({ state: 'ok', text: 'Xin chào thế giới', modelId: EN_VI, durationMs: 12 })
  })

  it('cancel aborts the worker request; progress after it still reaches onProgress with the original requestId', async () => {
    const seen: TranslationProgressDto[] = []
    t.host.api.translation.onProgress((p) => seen.push(p))
    const done = t.host.api.translation.translate(request())
    await t.host.settle()
    const w = t.worker()
    w.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'initiate', file: 'config.json' } })
    await t.host.api.translation.cancel('r1')
    expect(await done).toMatchObject({ state: 'error', code: 'ABORTED' })
    expect(w.posted).toContainEqual({ type: 'cancel', id: 'r1' })
    w.reply({ type: 'progress', id: 'r1', modelId: EN_VI, event: { status: 'ready' } })
    expect(seen.map((p) => [p.requestId, p.modelId, p.status])).toEqual([
      ['r1', EN_VI, 'initiate'],
      ['r1', EN_VI, 'ready'],
    ])
  })

  it('unloadIdle on background and memoryLow; a load failure starts a fresh worker next time', async () => {
    const first = t.host.api.translation.translate(request())
    await t.host.settle()
    const w = t.worker()
    t.host.emit('lifecycle', { state: 'background' })
    t.host.emit('lifecycle', { state: 'memoryLow' })
    t.host.emit('lifecycle', { state: 'active' })
    await t.host.settle()
    expect(w.posted.filter((m) => m.type === 'unloadIdle')).toHaveLength(2)
    w.reply({ type: 'error', id: 'r1', code: 'MODEL_LOAD_FAILED', message: 'boom' })
    expect(await first).toMatchObject({ code: 'MODEL_LOAD_FAILED' })
    expect(w.terminated).toBe(true)
    void t.host.api.translation.translate(request({ requestId: 'r2' }))
    await t.host.settle()
    expect(t.workers).toHaveLength(2)
  })

  it('a worker crash fails every pending request with WORKER_FAILED', async () => {
    const a = t.host.api.translation.translate(request())
    await t.host.settle()
    t.worker().crash('out of memory')
    expect(await a).toMatchObject({ state: 'error', code: 'WORKER_FAILED' })
  })
})

describe('phone translation — remembered source language (spec 011 rules)', () => {
  it('catalogue codes only, audiobooks refused, null forgets, other reading-state keys untouched', async () => {
    const { host } = await setup()
    const book = await addBook(host, 'epub')
    const audio = await addBook(host, 'mp3')
    host.sql.db.prepare('UPDATE books SET reading_state_json = ? WHERE id = ?').run(JSON.stringify({ percent: 0.4, keep: 'me' }), book)
    expect(await host.api.translation.getSourceLanguage(book)).toEqual({ ok: true, lang: null })
    expect(await host.api.translation.setSourceLanguage({ bookId: book, lang: 'fr' })).toEqual({ ok: true })
    expect(await host.api.translation.getSourceLanguage(book)).toEqual({ ok: true, lang: 'fr' })
    const state = JSON.parse((host.sql.db.prepare('SELECT reading_state_json AS j FROM books WHERE id = ?').get(book) as { j: string }).j)
    expect(state).toEqual({ percent: 0.4, keep: 'me', translationSourceLang: 'fr' })
    expect(await host.api.translation.setSourceLanguage({ bookId: book, lang: 'klingon' })).toEqual({ ok: false, code: 'invalid_request' })
    expect(await host.api.translation.setSourceLanguage({ bookId: audio, lang: 'fr' })).toEqual({ ok: false, code: 'invalid_request' })
    expect(await host.api.translation.getSourceLanguage(audio)).toEqual({ ok: false, code: 'invalid_request' })
    expect(await host.api.translation.getSourceLanguage(testUuid())).toEqual({ ok: false, code: 'not_found' })
    expect(await host.api.translation.setSourceLanguage({ bookId: book, lang: null })).toEqual({ ok: true })
    expect(await host.api.translation.getSourceLanguage(book)).toEqual({ ok: true, lang: null })
  })
})
