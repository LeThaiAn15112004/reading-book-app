/**
 * Spec 021 (contracts/import-queue-offline.md, data-model "Import job"): the import queue with and without a connection.
 */
import { describe, expect, it } from 'vitest'
import {
  activityOf,
  emptyImportQueue,
  enqueueJobs,
  finishJob,
  fromQueueSnapshot,
  isRetryableImportError,
  jobView,
  needsNetwork,
  nextToRun,
  retryJob,
  startJob,
  toQueueSnapshot,
  type ImportQueue,
  type NewImportJob,
  type QueueSnapshot,
} from '../../src/app-models/import-queue'
import { MAX_DOWNLOAD_ATTEMPTS } from '../../src/config/network'

const pick = (id: string): NewImportJob => ({ id, name: `${id}.pdf`, sizeBytes: 10, source: { kind: 'pick', pickId: `p-${id}` } })
const url = (id: string): NewImportJob => ({ id, name: `${id}.epub`, sizeBytes: null, source: { kind: 'url', url: `https://example.org/${id}.epub` } })
const cloud = (id: string): NewImportJob => ({
  id,
  name: `${id}.pdf`,
  sizeBytes: 5,
  source: { kind: 'cloud', provider: 'dropbox', externalId: `x-${id}`, title: `${id}.pdf`, formatHint: 'pdf', remoteRef: `/Ebooks/${id}.pdf`, sizeBytes: 5 },
})

const queued = (...items: NewImportJob[]): ImportQueue => enqueueJobs(emptyImportQueue(), items, { now: 1 })
const job = (q: ImportQueue, id: string) => q.jobs.find((j) => j.id === id)!
const lost = (started: boolean) => ({ kind: 'connection-lost' as const, started })

describe('order while offline (FR-006, clarification 1)', () => {
  it('offline skips url / cloud jobs and runs the first local job behind them', () => {
    const q = queued(url('u'), cloud('c'), pick('a'), pick('b'))
    expect(nextToRun(q, { online: false })?.id).toBe('a')
    expect(nextToRun(q, { online: true })?.id).toBe('u')
    expect(nextToRun(q)?.id).toBe('u')
  })

  it('offline with only network jobs waiting runs nothing', () => {
    expect(nextToRun(queued(url('u'), cloud('c')), { online: false })).toBeUndefined()
  })

  it('still one job at a time', () => {
    const q = startJob(queued(pick('a'), url('u')), 'a', 2)
    expect(nextToRun(q, { online: true })).toBeUndefined()
  })

  it('needsNetwork is true for url and cloud only', () => {
    expect(needsNetwork(url('u').source)).toBe(true)
    expect(needsNetwork(cloud('c').source)).toBe(true)
    expect(needsNetwork(pick('a').source)).toBe(false)
    expect(needsNetwork({ kind: 'zip', selection: null })).toBe(false)
  })

  it('jobView: "waiting-for-connection" only for a waiting network job offline', () => {
    const q = queued(url('u'), pick('a'))
    expect(jobView(job(q, 'u'), { online: false })).toBe('waiting-for-connection')
    expect(jobView(job(q, 'u'), { online: true })).toBe('waiting')
    expect(jobView(job(q, 'a'), { online: false })).toBe('waiting')
    const running = startJob(q, 'u', 2)
    expect(jobView(job(running, 'u'), { online: false })).toBe('running')
  })
})

