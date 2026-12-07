/** 020-7 spike stub of `node:worker_threads` for translation-service.ts: a scriptable Worker (no thread). */
import { EventEmitter } from 'node:events'

const registry = (globalThis.__translationSpike ??= { workers: [] })

export class Worker extends EventEmitter {
  constructor(path, options) {
    super()
    this.path = path
    this.options = options
    this.posted = []
    this.terminated = false
    registry.workers.push(this)
  }
  postMessage(message) {
    this.posted.push(message)
  }
  async terminate() {
    this.terminated = true
    return 0
  }
  /** The spike plays the worker: deliver a message to Main. */
  reply(message) {
    this.emit('message', message)
  }
}
