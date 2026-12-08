/**
 * Spec 021 (T034): the REAL renderer `importQueueStore` + `connectivityNoticeStore` with a fake host (`import`,
 * `cloud`, `importQueue` scripted per call) and a fake connectivity source (`connectivity:get` / `changed`) driving
 * the real `connectivityStore` — automated, Node only.
 *
 *   npm run spike:network:queue
 *
 * Scenarios (tasks.md T034): (a) offline, a local pick runs before a URL job, which waits; (b) back online the URL job
 * starts at once; (c) three dropped downloads that had started → `connection_dropped`, Try again → attempts 0; (d)
 * drops before any byte never fail a job; (e) `suspendForQuit()` cancels local jobs, puts the running URL job back to
 * waiting without an attempt, saves the snapshot and THEN reports nothing running; (f) a restored snapshot keeps its
 * order; (g) a restored cloud job of an unlinked provider fails `cloud_account_unlinked`, and waits while no check is
 * registered; (h) one connectivity notice per shown change, only when URL / cloud jobs exist. Exits 1 on failure.
 */
import assert from 'node:assert/strict'

// ---- a scriptable host ---------------------------------------------------------------------------------------
const calls = []
const pending = new Map() // key → { resolve }
const connectivityHandlers = new Set()
let snapshot = null
const log = [] // ordered 'save' / 'report' entries (scenario e)

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

const fakeApi = {
  import: {
    fromFile: async () => ({ ok: false, bookId: null }),
    fromUrl: async (url) => {
      calls.push(['fromUrl', url])
      const d = deferred()
      pending.set(`url:${url}`, d)
      return d.promise
    },
    cancel: async () => {
      calls.push(['cancelUrl'])
      return { ok: true }
    },
    onProgress: () => () => {},
    pickFiles: async () => ({ status: 'cancelled' }),
    runJob: async ({ jobId, pickId }) => {
      calls.push(['runJob', pickId])
      const d = deferred()
      pending.set(jobId, d)
      return d.promise
    },
    cancelJob: async ({ jobId }) => {
      calls.push(['cancelJob', jobId])
      pending.get(jobId)?.resolve({ ok: false, bookId: null, errorCode: 'cancelled' })
      return { ok: true }
    },
    releasePicks: async ({ pickIds }) => ({ ok: true, released: pickIds.length }),
    reportActivity: async (a) => {
      log.push(['report', a])
      return { ok: true }
    },
    onCancelAll: () => () => {},
  },
  cloud: {
    downloadAndImport: async (provider, entry) => {
      calls.push(['cloud', provider, entry])
      const d = deferred()
      pending.set(`cloud:${entry.externalId}`, d)
      return d.promise
    },
    cancelDownload: async (externalId) => {
      calls.push(['cancelCloud', externalId])
      return { ok: true }
    },
    onDownloadProgress: () => () => {},
  },
  connectivity: {
    get: async () => ({ state: 'online', reason: null, since: 0 }),
    onChanged: (h) => {
      connectivityHandlers.add(h)
      return () => connectivityHandlers.delete(h)
    },
    reportFailure: async () => ({ ok: true }),
  },
  importQueue: {
    load: async () => snapshot,
    save: async (s) => {
      log.push(['save', s])
      return { ok: true }
    },
  },
  library: { getBook: async (id) => ({ id, title: `Title ${id}`, author: '', format: 'pdf', fileName: 'x.pdf' }) },
}
globalThis.window = { api: fakeApi }

const queueModule = await import('../../../../hooks/library/importQueueStore.ts')
const { useImportQueueStore, startImportQueue, resetImportQueueForTests, suspendForQuit, registerLinkedProviderCheck } =
  queueModule
const { startConnectivity, resetConnectivityForTests } = await import('../../../../hooks/app/connectivityStore.ts')
const { useConnectivityNoticeStore, startConnectivityNotice, resetConnectivityNoticeForTests } = await import(
  '../../../../hooks/app/connectivityNoticeStore.ts'
)

const tick = () => new Promise((r) => setTimeout(r, 0))
const settle = async (n = 10) => {
  for (let i = 0; i < n; i++) await tick()
}
const state = () => useImportQueueStore.getState()
const jobs = () => state().queue.jobs
const byName = (name) => jobs().find((j) => j.name === name)
const running = () => jobs().filter((j) => j.state === 'running')
const book = (pickId, name) => ({ pickId, name, sizeBytes: 100, kind: 'book' })

function setConnectivity(online) {
  const dto = { state: online ? 'online' : 'offline', reason: online ? null : 'os-signal', since: Date.now() }
  for (const h of connectivityHandlers) h(dto)
}
function keyOf(job) {
  if (job.source.kind === 'url') return `url:${job.source.url}`
  if (job.source.kind === 'cloud') return `cloud:${job.source.externalId}`
  return job.id
}
async function finishRunning(result) {
  const job = running()[0]
  assert.ok(job, 'a job is running')
  pending.get(keyOf(job)).resolve(result)
  await settle()
}
const offline = (downloadStarted) => ({ ok: false, bookId: null, errorCode: 'offline', downloadStarted })

