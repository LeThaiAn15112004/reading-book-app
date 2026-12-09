/**
 * Spec 016 (US3, research R6): the background import queue — one store for Desktop and the phone.
 *
 * Pure rules live in core `app-models/import-queue.ts`; this store holds the queue and runs it: ONE job at a time,
 * the oldest waiting first, through the host (`import:runJob` for a picked file, `import:fromUrl` for a link, the ZIP
 * importer for an audiobook archive). Progress events update the running job; a finished import adds that one book to
 * `libraryBooksStore` (no list reload). The host is told the queue size (Desktop quit confirmation) and, on the phone,
 * the snapshot is saved after each change (FR-013b). Module-level, so leaving the Library keeps it.
 *
 * Spec 021 (contracts/import-queue-offline.md): URL and cloud imports need the connection. Offline they wait ("Waiting
 * for connection") while local files behind them run; `pump()` runs again on every connectivity change. A download
 * without connection goes back to waiting (an attempt counts only if it had started; the third ends it
 * `connection_dropped`). Cloud files are queue jobs too (`addCloud`). Desktop saves its network jobs as well
 * (`api.importQueue`), and a confirmed quit SUSPENDS the queue: local jobs are cancelled, network jobs are kept.
 */
import { create } from 'zustand'
import {
  activityOf,
  clearFinished as clearFinishedJobs,
  getProviderDisplayName,
  needsNetwork,
  dismissJob as dismissQueueJob,
  emptyImportQueue,
  enqueueJobs,
  finishJob,
  fromQueueSnapshot,
  interruptJob,
  mapBookSummary,
  nextToRun,
  progressJob,
  requestCancel,
  retryJob,
  startJob,
  toQueueSnapshot,
  type CloudImportProvider,
  type ImportJob,
  type ImportJobOutcome,
  type ImportQueue,
  type ImportStep,
  type NewImportJob,
} from '@core'
import { MAX_DOWNLOAD_ATTEMPTS } from '@core/config'
import { importApi } from '../../bridge/import'
import { cloudApi } from '../../bridge/cloud'
import { getIsOnline, useConnectivityStore } from '../app/connectivityStore'
import { libraryApi } from '../../bridge/library'
import { api } from '../../platforms/api'
import { useLibraryBooksStore } from './libraryBooksStore.js'
import { waitUntilOpened } from '../reader/readerOpeningStore'

/** Result shape of the host import calls (`ImportResult`). */
type HostImportResult = {
  ok: boolean
  bookId: string | null
  errorCode?: string
  errorMessage?: string
  /** Spec 021: with `errorCode: 'offline'`, whether the download had started. */
  downloadStarted?: boolean
}

/** Spec 021: the fields of a Cloud Sources catalogue entry a cloud job keeps (never a token or a path). */
export type CloudImportEntry = {
  externalId: string
  title: string
  formatHint?: string
  /** Dropbox only: the file's path (its download address). */
  downloadUrl?: string
  fileSizeBytes?: number
}

/** A ZIP job is run by the ZIP importer, which reports its own progress (T059). */
export type ZipJobRunner = (
  selection: unknown,
  onProgress: (update: { step: ImportStep; done: number; total: number | null }) => void,
) => Promise<ImportJobOutcome>

/** The last finished job / batch, for the result pill and the single-file message (contracts/import-ui.md). */
export type ImportResultNotice =
  | { kind: 'single'; jobId: string; at: number }
  | { kind: 'batch'; batchId: string; at: number }

type ImportQueueState = {
  queue: ImportQueue
  /** The card is open (otherwise the pill shows). */
  expanded: boolean
  /** The newest finished job or batch whose result the pill shows (null: no result pill). */
  notice: ImportResultNotice | null
  addPicked: (
    items: { pickId: string; name: string; sizeBytes: number; kind: 'book' | 'zip' | 'unsupported' }[],
    notAdded: number,
    unsupportedMessage: string,
  ) => void
  addUrl: (url: string, name: string) => void
  /** Spec 021 (research R5): a Cloud Sources file becomes a queue job (it waits while offline). */
  addCloud: (provider: CloudImportProvider, entry: CloudImportEntry) => void
  addZip: (selection: unknown, name: string, sizeBytes: number | null) => void
  cancel: (jobId: string) => void
  cancelAll: () => void
  retry: (jobId: string) => void
  dismiss: (jobId: string) => void
  clearFinished: () => void
  dismissNotice: () => void
  setExpanded: (open: boolean) => void
}

