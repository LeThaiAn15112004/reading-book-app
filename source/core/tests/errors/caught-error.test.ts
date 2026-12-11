import { describe, expect, it } from 'vitest'
import { errorCodeOf, parseCaughtError, sanitizeErrorCode, sanitizeErrorPlace, toCaughtError } from '../../src/errors/caught-error'

describe('caught-error', () => {
  it('keeps only safe characters and length', () => {
    expect(sanitizeErrorCode('TypeError')).toBe('TypeError')
    expect(sanitizeErrorCode('C:\\Users\\me\\book.pdf')).toBe('CUsersmebookpdf')
    expect(sanitizeErrorCode('x'.repeat(40))).toHaveLength(24)
    expect(sanitizeErrorCode('')).toBe('Error')
    expect(sanitizeErrorCode(42)).toBe('Error')
    expect(sanitizeErrorPlace('Reader.Sidebar/../x')).toBe('eader.idebar..x')
    expect(sanitizeErrorPlace(null)).toBe('unknown')
  })

  it('uses the error name, never its message', () => {
    const e = new TypeError('/home/me/secret.epub is broken')
    expect(errorCodeOf(e)).toBe('TypeError')
    expect(errorCodeOf('a string')).toBe('Error')
    const c = toCaughtError(e, { layer: 'L1', place: 'route.reader', at: 5 })
    expect(c).toEqual({ layer: 'L1', place: 'route.reader', code: 'TypeError', userStarted: false, at: 5 })
    expect(JSON.stringify(c)).not.toContain('secret')
  })

  it('parses only well-formed input', () => {
    const ok = { layer: 'L2', place: 'library', code: 'Error', userStarted: true, at: 1 }
    expect(parseCaughtError(ok)).toEqual(ok)
    expect(parseCaughtError({ ...ok, extra: 1 })).toBeNull()
    expect(parseCaughtError({ ...ok, layer: 'L9' })).toBeNull()
    expect(parseCaughtError({ ...ok, code: 'a b' })).toBeNull()
    expect(parseCaughtError({ ...ok, place: '/etc/passwd' })).toBeNull()
    expect(parseCaughtError({ ...ok, at: -1 })).toBeNull()
    expect(parseCaughtError(null)).toBeNull()
  })
})
