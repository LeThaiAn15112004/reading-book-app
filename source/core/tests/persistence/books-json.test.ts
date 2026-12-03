import { describe, expect, it } from 'vitest'
import { durationMetadataPatch, metadataDurationSeconds, parseMetadata } from '../../src/persistence/books-json'

/** Spec 022 T013 (research R13): the optional `metadata_json.durationSeconds` of a phone audiobook. */
describe('metadataDurationSeconds', () => {
  it('keeps a usable length', () => {
    expect(metadataDurationSeconds(parseMetadata('{"durationSeconds":51200.2}'))).toBe(51200.2)
    expect(metadataDurationSeconds({ durationSeconds: 0.5 })).toBe(0.5)
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, null])('drops %s', (value) => {
    expect(metadataDurationSeconds({ durationSeconds: value as number | null })).toBeUndefined()
  })

  it('drops a non-number from stored JSON', () => {
    expect(metadataDurationSeconds(parseMetadata('{"durationSeconds":"3600"}'))).toBeUndefined()
  })

  it('a Desktop row without the key is unchanged: no duration', () => {
    const meta = parseMetadata('{"fileSizeBytes":10,"description":"Album: X"}')
    expect(metadataDurationSeconds(meta)).toBeUndefined()
    expect(meta).toEqual({ fileSizeBytes: 10, description: 'Album: X' })
  })
})

describe('durationMetadataPatch', () => {
  it('round-trips through JSON', () => {
    const patch = durationMetadataPatch(4312.4)
    expect(patch).toEqual({ durationSeconds: 4312.4 })
    expect(metadataDurationSeconds(parseMetadata(JSON.stringify(patch)))).toBe(4312.4)
  })

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY, '12', undefined, null])('refuses %s', (value) => {
    expect(durationMetadataPatch(value)).toBeNull()
  })
})