let zipRunner: ZipJobRunner | null = null
/** Registered by `zipImportStore` (avoids an import cycle). */
export function registerZipJobRunner(runner: ZipJobRunner): void {
  zipRunner = runner
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `job-${Date.now()}-${Math.random().toString(36).slice(2)}`)

/** Jobs restored from the phone snapshot: an unreadable pick there means "Interrupted", not "failed" (FR-013b). */
const restored = new Set<string>()
let running: string | null = null

/**
 * Spec 021 (research R5): whether a provider is still linked, registered by the cloud code (the store never imports
 * the cloud connector, R11). A restored cloud job is checked before it runs; with no check registered yet it waits.
 */
export type LinkedProviderCheck = (provider: CloudImportProvider) => Promise<boolean>
let linkedProviderCheck: LinkedProviderCheck | null = null
export function registerLinkedProviderCheck(check: LinkedProviderCheck): void {
  linkedProviderCheck = check
  void pump()
}

/**
 * Spec 021: after a download found no connection, network jobs wait until the connectivity changes — the app is shown
 * offline 2 s after Main's verdict (steadiness), and the job must not start again meanwhile. Cleared when the app is
 * back online, or after `NETWORK_HOLD_MS` if the shown state never changed.
 */
const NETWORK_HOLD_MS = 5_000
let networkHold: ReturnType<typeof setTimeout> | null = null
function holdNetworkJobs(): void {
  if (networkHold) clearTimeout(networkHold)
  networkHold = setTimeout(() => {
    networkHold = null
    void pump()
  }, NETWORK_HOLD_MS)
}
function releaseNetworkHold(): void {
  if (!networkHold) return
  clearTimeout(networkHold)
  networkHold = null
}

/** Spec 021 (contract "Quit"): a confirmed quit suspends the queue — nothing new starts. */
let suspended = false

function outcomeOf(result: HostImportResult, jobId: string): ImportJobOutcome {
  if (result.ok && result.bookId) return { kind: 'done', bookId: result.bookId }
  if (result.errorCode === 'duplicate' && result.bookId) return { kind: 'duplicate', bookId: result.bookId }
  if (result.errorCode === 'cancelled') return { kind: 'cancelled' }
  // Spec 021: no connection — the job waits again (Main removed the attempt's temp file and wrote no book).
  if (result.errorCode === 'offline') return { kind: 'connection-lost', started: result.downloadStarted === true }
  if (restored.has(jobId) && (result.errorCode === 'missing_file' || result.errorCode === 'access_denied')) {
    // Spec 017 (US4, FR-022): the phone may lose read access to a pick after a relaunch — not damaged, not a save
    // failure: "Interrupted — pick the file again" (Try again opens the picker).
    return { kind: 'interrupted', error: { code: 'interrupted', message: { key: 'import.queue.pickAgain' } } }
  }
  return {
    kind: 'failed',
    error: { code: result.errorCode ?? 'save_failed', message: result.errorMessage ?? { key: 'library.toast.importFailed' } },
  }
}

async function runOne(job: ImportJob): Promise<ImportJobOutcome> {
  const source = job.source
  try {
    if (source.kind === 'pick') return outcomeOf(await importApi.runJob(job.id, source.pickId), job.id)
    if (source.kind === 'url') return outcomeOf(await importApi.fromUrl(source.url), job.id)
    if (source.kind === 'cloud') {
      return outcomeOf(
        await cloudApi.downloadAndImport(source.provider, {
          externalId: source.externalId,
          sourceProvider: source.provider,
          title: source.title,
          formatHint: source.formatHint,
          ...(source.remoteRef ? { downloadUrl: source.remoteRef } : {}),
          ...(typeof source.sizeBytes === 'number' ? { fileSizeBytes: source.sizeBytes } : {}),
        }),
        job.id,
      )
    }
    if (source.kind === 'zip') {
      if (!zipRunner) return { kind: 'failed', error: { code: 'save_failed', message: { key: 'library.toast.zipImportFailed' } } }
      return await zipRunner(source.selection, (update) => {
        useImportQueueStore.setState((s) => ({ queue: progressJob(s.queue, job.id, update, Date.now()) }))
      })
    }
    return { kind: 'failed', error: { code: 'unsupported_format', message: { key: 'import.queue.unsupported' } } }
  } catch {
    return { kind: 'failed', error: { code: 'save_failed', message: { key: 'library.toast.importFailed' } } }
  }
}

