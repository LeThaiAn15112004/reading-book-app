/** 020-7 spike stub of `node:worker_threads` for translation.worker.ts: a parent port the spike drives. */
import { EventEmitter } from 'node:events'

const registry = (globalThis.__translationSpike ??= { workers: [] })
const port = new EventEmitter()
port.sent = []
port.postMessage = (message) => port.sent.push(message)
registry.port = port

export const parentPort = port
export const workerData = { cacheDir: 'spike-cache' }