describe('a lost connection (FR-006, clarification 3)', () => {
  it('new jobs have no attempts', () => {
    expect(job(queued(url('u')), 'u').attempts).toBe(0)
  })

  it('a started attempt goes back to waiting and counts', () => {
    const q = finishJob(startJob(queued(url('u')), 'u', 2), 'u', lost(true), 3)
    expect(job(q, 'u').state).toBe('waiting')
    expect(job(q, 'u').attempts).toBe(1)
    expect(job(q, 'u').error).toBeNull()
    expect(job(q, 'u').step).toBeNull()
  })

  it('an attempt that never started does not count', () => {
    const q = finishJob(startJob(queued(url('u')), 'u', 2), 'u', lost(false), 3)
    expect(job(q, 'u').state).toBe('waiting')
    expect(job(q, 'u').attempts).toBe(0)
  })

  it(`the ${MAX_DOWNLOAD_ATTEMPTS}rd started attempt fails the job as connection_dropped, retryable`, () => {
    let q = queued(cloud('c'))
    for (let i = 0; i < MAX_DOWNLOAD_ATTEMPTS; i++) q = finishJob(startJob(q, 'c', 2), 'c', lost(true), 3)
    const c = job(q, 'c')
    expect(c.state).toBe('failed')
    expect(c.attempts).toBe(MAX_DOWNLOAD_ATTEMPTS)
    expect(c.error?.code).toBe('connection_dropped')
    expect(c.error?.retryable).toBe(true)
    expect(c.error?.message).toEqual({ key: 'network.queue.connectionDropped', params: { name: 'c.pdf' } })
  })

  it('never-started attempts never fail the job', () => {
    let q = queued(url('u'))
    for (let i = 0; i < 10; i++) q = finishJob(startJob(q, 'u', 2), 'u', lost(false), 3)
    expect(job(q, 'u').state).toBe('waiting')
  })

  it('Try again starts over with 0 attempts', () => {
    let q = queued(url('u'))
    for (let i = 0; i < MAX_DOWNLOAD_ATTEMPTS; i++) q = finishJob(startJob(q, 'u', 2), 'u', lost(true), 3)
    q = retryJob(q, 'u', 'u2', 9)
    expect(job(q, 'u2').state).toBe('waiting')
    expect(job(q, 'u2').attempts).toBe(0)
  })

  it('a refusal fails at once and is never retried by itself', () => {
    const q = finishJob(startJob(queued(url('u')), 'u', 2), 'u', { kind: 'failed', error: { code: 'server_unreachable', message: 'x' } }, 3)
    expect(job(q, 'u').state).toBe('failed')
    expect(job(q, 'u').error?.retryable).toBe(false)
  })

  it('error codes: connection_dropped retryable; cloud_account_unlinked / server_unreachable not', () => {
    expect(isRetryableImportError('connection_dropped')).toBe(true)
    expect(isRetryableImportError('cloud_account_unlinked')).toBe(false)
    expect(isRetryableImportError('server_unreachable')).toBe(false)
  })
})

describe('activity (quit guard, notice)', () => {
  it('counts running + waiting network jobs as network', () => {
    const q = startJob(queued(url('u'), cloud('c'), pick('a')), 'u', 2)
    expect(activityOf(q)).toEqual({ running: 1, waiting: 2, network: 2 })
  })
})

describe('snapshot (FR-013)', () => {
  it('carries attempts', () => {
    const q = finishJob(startJob(queued(url('u')), 'u', 2), 'u', lost(true), 3)
    expect(toQueueSnapshot(q).jobs[0]!.attempts).toBe(1)
  })

  it('restores: a missing attempts → 0; a running network job → waiting with its attempts; a running pick → interrupted', () => {
    const base = { batchId: null, name: 'n', sizeBytes: null, queuedAt: 1 }
    const snapshot: QueueSnapshot = {
      version: 1,
      jobs: [
        { ...base, id: 'u', source: { kind: 'url', url: 'https://example.org/u.epub' }, state: 'running', attempts: 2 },
        { ...base, id: 'c', source: cloud('c').source, state: 'waiting' },
        { ...base, id: 'a', source: { kind: 'pick', pickId: 'p' }, state: 'running' },
      ],
    }
    const q = fromQueueSnapshot(snapshot)
    expect(job(q, 'u').state).toBe('waiting')
    expect(job(q, 'u').attempts).toBe(2)
    expect(job(q, 'u').error).toBeNull()
    expect(job(q, 'c').attempts).toBe(0)
    expect(job(q, 'a').state).toBe('interrupted')
    expect(q.jobs.map((j) => j.id)).toEqual(['u', 'c', 'a'])
  })

  it('restores a failed network job that ran out of attempts as connection_dropped', () => {
    const snapshot: QueueSnapshot = {
      version: 1,
      jobs: [{ id: 'u', batchId: null, name: 'u.epub', sizeBytes: null, queuedAt: 1, source: url('u').source, state: 'failed', attempts: 3 }],
    }
    const u = job(fromQueueSnapshot(snapshot), 'u')
    expect(u.state).toBe('failed')
    expect(u.error?.code).toBe('connection_dropped')
    expect(u.error?.retryable).toBe(true)
  })
})
