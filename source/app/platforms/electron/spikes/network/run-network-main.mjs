/**
 * Spec 021: Main-side checks of working without a network connection — automated, Node only.
 *
 *   npm run spike:network:main
 *
 * T018 (foundation):
 *   (a) a server that never sends headers → `no-response`, `started: false` (shortened limit, plus ONE real-time run
 *       with the default 15 s, ± 1 s);
 *   (b) headers then silence → `connection-lost`, `started: true`;
 *   (c) socket destroyed mid-body → `connection-lost`;
 *   (d) closed port → `unreachable`;
 *   (e) a 404 passes through as a `Response`;
 *   (f) a caller abort → `cancelled` (before the headers and mid-body);
 *   (g) `checkReachable` with a fake fetch: all fail → false, one 500 → true; the request carries no data;
 *   (h) the connectivity monitor with a fake OS signal / check / clock follows the core reducer end to end,
 *       including "OS offline → no check".
 * T020 (URL fetcher, US1), through `https://local.test/…` mapped onto the local server:
 *   (i) a server that never answers + the check fails → `offline`, `downloadStarted: false`, the app goes offline;
 *   (j) the same with the check succeeding → `server_unreachable`, the app stays online;
 *   (k) an HTML page → `not_direct_file`; (l) a 404 → `http_status` with a translated message (no raw text);
 *   (m0) a stall mid-body → `offline`, `downloadStarted: true`, and no temp file is left (FR-007).
 * Later tasks add model download / sweep scenarios (T048). See README.md.
 *
 * `--quick` skips the real-time 15 s run. Exits 1 on any failed scenario.
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { isNetworkFailureError } from '@core'
import { guardedFetch, onFailureObserved } from '../../network/guarded-fetch.ts'
import { checkReachable } from '../../network/reachability-check.ts'
import { createConnectivityMonitor } from '../../network/connectivity-monitor.ts'
import { HttpUrlFetcher, UrlFetchError } from '../../adapters/http-url-fetcher.ts'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const quick = process.argv.includes('--quick')
const results = []

async function scenario(name, fn) {
  const started = Date.now()
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ✓ ${name} (${Date.now() - started} ms)`)
  } catch (err) {
    results.push({ name, ok: false })
    console.log(`  ✗ ${name}\n    ${err?.stack ?? err}`)
  }
}

/** A local server whose behaviour is chosen per path. */
function startServer(routes) {
  const sockets = new Set()
  const server = http.createServer((req, res) => {
    const route = routes[new URL(req.url, 'http://x').pathname]
    if (route) route(req, res)
    else {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('not here')
    }
  })
  server.on('connection', (s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({
        url: (p) => `http://127.0.0.1:${port}${p}`,
        close: () =>
          new Promise((r) => {
            for (const s of sockets) s.destroy()
            server.close(() => r())
          }),
      })
    })
  })
}

async function expectFailure(promise, kind, started) {
  try {
    const value = await promise
    assert.fail(`expected a ${kind} failure, got ${value}`)
  } catch (err) {
    if (err?.code === 'ERR_ASSERTION') throw err
    assert.ok(isNetworkFailureError(err), `not a NetworkFailureError: ${err}`)
    assert.equal(err.failure.kind, kind)
    if (started !== undefined) assert.equal(err.failure.started, started)
    return err
  }
}

async function readAll(response) {
  const reader = response.body.getReader()
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return total
    total += value.byteLength
  }
}

const observed = []
onFailureObserved((f) => observed.push(f.kind))

const server = await startServer({
  '/never': () => {
    /* never answers */
  },
  '/stall': (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    res.write(Buffer.alloc(1024))
    /* then silence */
  },
  '/reset': (req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1000000' })
    res.write(Buffer.alloc(4096))
    setTimeout(() => req.socket.destroy(), 50)
  },
  '/ok': (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    res.end(Buffer.alloc(10_000))
  },
  '/slow-ok': (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    let n = 0
    const timer = setInterval(() => {
      res.write(Buffer.alloc(100))
      if (++n === 5) {
        clearInterval(timer)
        res.end()
      }
    }, 100)
  },
})