let passed = 0
let failed = 0
async function check(name, fn) {
  resetImportQueueForTests()
  resetConnectivityForTests()
  resetConnectivityNoticeForTests()
  calls.length = 0
  log.length = 0
  pending.clear()
  connectivityHandlers.clear()
  snapshot = null
  try {
    await startConnectivity()
    await fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failed += 1
    console.log(`  ✗ ${name}`)
    console.log(err)
  }
}

await check('(a) offline: a local pick runs first, the URL job waits', async () => {
  await startImportQueue()
  setConnectivity(false)
  await settle()
  state().addUrl('https://example.org/u.epub', 'u.epub')
  state().addPicked([book('p1', 'a.pdf')], 0, 'x')
  await settle()
  assert.equal(byName('a.pdf').state, 'running')
  assert.equal(byName('u.epub').state, 'waiting')
  assert.ok(!calls.some((c) => c[0] === 'fromUrl'), 'no download while offline')
  await finishRunning({ ok: true, bookId: 'A' })
  assert.equal(byName('u.epub').state, 'waiting', 'still waiting with nothing else to do')
  assert.ok(!calls.some((c) => c[0] === 'fromUrl'))
})

await check('(b) back online: the waiting URL job starts on the next pump', async () => {
  await startImportQueue()
  setConnectivity(false)
  state().addUrl('https://example.org/u.epub', 'u.epub')
  await settle()
  assert.equal(byName('u.epub').state, 'waiting')
  setConnectivity(true)
  await tick()
  await tick()
  assert.equal(byName('u.epub').state, 'running')
  assert.deepEqual(calls.filter((c) => c[0] === 'fromUrl'), [['fromUrl', 'https://example.org/u.epub']])
})

await check('(c) three drops after the download started → connection_dropped; Try again starts at attempts 0', async () => {
  await startImportQueue()
  state().addUrl('https://example.org/u.epub', 'u.epub')
  await settle()
  for (let attempt = 1; attempt <= 3; attempt++) {
    assert.equal(byName('u.epub').state, 'running', `attempt ${attempt} runs`)
    await finishRunning(offline(true))
    if (attempt < 3) {
      assert.equal(byName('u.epub').state, 'waiting')
      assert.equal(byName('u.epub').attempts, attempt)
      assert.equal(running().length, 0, 'held back until the connection changes')
      // Main shows the app offline (2 s steadiness), then online again.
      setConnectivity(false)
      setConnectivity(true)
      await settle()
    }
  }
  const job = byName('u.epub')
  assert.equal(job.state, 'failed')
  assert.equal(job.error.code, 'connection_dropped')
  assert.equal(job.error.retryable, true)
  state().retry(job.id)
  await settle()
  const again = byName('u.epub')
  assert.equal(again.attempts, 0)
  assert.equal(again.state, 'running')
})

await check('(d) drops before any byte never fail the job', async () => {
  await startImportQueue()
  state().addUrl('https://example.org/u.epub', 'u.epub')
  await settle()
  for (let i = 0; i < 5; i++) {
    await finishRunning(offline(false))
    assert.equal(byName('u.epub').state, 'waiting')
    assert.equal(byName('u.epub').attempts, 0)
    setConnectivity(false)
    setConnectivity(true)
    await settle()
  }
  assert.equal(byName('u.epub').state, 'running')
})

await check('(e) suspendForQuit: local jobs cancelled, the URL job back to waiting, saved THEN reported', async () => {
  await startImportQueue()
  state().addUrl('https://example.org/u.epub', 'u.epub')
  state().addPicked([book('p1', 'a.pdf')], 0, 'x')
  await settle()
  assert.equal(byName('u.epub').state, 'running')
  log.length = 0
  await suspendForQuit()
  await settle()
  assert.equal(byName('a.pdf').state, 'cancelled')
  const url = byName('u.epub')
  assert.equal(url.state, 'waiting')
  assert.equal(url.attempts, 0, 'no attempt counted')
  assert.ok(calls.some((c) => c[0] === 'cancelUrl'), 'the download is stopped in Main')
  const lastReport = log.findLastIndex((e) => e[0] === 'report')
  const lastSave = log.findLastIndex((e) => e[0] === 'save')
  assert.ok(lastSave >= 0 && lastSave < lastReport, 'snapshot saved before the final report')
  assert.equal(log[lastReport][1].running, 0)
  assert.deepEqual(
    log[lastSave][1].jobs.filter((j) => j.state === 'waiting').map((j) => j.name),
    ['u.epub'],
  )
  // The cancelled download's late answer changes nothing, and nothing new starts.
  pending.get('url:https://example.org/u.epub').resolve({ ok: false, bookId: null, errorCode: 'cancelled' })
  await settle()
  assert.equal(byName('u.epub').state, 'waiting')
  assert.equal(running().length, 0)
})

