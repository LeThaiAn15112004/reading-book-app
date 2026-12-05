/**
 * The WebView side of the phone's native read-aloud queue (spec 020-6 T016,
 * `specs/020-phone-reader-tools/020-6-read-aloud/contracts/host-read-aloud.md`): `readAloud.*` host requests and the host
 * event `readAloud`. It keeps the current `sessionId`, so session calls need no id from the caller, events of any other
 * session are dropped (events that arrive while `start` is still answering are held and kept if they are the new
 * session's), and after `ended` the session is gone. On `lifecycle { state: 'active' }` it asks `readAloud.state` once and
 * hands the snapshot to `onResync` listeners (background events may have been missed, research R9).
 */
import type { LifecyclePayload } from '../host/protocol'
import type {
  ReadAloudBatch,
  ReadAloudEngine,
  ReadAloudEngineInfo,
  ReadAloudNativeEvent,
  ReadAloudRate,
  ReadAloudSnapshot,
  ReadAloudStartRequest,
  ReadAloudVoiceStatus,
} from '../../readAloudEngine-types'
import { HostCallError, type HostClient } from './host-client'

/** Events held while a `start` is answering; more than this cannot be one session's first moments. */
const MAX_HELD_EVENTS = 100

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

export function createReadAloudEngine(getClient: () => HostClient | null): ReadAloudEngine {
  let current: string | null = null
  let starting = 0
  let held: ReadAloudNativeEvent[] = []
  const listeners = new Set<(event: ReadAloudNativeEvent) => void>()
  const resyncListeners = new Set<(snapshot: ReadAloudSnapshot | null) => void>()
  let subscribedTo: HostClient | null = null
  let unsubscribe: (() => void)[] = []

  function deliver(event: ReadAloudNativeEvent) {
    if (event.type === 'ended') current = null
    for (const listener of [...listeners]) listener(event)
  }

  function onNative(payload: unknown) {
    const event = payload as ReadAloudNativeEvent | null
    if (!event || typeof event !== 'object' || typeof event.sessionId !== 'string') return
    if (current !== null && event.sessionId === current) deliver(event)
    else if (starting > 0 && held.length < MAX_HELD_EVENTS) held.push(event)
  }

  async function resync() {
    if (resyncListeners.size === 0) return
    let snapshot: ReadAloudSnapshot | null
    try {
      snapshot = await call<ReadAloudSnapshot | null>('state')
    } catch {
      return
    }
    // The native session is the truth: adopt it (another page load may have started it), or forget an ended one.
    if (starting === 0) current = snapshot?.sessionId ?? null
    for (const listener of [...resyncListeners]) listener(snapshot)
  }

  /** Listens to this page load's client (a new client after a reload replaces the old subscription). */
  function subscribe(client: HostClient) {
    if (subscribedTo === client) return
    for (const off of unsubscribe) off()
    subscribedTo = client
    unsubscribe = [
      client.onEvent('readAloud', onNative),
      client.onEvent('lifecycle', (payload) => {
        if ((payload as LifecyclePayload | null)?.state === 'active') void resync()
      }),
    ]
  }

  function client(method: string): HostClient {
    const c = getClient()
    if (!c) throw new HostCallError('NOT_AVAILABLE_ON_PLATFORM', 'No host channel', 'readAloud', method)
    subscribe(c)
    return c
  }

  function call<T>(method: string, args?: unknown): Promise<T> {
    try {
      return client(method).call<T>('readAloud', method, args)
    } catch (error) {
      return Promise.reject(error)
    }
  }

  /** A request on the current session; refused here (never reaching the host) when there is none. */
  function sessionCall<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
    if (current === null) return Promise.reject(new HostCallError('NO_SESSION', 'No read-aloud session', 'readAloud', method))
    return call<T>(method, { sessionId: current, ...args })
  }

  return {
    async engine(): Promise<ReadAloudEngineInfo> {
      if (!getClient()) return { available: false, missingModule: true }
      try {
        const { available } = await call<{ available: boolean }>('engine')
        return { available: available === true, missingModule: false }
      } catch (error) {
        // An older host has no `readAloud` service at all (UNKNOWN_METHOD): the same as a missing module.
        const code = errorCode(error)
        const missingModule = code === 'NOT_AVAILABLE_ON_PLATFORM' || code === 'UNKNOWN_METHOD'
        return { available: false, missingModule }
      }
    },
    async checkVoice(lang: string): Promise<ReadAloudVoiceStatus> {
      return (await call<{ status: ReadAloudVoiceStatus }>('checkVoice', { lang })).status
    },
    async openVoiceSettings(): Promise<boolean> {
      return (await call<{ opened: boolean }>('openVoiceSettings')).opened === true
    },
    async start(request: ReadAloudStartRequest): Promise<string> {
      const c = client('start')
      current = null
      starting += 1
      try {
        const { sessionId } = await c.call<{ sessionId: string }>('readAloud', 'start', request)
        current = sessionId
        const early = held
        held = []
        for (const event of early) if (current === sessionId && event.sessionId === sessionId) deliver(event)
        return sessionId
      } finally {
        starting -= 1
        if (starting === 0) held = []
      }
    },
    async append(batch: ReadAloudBatch): Promise<number> {
      return (await sessionCall<{ queuedChars: number }>('append', { ...batch })).queuedChars
    },
    async restart(batch: ReadAloudBatch, play: boolean): Promise<number> {
      return (await sessionCall<{ queuedChars: number }>('restart', { ...batch, play })).queuedChars
    },
    async pause() {
      await sessionCall('pause')
    },
    async resume() {
      await sessionCall('resume')
    },
    async setRate(rate: ReadAloudRate) {
      await sessionCall('setRate', { rate })
    },
    async stop() {
      await sessionCall('stop')
    },
    state: () => call<ReadAloudSnapshot | null>('state'),
    onEvent(listener) {
      const c = getClient()
      if (c) subscribe(c)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    onResync(listener) {
      const c = getClient()
      if (c) subscribe(c)
      resyncListeners.add(listener)
      return () => {
        resyncListeners.delete(listener)
      }
    },
  }
}

let host: HostClient | null = null

/** Installed by `createMobileApi` (one host client per page load), next to `setNativeAudioHost`. */
export function setReadAloudHost(client: HostClient | null): void {
  host = client
}

/** The page's engine; the platform adapter `@app/platforms/readAloudEngine` re-exports it on the phone. */
export const readAloudEngine: ReadAloudEngine = createReadAloudEngine(() => host)