console.log('spike:network:main — guarded fetch')

await scenario('(a) no headers → no-response, started false (shortened limit)', async () => {
  const t0 = Date.now()
  await expectFailure(guardedFetch(server.url('/never'), {}, { noResponseMs: 300 }), 'no-response', false)
  const took = Date.now() - t0
  assert.ok(took >= 280 && took < 1_500, `took ${took} ms`)
})

await scenario('(a) onSlowResponse fires before the no-response limit', async () => {
  let slowAt = null
  const t0 = Date.now()
  await expectFailure(
    guardedFetch(server.url('/never'), {}, {
      noResponseMs: 600,
      slowResponseMs: 200,
      onSlowResponse: () => (slowAt = Date.now() - t0),
    }),
    'no-response',
  )
  assert.ok(slowAt !== null && slowAt >= 180 && slowAt < 600, `slow at ${slowAt}`)
})

if (!quick) {
  await scenario('(a) no headers → no-response at 15 s ± 1 s with the default limit (real time)', async () => {
    const t0 = Date.now()
    await expectFailure(guardedFetch(server.url('/never')), 'no-response', false)
    const took = Date.now() - t0
    assert.ok(took >= 14_000 && took <= 16_000, `took ${took} ms`)
  })
}

await scenario('(b) headers then silence → connection-lost, started true', async () => {
  const response = await guardedFetch(server.url('/stall'), {}, { noDataMs: 300 })
  assert.equal(response.status, 200)
  await expectFailure(readAll(response), 'connection-lost', true)
})

await scenario('(b) a slow but steady body is not cut off', async () => {
  const response = await guardedFetch(server.url('/slow-ok'), {}, { noDataMs: 300 })
  assert.equal(await readAll(response), 500)
})

await scenario('(c) socket destroyed mid-body → connection-lost', async () => {
  const response = await guardedFetch(server.url('/reset'), {}, { noDataMs: 5_000 })
  await expectFailure(readAll(response), 'connection-lost', true)
})

await scenario('(d) closed port → unreachable', async () => {
  const gone = await startServer({})
  const url = gone.url('/x')
  await gone.close()
  await expectFailure(guardedFetch(url, {}, { noResponseMs: 3_000 }), 'unreachable', false)
})

await scenario('(e) a 404 passes through as a Response', async () => {
  const response = await guardedFetch(server.url('/missing'))
  assert.equal(response.status, 404)
  assert.equal(await response.text(), 'not here')
})

await scenario('(e) a complete body arrives whole', async () => {
  const response = await guardedFetch(server.url('/ok'))
  assert.equal(response.url, server.url('/ok'))
  assert.equal(await readAll(response), 10_000)
})

await scenario('(f) a caller abort before the headers → cancelled', async () => {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 100)
  await expectFailure(guardedFetch(server.url('/never'), {}, { signal: controller.signal }), 'cancelled', false)
})

await scenario('(f) a caller abort through init.signal mid-body → cancelled, started true', async () => {
  const controller = new AbortController()
  const response = await guardedFetch(server.url('/stall'), { signal: controller.signal }, { noDataMs: 5_000 })
  setTimeout(() => controller.abort(), 100)
  await expectFailure(readAll(response), 'cancelled', true)
})

await scenario('(f) an already aborted signal never sends the request', async () => {
  let called = false
  const fetchImpl = async () => {
    called = true
    return new Response('x')
  }
  await expectFailure(guardedFetch('https://example.invalid/', {}, { signal: AbortSignal.abort(), fetchImpl }), 'cancelled')
  assert.equal(called, false)
})