/** A finished import adds that one book to the Library list (FR-006 / R8: no whole-list reload). */
async function addFinishedBook(bookId: string): Promise<void> {
  try {
    const dto = await libraryApi.getBook(bookId)
    if (dto) useLibraryBooksStore.getState().upsertBook(mapBookSummary(dto))
  } catch {
    // The next full load shows it.
  }
}

/**
 * Saves the snapshot, THEN reports the queue size, in call order (spec 021 contract "Quit": Main quits once the
 * renderer reports nothing running, so the snapshot must be on disk by then).
 */
let reporting: Promise<void> = Promise.resolve()
function afterChange(queue: ImportQueue): Promise<void> {
  const { running: r, waiting, network } = activityOf(queue)
  const snapshot = toQueueSnapshot(queue)
  reporting = reporting.then(async () => {
    if (api.importQueue) await api.importQueue.save(snapshot).catch(() => {})
    await importApi.reportActivity(r, waiting, network)
  })
  return reporting
}

/** Spec 021: a restored cloud job may run only once its provider is known to be linked. */
const verifiedCloudJobs = new Set<string>()
function awaitsLinkCheck(job: ImportJob): boolean {
  return job.source.kind === 'cloud' && restored.has(job.id) && !verifiedCloudJobs.has(job.id)
}

/** The job to run now, connection-aware (spec 021); restored cloud jobs without a registered check wait. */
function candidateToRun(queue: ImportQueue): ImportJob | undefined {
  const online = getIsOnline() && networkHold === null
  const blocked = linkedProviderCheck ? null : new Set(queue.jobs.filter(awaitsLinkCheck).map((j) => j.id))
  const visible = blocked && blocked.size > 0 ? { ...queue, jobs: queue.jobs.filter((j) => !blocked.has(j.id)) } : queue
  return nextToRun(visible, { online })
}

/** Spec 021 (FR-013): a restored cloud job whose provider is no longer linked fails (Remove only, never retried). */
async function checkRestoredCloudJob(job: ImportJob): Promise<boolean> {
  if (!awaitsLinkCheck(job) || job.source.kind !== 'cloud' || !linkedProviderCheck) return true
  const provider = job.source.provider
  const linked = await linkedProviderCheck(provider).catch(() => true)
  if (linked) {
    verifiedCloudJobs.add(job.id)
    return true
  }
  useImportQueueStore.setState((s) => ({
    queue: finishJob(
      s.queue,
      job.id,
      {
        kind: 'failed',
        error: {
          code: 'cloud_account_unlinked',
          message: { key: 'network.queue.relinkProvider', params: { provider: getProviderDisplayName(provider) } },
        },
      },
      Date.now(),
    ),
  }))
  restored.delete(job.id)
  return false
}

async function pump(): Promise<void> {
  if (running || suspended) return
  const candidate = candidateToRun(useImportQueueStore.getState().queue)
  if (!candidate) return
  running = candidate.id
  if (!(await checkRestoredCloudJob(candidate))) {
    running = null
    void afterChange(useImportQueueStore.getState().queue)
    void pump()
    return
  }
  // Spec 016 (FR-015): the next job waits while a book's first page is being prepared (≤ 10 s).
  await waitUntilOpened()
  const next = useImportQueueStore.getState().queue.jobs.find((j) => j.id === candidate.id && j.state === 'waiting')
  // Spec 021: the connection may have gone while waiting for the opening book; then the job keeps waiting.
  if (!next || suspended || (needsNetwork(next.source) && (!getIsOnline() || networkHold !== null))) {
    running = null
    void pump()
    return
  }
  useImportQueueStore.setState((s) => ({ queue: startJob(s.queue, next.id, Date.now()) }))
  void afterChange(useImportQueueStore.getState().queue)
  const outcome = await runOne(next)
  // Spec 021 (contract "Quit"): a job put back to waiting by suspendForQuit keeps that state; its result is ignored.
  if (useImportQueueStore.getState().queue.jobs.find((j) => j.id === next.id)?.state !== 'running') {
    running = null
    void pump()
    return
  }
  if (outcome.kind === 'done') await addFinishedBook(outcome.bookId)
  // Spec 021: hold network jobs only when this one goes back to waiting (its last attempt fails it instead).
  if (outcome.kind === 'connection-lost' && next.attempts + (outcome.started ? 1 : 0) < MAX_DOWNLOAD_ATTEMPTS) {
    holdNetworkJobs()
  }
  useImportQueueStore.setState((s) => {
    const queue = finishJob(s.queue, next.id, outcome, Date.now())
    const job = queue.jobs.find((j) => j.id === next.id)
    // Spec 021: a job that went back to waiting has no result yet.
    if (job?.state === 'waiting') return { queue }
    const notice: ImportResultNotice | null = job?.batchId
      ? queue.batches[job.batchId]?.members.every((m) => queue.batches[job.batchId!]!.outcomes[m])
        ? { kind: 'batch', batchId: job.batchId, at: Date.now() }
        : s.notice
      : { kind: 'single', jobId: next.id, at: Date.now() }
    return { queue, notice }
  })
  if (useImportQueueStore.getState().queue.jobs.find((j) => j.id === next.id)?.state !== 'waiting') restored.delete(next.id)
  running = null
  void afterChange(useImportQueueStore.getState().queue)
  void pump()
}

