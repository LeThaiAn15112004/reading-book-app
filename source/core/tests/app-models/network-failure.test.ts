import { describe, expect, it } from 'vitest'
import {
  classifyFetchError,
  isNetworkFailureError,
  NetworkFailureError,
  verdictOf,
  type NetworkFailure,
} from '../../src/app-models/network-failure'

const withCode = (code: string): Error => Object.assign(new Error('x'), { code })
const withCauseCode = (code: string): Error => new TypeError('fetch failed', { cause: withCode(code) })
const abortError = (): Error => Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })

describe('classifyFetchError', () => {
  const codes = [
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNREFUSED',
    'ECONNRESET',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'ETIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET',
  ]
  for (const code of codes) {
    it(`${code} (own code or cause code) → unreachable`, () => {
      expect(classifyFetchError(withCode(code))).toBe('unreachable')
      expect(classifyFetchError(withCauseCode(code))).toBe('unreachable')
    })
  }

  it('AbortError with reason no-response → no-response', () => {
    expect(classifyFetchError(abortError(), 'no-response')).toBe('no-response')
  })

  it('AbortError with reason no-data → connection-lost', () => {
    expect(classifyFetchError(abortError(), 'no-data')).toBe('connection-lost')
  })

  it('AbortError with reason cancelled → cancelled', () => {
    expect(classifyFetchError(abortError(), 'cancelled')).toBe('cancelled')
  })

  it("TypeError('fetch failed') with no cause → unreachable", () => {
    expect(classifyFetchError(new TypeError('fetch failed'))).toBe('unreachable')
  })

  it('anything else → unreachable', () => {
    expect(classifyFetchError(new Error('something'))).toBe('unreachable')
    expect(classifyFetchError('a string')).toBe('unreachable')
    expect(classifyFetchError(null)).toBe('unreachable')
    expect(classifyFetchError(undefined)).toBe('unreachable')
  })

  it('a NetworkFailureError keeps its own kind', () => {
    const e = new NetworkFailureError({ kind: 'connection-lost', started: true })
    expect(classifyFetchError(e)).toBe('connection-lost')
  })
})

describe('verdictOf', () => {
  const f = (kind: NetworkFailure['kind'], started = false, httpStatus?: number): NetworkFailure =>
    httpStatus === undefined ? { kind, started } : { kind, started, httpStatus }

  it('refused and cancelled pass through, whatever the check says', () => {
    for (const reachable of [true, false]) {
      expect(verdictOf(f('refused', true, 404), reachable)).toEqual({
        kind: 'refused',
        reason: 'http_status',
        httpStatus: 404,
        started: true,
      })
      expect(verdictOf(f('cancelled', true), reachable)).toEqual({ kind: 'cancelled', started: true })
    }
  })

  for (const kind of ['no-response', 'connection-lost', 'unreachable'] as const) {
    it(`${kind}: nothing reachable → offline`, () => {
      expect(verdictOf(f(kind, true), false)).toEqual({ kind: 'offline', started: true })
      expect(verdictOf(f(kind, false), false)).toEqual({ kind: 'offline', started: false })
    })
    it(`${kind}: the internet is reachable → refused server_unreachable`, () => {
      expect(verdictOf(f(kind), true)).toEqual({ kind: 'refused', reason: 'server_unreachable', started: false })
    })
  }
})

describe('NetworkFailureError', () => {
  it('carries the failure and is recognised', () => {
    const e = new NetworkFailureError({ kind: 'no-response', started: false })
    expect(e).toBeInstanceOf(Error)
    expect(e.failure).toEqual({ kind: 'no-response', started: false })
    expect(e.name).toBe('NetworkFailureError')
    expect(isNetworkFailureError(e)).toBe(true)
  })

  it('a plain error or a look-alike without a failure is not one', () => {
    expect(isNetworkFailureError(new Error('x'))).toBe(false)
    expect(isNetworkFailureError(Object.assign(new Error('x'), { name: 'NetworkFailureError' }))).toBe(false)
    expect(isNetworkFailureError(null)).toBe(false)
  })

  it('an error that lost its class (another realm) is still recognised by name + failure', () => {
    const lookAlike = Object.assign(new Error('x'), {
      name: 'NetworkFailureError',
      failure: { kind: 'unreachable', started: false },
    })
    expect(isNetworkFailureError(lookAlike)).toBe(true)
  })
})