await scenario('every failure is observed (onFailureObserved)', async () => {
  assert.ok(observed.includes('no-response'))
  assert.ok(observed.includes('connection-lost'))
  assert.ok(observed.includes('unreachable'))
  assert.ok(observed.includes('cancelled'))
})

await server.close()

console.log('spike:network:main — reachability check')

await scenario('(g) every endpoint fails → false', async () => {
  const fetchImpl = async () => {
    throw new TypeError('fetch failed')
  }
  assert.equal(await checkReachable(fetchImpl, { urls: ['https://a.example/', 'https://b.example/'] }), false)
})

await scenario('(g) one endpoint answers 500 → true; the request carries no data', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, init })
    if (url === 'https://b.example/') return new Response(null, { status: 500 })
    throw new TypeError('fetch failed')
  }
  assert.equal(await checkReachable(fetchImpl, { urls: ['https://a.example/', 'https://b.example/'] }), true)
  for (const { url, init } of seen) {
    assert.equal(new URL(url).search, '')
    assert.equal(init.method, 'HEAD')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.headers, undefined)
    assert.equal(init.body, undefined)
  }
})

await scenario('(g) endpoints that never answer → false after the timeout', async () => {
  const fetchImpl = (_url, init) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
  const t0 = Date.now()
  assert.equal(await checkReachable(fetchImpl, { urls: ['https://a.example/'], timeoutMs: 200 }), false)
  assert.ok(Date.now() - t0 < 1_000)
})

await scenario('(g) the default endpoints are the two fixed hosts', async () => {
  const urls = []
  await checkReachable(async (url) => {
    urls.push(url)
    throw new Error('x')
  })
  assert.deepEqual(urls.sort(), ['https://graph.microsoft.com/', 'https://huggingface.co/'])
})

console.log('spike:network:main — connectivity monitor')

/** A fake clock + interval timers, advanced by hand. */
function fakeTime() {
  let now = 1_000_000
  const timers = new Set()
  return {
    now: () => now,
    every(ms, fn) {
      const t = { ms, fn, next: now + ms }
      timers.add(t)
      return { cancel: () => timers.delete(t) }
    },
    async advance(ms) {
      const end = now + ms
      while (now < end) {
        now += 100
        for (const t of [...timers]) {
          if (timers.has(t) && t.next <= now) {
            t.next += t.ms
            t.fn()
          }
        }
        await new Promise((r) => setImmediate(r))
      }
    },
    activeTimers: () => timers.size,
  }
}

function makeMonitor({ online = true, reachable = true } = {}) {
  const time = fakeTime()
  const env = { online, reachable, checks: 0, broadcasts: [] }
  const monitor = createConnectivityMonitor({
    now: time.now,
    isOnlineFn: () => env.online,
    checkFn: async () => {
      env.checks += 1
      return env.reachable
    },
    every: (ms, fn) => time.every(ms, fn),
    broadcast: (dto) => env.broadcasts.push(dto),
  })
  monitor.start()
  return { monitor, time, env }
}

await scenario('(h) OS offline → shown offline after the 2 s steadiness, broadcast once; back online likewise', async () => {
  const { monitor, time, env } = makeMonitor()
  assert.equal(time.activeTimers(), 1, 'only the OS poll runs while nothing settles')
  env.online = false
  await time.advance(2_000) // poll sees it
  assert.equal(monitor.state().raw, 'offline')
  assert.equal(monitor.isOnline(), true)
  await time.advance(3_000)
  assert.equal(monitor.isOnline(), false)
  assert.equal(monitor.get().reason, 'os-signal')
  assert.equal(env.broadcasts.length, 1)
  assert.equal(time.activeTimers(), 1, 'the tick stops once settled')
  env.online = true
  await time.advance(5_000)
  assert.equal(monitor.isOnline(), true)
  assert.equal(env.broadcasts.length, 2)
  assert.equal(env.checks, 0, 'no check for an OS-signal change')
})