/**
 * Spec 021 (contract "Quit", research R6): what a confirmed quit does instead of cancelling everything. Local jobs
 * (pick, ZIP) are cancelled as in spec 016; the running URL / cloud download is stopped in Main and put back to waiting
 * WITHOUT counting an attempt; waiting network jobs stay. The snapshot is saved, then the queue size is reported (Main
 * waits up to 3 s for "nothing running").
 */
export async function suspendForQuit(): Promise<void> {
  suspended = true
  const store = useImportQueueStore.getState()
  for (const job of store.queue.jobs) {
    if ((job.state === 'waiting' || job.state === 'running') && !needsNetwork(job.source)) store.cancel(job.id)
  }
  const runningNetwork = useImportQueueStore.getState().queue.jobs.find((j) => j.state === 'running' && needsNetwork(j.source))
  if (runningNetwork) {
    if (runningNetwork.source.kind === 'url') void importApi.cancel().catch(() => {})
    else if (runningNetwork.source.kind === 'cloud') void cloudApi.cancelDownload(runningNetwork.source.externalId).catch(() => {})
    useImportQueueStore.setState((s) => ({
      queue: finishJob(s.queue, runningNetwork.id, { kind: 'connection-lost', started: false }, Date.now()),
    }))
  }
  await afterChange(useImportQueueStore.getState().queue)
}

/**
 * Spec 017 (US4, R8): a pick is held by the host for as long as its job may still use it (no time limit), so the
 * picks of jobs that leave the queue without running are released. An id the host already used is ignored there.
 */
function releasePicksOf(jobs: readonly ImportJob[]): void {
  const pickIds = jobs.flatMap((j) => (j.source.kind === 'pick' && j.source.pickId ? [j.source.pickId] : []))
  if (pickIds.length) void importApi.releasePicks(pickIds)
}

/** The jobs of `before` that are not in `after` (removed by dismiss / clear finished). */
function removedJobs(before: ImportQueue, after: ImportQueue): ImportJob[] {
  const kept = new Set(after.jobs.map((j) => j.id))
  return before.jobs.filter((j) => !kept.has(j.id))
}

function enqueue(items: NewImportJob[], batch?: { batchId: string; notAdded: number }): void {
  useImportQueueStore.setState((s) => ({
    queue: enqueueJobs(s.queue, items, { now: Date.now(), batchId: batch?.batchId, notAdded: batch?.notAdded }),
  }))
  void afterChange(useImportQueueStore.getState().queue)
  void pump()
}

/** Spec 021: resolves once Main's connectivity state is known (at most `ms`), so restored network jobs do not guess. */
function whenConnectivityKnown(ms: number): Promise<void> {
  if (useConnectivityStore.getState().known) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      unsubscribe()
      resolve()
    }
    const timer = setTimeout(done, ms)
    const unsubscribe = useConnectivityStore.subscribe((s) => {
      if (s.known) done()
    })
  })
}

let stopFollowingConnectivity: (() => void) | null = null

