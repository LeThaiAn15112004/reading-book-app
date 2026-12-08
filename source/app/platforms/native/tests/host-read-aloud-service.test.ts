/**
 * Spec 020-6 T005: the host `readAloud.*` dispatcher on a fake native queue — argument validation (one bad item refuses
 * the whole call and nothing reaches the port), error codes kept, and native events relayed as the host event
 * `readAloud` (contract `specs/020-phone-reader-tools/020-6-read-aloud/contracts/host-read-aloud.md`).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { RPC_VERSION, type HostEvent } from '../host/protocol'
import { createReadAloudService } from '../host/read-aloud-service'
import { createRpcDispatcher } from '../host/rpc'
import { FakeReadAloudPort } from './fake-read-aloud-port'

const ORIGIN = 'http://127.0.0.1:47821'
const BOOK = '11111111-1111-4111-8111-111111111111'

const startArgs = (overrides: Record<string, unknown> = {}) => ({
  bookId: BOOK,
  lang: 'en-US',
  voice: 'language',
  rate: 1,
  items: [
    { key: '3:0', text: 'First sentence.' },
    { key: '3:1', text: 'Second sentence.' },
  ],
  chapterTitle: 'Chapter One',
  endOfBook: false,
  metadata: { title: 'A Book', author: 'Someone', hasCover: true },
  labels: { play: 'Play', pause: 'Pause', stop: 'Stop reading aloud', speed: ['0.75×', '1×', '1.25×', '1.5×', '2×'] },
  ...overrides,
})

type Answer = { ok: boolean; result?: unknown; error?: { code: string } }

describe('host readAloud service', () => {
  let port: FakeReadAloudPort
  let events: HostEvent[]
  let call: (method: string, args?: unknown) => Promise<Answer>

  beforeEach(() => {
    port = new FakeReadAloudPort()
    events = []
    const readAloud = createReadAloudService({ port, emit: (payload) => events.push({ v: RPC_VERSION, event: 'readAloud', payload }) })
    const dispatcher = createRpcDispatcher({ allowedOrigin: ORIGIN, services: { readAloud } })
    let n = 0
    call = async (method, args = {}) =>
      (await dispatcher.handle(JSON.stringify({ v: 1, id: `r${++n}`, service: 'readAloud', method, args }), `${ORIGIN}/index.html`)) as Answer
  })

  const portMethods = () => port.calls.map((c) => c.method)

  it('start passes a valid request to the port unchanged and answers { sessionId }', async () => {
    const answer = await call('start', startArgs())
    expect(answer.ok).toBe(true)
    expect(answer.result).toEqual({ sessionId: port.session!.sessionId })
    expect(port.calls[0]).toEqual({ method: 'start', args: [startArgs()] })
  })

  it('start accepts every speed step and the default voice, and an omitted chapter title / author', async () => {
    for (const rate of [0.75, 1, 1.25, 1.5, 2]) expect((await call('start', startArgs({ rate }))).ok).toBe(true)
    const args = startArgs({ voice: 'default', metadata: { title: 'A Book', hasCover: false } })
    delete (args as Record<string, unknown>).chapterTitle
    expect((await call('start', args)).ok).toBe(true)
  })

  const tooLong = (n: number) => 'x'.repeat(n)
  it.each([
    ['bookId not a UUID', { bookId: '../books/x' }],
    ['lang malformed', { lang: 'en_US' }],
    ['lang too long', { lang: `en-${'a'.repeat(8)}-${'b'.repeat(8)}-${'c'.repeat(8)}-${'d'.repeat(8)}` }],
    ['voice unknown', { voice: 'robot' }],
    ['rate off-step', { rate: 1.1 }],
    ['rate as text', { rate: '1' }],
    ['items empty', { items: [] }],
    ['items over 2 000', { items: Array.from({ length: 2001 }, (_, i) => ({ key: `0:${i}`, text: 'Hi.' })) }],
    ['a bad key', { items: [{ key: '3:0', text: 'Fine.' }, { key: '3-1', text: 'Bad key.' }] }],
    ['an empty text', { items: [{ key: '3:0', text: '' }] }],
    ['a text over 1 000', { items: [{ key: '3:0', text: tooLong(1001) }] }],
    ['chapterTitle over 200', { chapterTitle: tooLong(201) }],
    ['title empty', { metadata: { title: '', hasCover: false } }],
    ['title over 500', { metadata: { title: tooLong(501), hasCover: false } }],
    ['author over 500', { metadata: { title: 'T', author: tooLong(501), hasCover: false } }],
    ['a label empty', { labels: { play: '', pause: 'Pause', stop: 'Stop', speed: ['0.75×', '1×', '1.25×', '1.5×', '2×'] } }],
    ['a label over 80', { labels: { play: 'Play', pause: tooLong(81), stop: 'Stop', speed: ['0.75×', '1×', '1.25×', '1.5×', '2×'] } }],
    ['speed labels missing', { labels: { play: 'Play', pause: 'Pause', stop: 'Stop' } }],
    ['one speed label short', { labels: { play: 'Play', pause: 'Pause', stop: 'Stop', speed: ['1×', '2×'] } }],
    ['a speed label empty', { labels: { play: 'Play', pause: 'Pause', stop: 'Stop', speed: ['', '1×', '1.25×', '1.5×', '2×'] } }],
    ['endOfBook missing', { endOfBook: undefined }],
  ])('start refuses %s (INVALID_ARGUMENT) and the port sees nothing', async (_name, overrides) => {
    expect(await call('start', startArgs(overrides))).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(port.calls).toEqual([])
  })

  it('append / restart validate their batch the same way and need a UUID session', async () => {
    const { result } = await call('start', startArgs())
    const { sessionId } = result as { sessionId: string }
    port.calls.length = 0
    const batch = { items: [{ key: '4:0', text: 'Next chapter.' }], lang: 'en', chapterTitle: 'Two', endOfBook: true }
    expect(await call('append', { sessionId, ...batch })).toMatchObject({ ok: true, result: { queuedChars: 31 + 13 } })
    expect(await call('restart', { sessionId, ...batch, play: false })).toMatchObject({ ok: true, result: { queuedChars: 13 } })
    expect(await call('append', { sessionId, ...batch, items: [{ key: 'x', text: 'Bad.' }] })).toMatchObject({ error: { code: 'INVALID_ARGUMENT' } })
    expect(await call('restart', { sessionId, ...batch })).toMatchObject({ error: { code: 'INVALID_ARGUMENT' } }) // play missing
    expect(await call('append', { sessionId: 'nope', ...batch })).toMatchObject({ error: { code: 'INVALID_ARGUMENT' } })
    expect(portMethods()).toEqual(['append', 'restart'])
  })

  it('the native "over 200 000 queued characters" refusal reaches the WebView as INVALID_ARGUMENT', async () => {
    const { sessionId } = (await call('start', startArgs())).result as { sessionId: string }
    const items = Array.from({ length: 200 }, (_, i) => ({ key: `5:${i}`, text: tooLong(1000) }))
    expect(await call('append', { sessionId, items, lang: 'en', endOfBook: false })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(portMethods()).toContain('append')
  })

  it('NO_SESSION from the port is passed through', async () => {
    const stale = '99999999-9999-4999-8999-999999999999'
    for (const method of ['pause', 'resume', 'stop']) {
      expect(await call(method, { sessionId: stale })).toMatchObject({ ok: false, error: { code: 'NO_SESSION' } })
    }
    expect(await call('setRate', { sessionId: stale, rate: 1.5 })).toMatchObject({ ok: false, error: { code: 'NO_SESSION' } })
  })

  it('setRate accepts only a speed step', async () => {
    const { sessionId } = (await call('start', startArgs())).result as { sessionId: string }
    expect(await call('setRate', { sessionId, rate: 1.5 })).toMatchObject({ ok: true })
    expect(await call('setRate', { sessionId, rate: 3 })).toMatchObject({ error: { code: 'INVALID_ARGUMENT' } })
    expect(port.session!.rate).toBe(1.5)
  })

  it('checkVoice validates the language and answers the port status', async () => {
    expect(await call('checkVoice', { lang: 'en-GB' })).toMatchObject({ ok: true, result: { status: 'available' } })
    expect(await call('checkVoice', { lang: 'vi' })).toMatchObject({ ok: true, result: { status: 'notSupported' } })
    expect(await call('checkVoice', { lang: '' })).toMatchObject({ error: { code: 'INVALID_ARGUMENT' } })
  })

  it.each(['NOT_AVAILABLE_ON_PLATFORM', 'ENGINE_UNAVAILABLE', 'NO_SESSION', 'INVALID_ARGUMENT'])('keeps the port code %s', async (code) => {
    port.failWith = code
    expect(await call('engine')).toMatchObject({ ok: false, error: { code } })
  })

  it('turns any other port failure into INTERNAL', async () => {
    port.failWith = 'SOMETHING_ELSE'
    expect(await call('state')).toMatchObject({ ok: false, error: { code: 'INTERNAL' } })
  })

  it('engine, openVoiceSettings and state answer what the port says', async () => {
    expect(await call('engine')).toMatchObject({ ok: true, result: { available: true } })
    expect(await call('openVoiceSettings')).toMatchObject({ ok: true, result: { opened: true } })
    expect(await call('state')).toMatchObject({ ok: true, result: null })
    await call('start', startArgs())
    expect(await call('state')).toMatchObject({ ok: true, result: { bookId: BOOK, status: 'starting', currentKey: '3:0' } })
  })

  it('relays native events as the host event readAloud, payload unchanged', async () => {
    const event = { sessionId: 's', type: 'itemStarted', key: '3:1' } as const
    port.send(event)
    port.send({ sessionId: 's', type: 'state', status: 'paused', pauseReason: 'ducked' })
    expect(events.map((e) => e.event)).toEqual(['readAloud', 'readAloud'])
    expect(events[0]!.payload).toEqual(event)
  })
})
