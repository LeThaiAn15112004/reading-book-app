import { describe, expect, it } from 'vitest'
import { Book, DocumentFormat, libraryCodec, parseMetadata, sanitizeDurationSeconds } from '../../src/index.js'
import type { BookRow } from '../../src/db/library/codec.js'

/** Spec 022 T013: the optional `metadata_json.durationSeconds` of phone-imported audiobooks. */
const props = {
  id: 'a1',
  title: 'Audio',
  filePath: 'books/a1/file',
  format: DocumentFormat.Mp3,
  sha256: 'b'.repeat(64),
  addedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function row(metadata: Record<string, unknown>): BookRow {
  return {
    id: 'a1',
    title: 'Audio',
    file_path: 'books/a1/file',
    normalized_path: null,
    file_format: 'mp3',
    cover_path: null,
    sha256: 'b'.repeat(64),
    is_favorite: 0,
    reading_status: 'not-started',
    source_url: null,
    source_provider: null,
    external_id: null,
    metadata_json: JSON.stringify(metadata),
    genres_json: '[]',
    reading_state_json: '{}',
    added_at: props.addedAt,
    updated_at: props.updatedAt,
  }
}

describe('sanitizeDurationSeconds', () => {
  it('keeps a finite number > 0', () => {
    expect(sanitizeDurationSeconds(93_784.25)).toBe(93_784.25)
    expect(sanitizeDurationSeconds(0.5)).toBe(0.5)
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '120', null, undefined, {}])('drops %j', (v) => {
    expect(sanitizeDurationSeconds(v)).toBeUndefined()
  })
})

describe('durationSeconds through the library codec', () => {
  it('a valid value is written and read back (round trip)', () => {
    const values = libraryCodec.bookToRowValues(new Book({ ...props, durationSeconds: 3600.5 }))
    const metadata = JSON.parse(values[11] as string) as Record<string, unknown>
    expect(metadata.durationSeconds).toBe(3600.5)
    expect(libraryCodec.bookFromRow(row(metadata)).durationSeconds).toBe(3600.5)
  })

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('an invalid value (%s) is never written', (bad) => {
    const book = new Book({ ...props, durationSeconds: bad })
    expect(book.durationSeconds).toBeUndefined()
    const metadata = JSON.parse(libraryCodec.bookToRowValues(book)[11] as string) as Record<string, unknown>
    expect('durationSeconds' in metadata).toBe(false)
  })

  it.each([0, -1, 'long', null, true])('a stored invalid value (%j) reads as absent', (bad) => {
    expect(libraryCodec.bookFromRow(row({ fileSizeBytes: 10, durationSeconds: bad })).durationSeconds).toBeUndefined()
  })

  it('a Desktop row without the key is unchanged: same metadata written back, no durationSeconds', () => {
    const desktop = { fileSizeBytes: 1000, description: 'Album: X' }
    const book = libraryCodec.bookFromRow(row(desktop))
    expect(book.durationSeconds).toBeUndefined()
    expect(JSON.parse(libraryCodec.bookToRowValues(book)[11] as string)).toEqual(desktop)
    expect(parseMetadata(JSON.stringify(desktop))).toEqual(desktop)
  })
})
