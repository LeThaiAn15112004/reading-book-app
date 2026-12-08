/**
 * Spec 020-6 T006: the WebView's read-aloud engine (`bridge/read-aloud-engine.ts`) over the real host client and the real
 * host `readAloud` service on a fake native queue — requests, stale-session filtering, `ended`, foreground resync and a
 * missing module.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createHostClient, type HostTransport } from '../bridge/host-client'
import { createReadAloudEngine } from '../bridge/read-aloud-engine'
import { RPC_VERSION } from '../host/protocol'
import { createReadAloudService } from '../host/read-aloud-service'
import { createRpcDispatcher } from '../host/rpc'
import type { ReadAloudNativeEvent, ReadAloudSnapshot, ReadAloudStartRequest } from '../../readAloudEngine-types'
import { FakeReadAloudPort } from './fake-read-aloud-port'

const ORIGIN = 'http://192.168.1.20:8081'
const BOOK = '11111111-1111-4111-8111-111111111111'

const request = (): ReadAloudStartRequest => ({
  bookId: BOOK,
  lang: 'en',
  voice: 'language',
  rate: 1,
  items: [{ key: '0:0', text: 'Hello there.' }],
  endOfBook: false,
  metadata: { title: 'Book', hasCover: false },
  labels: { play: 'Play', pause: 'Pause', stop: 'Stop', speed: ['0.75×', '1×', '1.25×', '1.5×', '2×'] },
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('read-aloud engine (WebView side)', () => {
  let port: FakeReadAloudPort
  let requests: string[]
  let hostEmit: (event: 'readAloud' | 'lifecycle', payload: unknown) => void
  let engine: ReturnType<typeof createReadAloudEngine>

  beforeEach(() => {
    port = new FakeReadAloudPort()
    requests = []
    let receive: (json: string) => void = () => {}
    const deliver = (message: unknown) => setTimeout(() => receive(JSON.stringify(message)), 0)
    hostEmit = (event, payload) => deliver({ v: RPC_VERSION, event, payload })
    const dispatcher = createRpcDispatcher({
      allowedOrigin: ORIGIN,
      services: { readAloud: createReadAloudService({ port, emit: (payload) => hostEmit('readAloud', payload) }) },
    })
    const transport: HostTransport = {
      post(json) {
        const parsed = JSON.parse(json) as { service: string; method: string }
        requests.push(`${parsed.service}.${parsed.method}`)
        void dispatcher.handle(json, `${ORIGIN}/index.html`).then((response) => response && deliver(response))
      },
      listen(handler) {
        receive = handler
      },
    }
    const client = createHostClient(transport)
    engine = createReadAloudEngine(() => client)
  })

  it('calls readAloud.<method> for each engine method, on the current session', async () => {
    const sessionId = await engine.start(request())
    await engine.append({ items: [{ key: '1:0', text: 'More.' }], lang: 'en', endOfBook: true })
    await engine.restart({ items: [{ key: '2:0', text: 'Again.' }], lang: 'en', endOfBook: false }, false)
    await engine.pause()
    await engine.resume()
    await engine.setRate(1.5)
    expect(await engine.checkVoice('en-US')).toBe('available')
    expect(await engine.openVoiceSettings()).toBe(true)
    expect((await engine.state())?.sessionId).toBe(sessionId)
    await engine.stop()
    expect(requests).toEqual([
      'readAloud.start',
      'readAloud.append',
      'readAloud.restart',
      'readAloud.pause',
      'readAloud.resume',
      'readAloud.setRate',
      'readAloud.checkVoice',
      'readAloud.openVoiceSettings',
      'readAloud.state',
      'readAloud.stop',
    ])
    expect(port.calls.find((c) => c.method === 'append')!.args[0]).toBe(sessionId)
  })

  it('delivers events of the current session only, and nothing after ended', async () => {
    const seen: ReadAloudNativeEvent[] = []
    engine.onEvent((e) => seen.push(e))
    const sessionId = await engine.start(request())
    port.send({ sessionId: 'someone-else', type: 'itemStarted', key: '9:9' })
    port.send({ sessionId, type: 'itemStarted', key: '0:0' })
    port.send({ sessionId, type: 'ended', reason: 'endOfBook' })
    port.send({ sessionId, type: 'itemStarted', key: '0:1' })
    await settle()
    expect(seen).toEqual([
      { sessionId, type: 'itemStarted', key: '0:0' },
      { sessionId, type: 'ended', reason: 'endOfBook' },
    ])
    // The session is gone: session calls are refused without reaching the host.
    await expect(engine.pause()).rejects.toThrow()
  })

  it('does not lose events that arrive before start() resolved', async () => {
    const seen: string[] = []
    engine.onEvent((e) => seen.push(e.type))
    const original = port.start.bind(port)
    port.start = async (args) => {
      const result = await original(args)
      port.send({ sessionId: result.sessionId, type: 'state', status: 'playing', pauseReason: null })
      port.send({ sessionId: result.sessionId, type: 'itemStarted', key: '0:0' })
      return result
    }
    await engine.start(request())
    await settle()
    expect(seen).toEqual(['state', 'itemStarted'])
  })

  it('a foreground lifecycle event asks readAloud.state once and hands the snapshot to onResync', async () => {
    const snapshots: (ReadAloudSnapshot | null)[] = []
    engine.onResync((s) => snapshots.push(s))
    const sessionId = await engine.start(request())
    requests.length = 0
    hostEmit('lifecycle', { state: 'background' })
    hostEmit('lifecycle', { state: 'active' })
    await settle()
    await settle()
    expect(requests).toEqual(['readAloud.state'])
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0]).toMatchObject({ sessionId, bookId: BOOK })
  })

  it('reports a missing module as { available: false, missingModule: true }', async () => {
    port.failWith = 'NOT_AVAILABLE_ON_PLATFORM'
    expect(await engine.engine()).toEqual({ available: false, missingModule: true })
    port.failWith = null
    port.available = false
    expect(await engine.engine()).toEqual({ available: false, missingModule: false })
  })

  it('with no host client at all it reports a missing module and never throws on engine()', async () => {
    const lonely = createReadAloudEngine(() => null)
    expect(await lonely.engine()).toEqual({ available: false, missingModule: true })
    await expect(lonely.start(request())).rejects.toThrow()
  })
})