await check('(f) a restored snapshot keeps its order', async () => {
  snapshot = {
    version: 1,
    jobs: [
      { id: 'j1', batchId: null, source: { kind: 'url', url: 'https://example.org/1.epub' }, name: '1.epub', sizeBytes: null, state: 'running', queuedAt: 1, attempts: 1 },
      { id: 'j2', batchId: null, source: { kind: 'url', url: 'https://example.org/2.epub' }, name: '2.epub', sizeBytes: null, state: 'waiting', queuedAt: 2 },
      { id: 'j3', batchId: null, source: { kind: 'url', url: 'https://example.org/3.epub' }, name: '3.epub', sizeBytes: null, state: 'waiting', queuedAt: 3 },
    ],
  }
  await startImportQueue()
  await settle()
  assert.deepEqual(jobs().map((j) => j.name), ['1.epub', '2.epub', '3.epub'])
  assert.equal(byName('1.epub').state, 'running', 'the job that was running comes back first')
  assert.equal(byName('1.epub').attempts, 1)
  await finishRunning({ ok: true, bookId: 'B1' })
  assert.equal(byName('2.epub').state, 'running')
  await finishRunning({ ok: true, bookId: 'B2' })
  assert.equal(byName('3.epub').state, 'running')
})

const cloudJob = (id, provider, queuedAt) => ({
  id,
  batchId: null,
  source: { kind: 'cloud', provider, externalId: `x-${id}`, title: `${id}.epub`, formatHint: 'epub' },
  name: `${id}.epub`,
  sizeBytes: null,
  state: 'waiting',
  queuedAt,
})

await check('(g) restored cloud job: unlinked provider → cloud_account_unlinked; no check registered → waits', async () => {
  snapshot = { version: 1, jobs: [cloudJob('c1', 'dropbox', 1), cloudJob('c2', 'onedrive', 2)] }
  await startImportQueue()
  await settle()
  assert.ok(jobs().every((j) => j.state === 'waiting'), 'no check registered yet: both wait')
  assert.ok(!calls.some((c) => c[0] === 'cloud'))
  registerLinkedProviderCheck(async (provider) => provider === 'onedrive')
  await settle()
  const c1 = byName('c1.epub')
  assert.equal(c1.state, 'failed')
  assert.equal(c1.error.code, 'cloud_account_unlinked')
  assert.equal(c1.error.retryable, false)
  assert.deepEqual(c1.error.message, { key: 'network.queue.relinkProvider', params: { provider: 'Dropbox' } })
  assert.equal(byName('c2.epub').state, 'running', 'the linked provider downloads')
  const call = calls.find((c) => c[0] === 'cloud')
  assert.equal(call[1], 'onedrive')
  assert.equal(call[2].externalId, 'x-c2')
  assert.ok(!('downloadUrl' in call[2]), 'no remote ref for OneDrive')
})

await check('(g2) addCloud keeps the Dropbox path only, never a token', async () => {
  await startImportQueue()
  state().addCloud('dropbox', { externalId: 'id:1', title: 'Book', formatHint: 'epub', downloadUrl: '/Books/Book.epub', fileSizeBytes: 10 })
  await settle()
  const job = byName('Book')
  assert.deepEqual(job.source, {
    kind: 'cloud',
    provider: 'dropbox',
    externalId: 'id:1',
    title: 'Book',
    formatHint: 'epub',
    remoteRef: '/Books/Book.epub',
    sizeBytes: 10,
  })
  assert.equal(job.state, 'running')
  state().cancel(job.id)
  await settle()
  assert.ok(calls.some((c) => c[0] === 'cancelCloud' && c[1] === 'id:1'))
})

await check('(h) one notice per shown change, only when URL / cloud jobs exist', async () => {
  startConnectivityNotice()
  setConnectivity(false)
  setConnectivity(true)
  await settle()
  assert.equal(useConnectivityNoticeStore.getState().current, null, 'no network job: no notice')
  await startImportQueue()
  state().addUrl('https://example.org/u.epub', 'u.epub')
  state().addUrl('https://example.org/v.epub', 'v.epub')
  await settle()
  setConnectivity(false)
  let notice = useConnectivityNoticeStore.getState().current
  assert.deepEqual(notice.message, { key: 'network.notice.lost', params: { count: 2 } })
  const firstId = notice.id
  setConnectivity(false)
  assert.equal(useConnectivityNoticeStore.getState().current.id, firstId, 'an unchanged state says nothing new')
  setConnectivity(true)
  notice = useConnectivityNoticeStore.getState().current
  assert.deepEqual(notice.message, { key: 'network.notice.backShort', params: { count: 2 } })
  assert.notEqual(notice.id, firstId, 'the next change replaces the notice')
  useConnectivityNoticeStore.getState().dismiss()
  assert.equal(useConnectivityNoticeStore.getState().current, null)
  resetConnectivityNoticeForTests()
})

resetImportQueueForTests()
resetConnectivityNoticeForTests()
console.log(`spike:network:queue — ${passed} checks passed${failed ? `, ${failed} FAILED` : ''}`)
process.exit(failed ? 1 : 0)