export const useImportQueueStore = create<ImportQueueState>((set, get) => ({
  queue: emptyImportQueue(),
  expanded: false,
  notice: null,

  addPicked: (items, notAdded, unsupportedMessage) => {
    const jobs: NewImportJob[] = items
      .filter((item) => item.kind !== 'zip')
      .map((item) =>
        item.kind === 'book'
          ? { id: newId(), name: item.name, sizeBytes: item.sizeBytes, source: { kind: 'pick', pickId: item.pickId } }
          : {
              id: newId(),
              name: item.name,
              sizeBytes: item.sizeBytes,
              source: { kind: 'pick', pickId: '' },
              failed: { code: 'unsupported_format', message: unsupportedMessage },
            },
      )
    if (jobs.length === 0) return
    const batch = jobs.length > 1 || notAdded > 0 ? { batchId: newId(), notAdded } : undefined
    enqueue(jobs, batch)
    // Every file of this pick was refused when picked (e.g. a lone ZIP while the audiobook ZIP import is off): no job
    // will run, so no finish sets the result. Show it now, or the card stays empty and the pick looks ignored.
    if (jobs.every((job) => job.failed)) {
      const at = Date.now()
      set({ notice: batch ? { kind: 'batch', batchId: batch.batchId, at } : { kind: 'single', jobId: jobs[0]!.id, at } })
    }
  },

  addUrl: (url, name) => enqueue([{ id: newId(), name, sizeBytes: null, source: { kind: 'url', url } }]),

  addCloud: (provider, entry) => {
    const sizeBytes = typeof entry.fileSizeBytes === 'number' && entry.fileSizeBytes >= 0 ? entry.fileSizeBytes : null
    enqueue([
      {
        id: newId(),
        name: entry.title,
        sizeBytes,
        source: {
          kind: 'cloud',
          provider,
          externalId: entry.externalId,
          title: entry.title,
          formatHint: entry.formatHint ?? '',
          // Research R5: Dropbox's file path only — never an access token.
          ...(provider === 'dropbox' && entry.downloadUrl ? { remoteRef: entry.downloadUrl } : {}),
          sizeBytes,
        },
      },
    ])
  },

  addZip: (selection, name, sizeBytes) => enqueue([{ id: newId(), name, sizeBytes, source: { kind: 'zip', selection } }]),

  cancel: (jobId) => {
    const job = get().queue.jobs.find((j) => j.id === jobId)
    const { queue, accepted } = requestCancel(get().queue, jobId)
    if (!accepted || !job) return
    set({ queue })
    // A waiting job never took its pick: give it back now.
    if (job.state === 'waiting') releasePicksOf([job])
    if (job.state === 'running') {
      if (job.source.kind === 'pick') void importApi.cancelJob(jobId).catch(() => {})
      else if (job.source.kind === 'url') void importApi.cancel().catch(() => {})
      else if (job.source.kind === 'cloud') void cloudApi.cancelDownload(job.source.externalId).catch(() => {})
      else if (job.source.kind === 'zip') void cancelZip()
    }
    void afterChange(get().queue)
  },

  cancelAll: () => {
    for (const job of get().queue.jobs) if (job.state === 'waiting' || job.state === 'running') get().cancel(job.id)
  },

  retry: (jobId) => {
    const job = get().queue.jobs.find((j) => j.id === jobId)
    if (!job) return
    if (job.source.kind === 'pick' && (job.state === 'interrupted' || !job.source.pickId)) {
      // A lost pick cannot be read again: Try again opens the picker (FR-013b); the old entry goes.
      releasePicksOf([job])
      set((s) => ({ queue: dismissQueueJob(s.queue, jobId) }))
      void pickAndQueue()
      return
    }
    // Spec 021: Try again is the reader's explicit request — it is not held back by an earlier dropped download.
    releaseNetworkHold()
    set((s) => ({ queue: retryJob(s.queue, jobId, newId(), Date.now()) }))
    void afterChange(get().queue)
    void pump()
  },

  dismiss: (jobId) => {
    const before = get().queue
    set((s) => ({ queue: dismissQueueJob(s.queue, jobId) }))
    releasePicksOf(removedJobs(before, get().queue))
    void afterChange(get().queue)
  },

  clearFinished: () => {
    const before = get().queue
    set((s) => ({ queue: clearFinishedJobs(s.queue), notice: null }))
    releasePicksOf(removedJobs(before, get().queue))
    void afterChange(get().queue)
  },

  dismissNotice: () => set({ notice: null }),
  setExpanded: (open) => set({ expanded: open }),
}))

/** Set by `zipImportStore` so a ZIP job's Cancel reaches the ZIP importer. */
let cancelZip: () => Promise<void> = async () => {}
export function registerZipJobCancel(fn: () => Promise<void>): void {
  cancelZip = fn
}