await scenario('(h) a 1 s flap is never shown', async () => {
  const { monitor, time, env } = makeMonitor()
  env.online = false
  await time.advance(2_000)
  env.online = true
  await time.advance(2_000)
  await time.advance(5_000)
  assert.equal(monitor.isOnline(), true)
  assert.equal(env.broadcasts.length, 0)
})

await scenario('(h) a confirmed failure flips the app offline and re-checks every 30 s until reachable', async () => {
  const { monitor, time, env } = makeMonitor({ reachable: false })
  const verdict = await monitor.resolveFailure({ kind: 'no-response', started: false })
  assert.deepEqual(verdict, { kind: 'offline', started: false })
  assert.equal(env.checks, 1)
  assert.equal(monitor.state().reason, 'network-failure')
  await time.advance(3_000)
  assert.equal(monitor.isOnline(), false)
  assert.equal(monitor.get().reason, 'network-failure')
  await time.advance(28_000) // 31 s after the failure
  assert.equal(env.checks, 2)
  await time.advance(30_000)
  assert.equal(env.checks, 3)
  env.reachable = true
  await time.advance(30_000)
  assert.equal(env.checks, 4)
  await time.advance(3_000)
  assert.equal(monitor.isOnline(), true)
  assert.equal(monitor.get().reason, null)
  await time.advance(60_000)
  assert.equal(env.checks, 4, 'no check while online')
})

await scenario('(h) a reachable internet → refused server_unreachable, the app stays online', async () => {
  const { monitor, time, env } = makeMonitor({ reachable: true })
  const verdict = await monitor.resolveFailure({ kind: 'unreachable', started: false })
  assert.deepEqual(verdict, { kind: 'refused', reason: 'server_unreachable', started: false })
  await time.advance(5_000)
  assert.equal(monitor.isOnline(), true)
  assert.equal(env.broadcasts.length, 0)
})

await scenario('(h) OS offline during a network failure → no check until the OS is back', async () => {
  const { monitor, time, env } = makeMonitor({ reachable: false })
  await monitor.resolveFailure({ kind: 'connection-lost', started: true })
  env.online = false
  await time.advance(120_000)
  assert.equal(env.checks, 1, 'only the first confirmation check')
  assert.equal(monitor.get().reason, 'os-signal')
  // Failures while the OS says offline need no check either.
  const verdict = await monitor.resolveFailure({ kind: 'no-response', started: false })
  assert.equal(verdict.kind, 'offline')
  assert.equal(env.checks, 1)
  env.online = true
  await time.advance(5_000)
  assert.equal(monitor.isOnline(), true)
})

await scenario('(h) concurrent failures share one check; cancelled / refused pass through without one', async () => {
  const { monitor, env } = makeMonitor({ reachable: false })
  const [a, b] = await Promise.all([
    monitor.resolveFailure({ kind: 'no-response', started: false }),
    monitor.resolveFailure({ kind: 'connection-lost', started: true }),
  ])
  assert.equal(a.kind, 'offline')
  assert.equal(b.kind, 'offline')
  assert.equal(env.checks, 1)
  assert.equal((await monitor.resolveFailure({ kind: 'cancelled', started: true })).kind, 'cancelled')
  assert.equal((await monitor.resolveFailure({ kind: 'refused', httpStatus: 404, started: true })).kind, 'refused')
  assert.equal(env.checks, 1)
})

await scenario('(h) stop() leaves no timer', async () => {
  const { monitor, time, env } = makeMonitor()
  env.online = false
  await time.advance(2_500)
  monitor.stop()
  assert.equal(time.activeTimers(), 0)
})

console.log('spike:network:main — URL fetcher (US1)')