/** What the Library's "Add file" does (set by `useLibraryImport`, reused by Try again on a lost pick). */
let pickAndQueue: () => Promise<void> = async () => {}
export function registerPickAndQueue(fn: () => Promise<void>): void {
  pickAndQueue = fn
}

let started = false
/**
 * Starts the queue once per app run: progress / cancel-all subscriptions and the saved queue of the last launch (a job
 * that was running → "Interrupted"; waiting jobs continue; a lost pick → "Interrupted"). Spec 021: Desktop restores its
 * URL / cloud jobs too (a running one comes back waiting), the queue follows the connectivity state, and a confirmed
 * quit suspends it (`suspendForQuit`).
 */
export async function startImportQueue(): Promise<void> {
  if (started) return
  started = true
  importApi.onProgress((p) => {
    const id = running
    if (!id) return
    const job = useImportQueueStore.getState().queue.jobs.find((j) => j.id === id)
    if (!job || (p.jobId && p.jobId !== id)) return
    const step: ImportStep = p.step ?? (p.stage === 'downloading' ? 'downloading' : 'checking')
    const done = p.doneBytes ?? p.receivedBytes ?? 0
    const total = p.totalBytes ?? null
    useImportQueueStore.setState((s) => ({ queue: progressJob(s.queue, id, { step, done, total }, Date.now()) }))
  })
  // Spec 021: byte progress of the running cloud download (matched by the file's id).
  try {
    cloudApi.onDownloadProgress((p) => {
      const id = running
      if (!id) return
      const job = useImportQueueStore.getState().queue.jobs.find((j) => j.id === id)
      if (!job || job.source.kind !== 'cloud' || job.source.externalId !== p.externalId) return
      const update = { step: 'downloading' as const, done: p.receivedBytes, total: p.totalBytes }
      useImportQueueStore.setState((s) => ({ queue: progressJob(s.queue, id, update, Date.now()) }))
    })
  } catch {
    // A host without cloud sources (the phone): no cloud jobs.
  }
  importApi.onCancelAll(() => void suspendForQuit())
  // Spec 021 (FR-006): every shown connectivity change runs the queue again (waiting network jobs start once online).
  stopFollowingConnectivity?.()
  stopFollowingConnectivity = useConnectivityStore.subscribe((s, prev) => {
    if (s.state === prev.state && s.known === prev.known) return
    if (s.state === 'online') releaseNetworkHold()
    void pump()
  })
  if (api.importQueue) {
    const snapshot = await api.importQueue.load().catch(() => null)
    if (snapshot && snapshot.jobs.length > 0) {
      let queue = fromQueueSnapshot(snapshot)
      for (const job of queue.jobs) {
        if (job.state !== 'waiting') continue
        restored.add(job.id)
        if (job.source.kind === 'pick' && !job.source.pickId) queue = interruptJob(queue, job.id)
      }
      useImportQueueStore.setState({ queue })
      void afterChange(queue)
      if (queue.jobs.some((j) => j.state === 'waiting' && needsNetwork(j.source))) await whenConnectivityKnown(2_000)
    }
  }
  void pump()
}

/** For checks: resets module state (spikes / tests only). */
export function resetImportQueueForTests(): void {
  started = false
  running = null
  suspended = false
  releaseNetworkHold()
  restored.clear()
  verifiedCloudJobs.clear()
  linkedProviderCheck = null
  useImportQueueStore.setState({ queue: emptyImportQueue(), expanded: false, notice: null })
}

/** True while an import is in its "Saving" step (its book row is being written). */
export function isImportSaving(): boolean {
  return useImportQueueStore.getState().queue.jobs.some((j) => j.state === 'running' && j.step === 'saving')
}

/**
 * Spec 017 (edge case "opening while an import of the same book is still saving"): resolves once no import is in its
 * "Saving" step, or when `signal` aborts. A saving job's placeholder has no `bookId` yet, so the Library cannot open
 * it; this covers the Reader asking for a book whose row is being written (a stale link, a fast tap on the result).
 */
export function whenNoImportSaving(signal?: AbortSignal): Promise<void> {
  if (!isImportSaving() || signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      unsubscribe()
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const unsubscribe = useImportQueueStore.subscribe(() => {
      if (!isImportSaving()) done()
    })
    signal?.addEventListener('abort', done)
  })
}