const urlServer = await startServer({
  '/never': () => {},
  '/page': (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<html></html>')
  },
  '/book.epub': (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/epub+zip' })
    res.end(Buffer.alloc(2048))
  },
  '/stall.epub': (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/epub+zip', 'content-length': '100000' })
    res.write(Buffer.alloc(4096))
  },
})
/** `https://local.test/<path>` → the local HTTP server (the fetcher accepts only https). */
const mappedFetch = (input, init) => {
  const u = new URL(String(input))
  return fetch(urlServer.url(u.pathname), init)
}
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'rb-spike-network-'))

function urlFetcherWith({ reachable }) {
  const { monitor, time, env } = makeMonitor({ reachable })
  const fetcher = new HttpUrlFetcher({
    fetchImpl: mappedFetch,
    resolveFailure: (f) => monitor.resolveFailure(f),
    startEarlyCheck: () => monitor.startEarlyCheck(),
    tempRoot: () => tempRoot,
    noResponseMs: 400,
    noDataMs: 400,
  })
  return { fetcher, monitor, time, env }
}

async function expectUrlError(promise, code) {
  try {
    await promise
    assert.fail(`expected ${code}`)
  } catch (err) {
    if (err?.code === 'ERR_ASSERTION') throw err
    assert.ok(err instanceof UrlFetchError, `not a UrlFetchError: ${err?.stack ?? err}`)
    assert.equal(err.code, code, err.message)
    return err
  }
}

await scenario('(i) no answer + nothing reachable → offline, downloadStarted false, the app goes offline', async () => {
  const { fetcher, monitor, time, env } = urlFetcherWith({ reachable: false })
  const t0 = Date.now()
  const err = await expectUrlError(fetcher.fetch('https://local.test/never'), 'offline')
  assert.equal(err.downloadStarted, false)
  assert.ok(Date.now() - t0 < 2_000)
  assert.ok(env.checks >= 1)
  assert.equal(monitor.state().raw, 'offline')
  assert.equal(monitor.state().reason, 'network-failure')
  await time.advance(3_000)
  assert.equal(monitor.isOnline(), false)
  assert.ok(!/fetch|abort|ECONN|TypeError/i.test(err.message), err.message)
})

await scenario('(j) no answer but the internet works → server_unreachable, the app stays online', async () => {
  const { fetcher, monitor, time } = urlFetcherWith({ reachable: true })
  await expectUrlError(fetcher.fetch('https://local.test/never'), 'server_unreachable')
  await time.advance(3_000)
  assert.equal(monitor.isOnline(), true)
})

await scenario('(k) an HTML page → not_direct_file (unchanged)', async () => {
  const { fetcher } = urlFetcherWith({ reachable: true })
  await expectUrlError(fetcher.fetch('https://local.test/page'), 'not_direct_file')
})

await scenario('(l) a 404 → http_status with a translated message, no raw text', async () => {
  const { fetcher, env } = urlFetcherWith({ reachable: true })
  const err = await expectUrlError(fetcher.fetch('https://local.test/missing'), 'http_status')
  assert.match(err.message, /404/)
  assert.ok(!/Download failed/.test(err.message))
  assert.equal(env.checks, 0, 'an HTTP refusal needs no reachability check')
})

await scenario('(m0) a stall mid-body → offline, downloadStarted true, no temp file left', async () => {
  const { fetcher } = urlFetcherWith({ reachable: false })
  const err = await expectUrlError(fetcher.fetch('https://local.test/stall.epub'), 'offline')
  assert.equal(err.downloadStarted, true)
  const left = (await readdir(tempRoot)).filter((n) => n.startsWith('rb-import-'))
  assert.deepEqual(left, [])
})

await scenario('a good download lands in one temp file', async () => {
  const { fetcher } = urlFetcherWith({ reachable: true })
  const result = await fetcher.fetch('https://local.test/book.epub')
  assert.equal(result.suggestedFileName, 'book.epub')
  await rm(result.tempPath, { force: true })
})

await urlServer.close()
await rm(tempRoot, { recursive: true, force: true })

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed`)
process.exit(failed.length === 0 ? 0 : 1)
