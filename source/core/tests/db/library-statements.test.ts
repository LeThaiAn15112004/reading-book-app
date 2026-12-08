import { describe, expect, it } from 'vitest'
import { Book, DocumentFormat, libraryCodec, libraryStatements as q } from '../../src/index.js'

const placeholders = (sql: string): number => (sql.match(/\?/g) ?? []).length

const book = new Book({
  id: 'b1',
  title: 'T',
  filePath: '/x/file.epub',
  format: DocumentFormat.Epub,
  sha256: 'a'.repeat(64),
  addedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

describe('library statements', () => {
  it('every builder binds exactly as many parameters as it has placeholders', () => {
    const now = '2026-01-01T00:00:00.000Z'
    const all = [
      q.selectBookById('b'),
      q.selectBookBySha256('h'),
      q.selectBookByProviderAndExternalId('p', 'e'),
      q.selectAllBooksNewestFirst(),
      q.selectAllBookIds(),
      q.selectBookFilePaths(),
      q.selectBookTitle('b'),
      q.selectBookGenres('b'),
      q.selectBookReadingStatus('b'),
      q.selectBookReadingState('b'),
      q.insertBook(libraryCodec.bookToRowValues(book, ['A'])),
      q.deleteBook('b'),
      q.deleteNotesOfBook('b'),
      q.deleteCollectionLinksOfBook('b'),
      q.deleteTxtDocumentOfBook('b'),
      q.updateReadingStatus('b', 'reading', now),
      q.updateFavorite('b', true, now),
      q.updateCoverPath('b', 'c', now),
      q.updateFilePath('b', 'f', now),
      q.updateGenres('b', '[]'),
      q.patchReadingState('b', { updatedAt: now }),
      q.updateFileFingerprint('b', 'h', '{}'),
      q.patchMetadata('b', '{}'),
      q.updateBookMetadata('b', 't', '{}', now),
      q.updateBookMetadataAndGenres('b', 't', '{}', '[]', now),
      q.selectAuthorByName('n'),
      q.insertAuthor('a', 'n', null, now),
      q.insertBookAuthor('b', 'a', 0),
      q.deleteBookAuthors('b'),
      q.selectAuthorNamesOfBook('b'),
      q.selectAllAuthorNames(),
      q.selectCollections(),
      q.selectCollectionBookIds('c'),
      q.selectAllCollectionLinks(),
      q.selectCollectionExists('c'),
      q.insertCollection('c', 'n', null, now, now),
      q.updateCollection('c', 'n', null, now),
      q.deleteCollection('c'),
      q.deleteCollectionLinks('c'),
      q.selectNextCollectionSortOrder('c'),
      q.insertCollectionBook('c', 'b', 0, now),
      q.touchCollection('c', now),
      q.deleteCollectionBook('c', 'b'),
      q.selectCollectionBookSortOrder('c', 'b'),
      q.insertAudioChapter(['i', 'b', 0, 't', 'f', 's', 'mp3', 1, 'h', null]),
      q.selectAudioChapters('b'),
      q.selectAudioChapter('b', 'c'),
      q.selectHasAudioChapters('b'),
      q.selectAudioChapterCounts(),
    ]
    for (const statement of all) expect(statement.params.length, statement.sql).toBe(placeholders(statement.sql))
  })

  it('selectCollectionBookSortOrder reads one link\'s sort_order as "value" (spec 015 Undo)', () => {
    const statement = q.selectCollectionBookSortOrder('c1', 'b1')
    expect(statement.sql).toMatch(/^SELECT sort_order AS value FROM collection_books WHERE collection_id = \? AND book_id = \?$/)
    expect(statement.params).toEqual(['c1', 'b1'])
  })

  it('the bulk-add rule: the next order is max + 1, and inserts keep a book once per collection', () => {
    expect(q.selectNextCollectionSortOrder('c').sql).toContain('COALESCE(MAX(sort_order), -1) + 1')
    expect(q.insertCollectionBook('c', 'b', 4, 't').sql).toMatch(/^INSERT OR IGNORE INTO collection_books/)
  })

  it('insertBook takes the 15 values of bookToRowValues, in column order', () => {
    const values = libraryCodec.bookToRowValues(book, ['b', 'A'])
    expect(values).toHaveLength(15)
    expect(values[0]).toBe('b1')
    expect(values[12]).toBe('["A","b"]')
    expect(q.insertBook(values).params).toEqual(values)
  })

  it('a book without a signature stores no signature member in metadata_json', () => {
    const metadata = JSON.parse(libraryCodec.bookToRowValues(book)[11] as string) as Record<string, unknown>
    expect(Object.keys(metadata).some((k) => k.startsWith('signat') || k === 'signerName' || k === 'signedAt')).toBe(false)
  })

  it('restartReading ("Read again", spec 013) = status reading + json_patch of location, percent and updatedAt', () => {
    const now = '2026-11-12T10:00:00.000Z'
    const statements = q.restartReading('b1', now)
    expect(statements).toEqual([
      q.updateReadingStatus('b1', 'reading', now),
      q.patchReadingState('b1', { lastReadLocation: 'Started', percent: 0, updatedAt: now }),
    ])
    // A merge patch: only these three keys are written, every other reading_state key is kept.
    expect(JSON.parse(statements[1]!.params[0] as string)).toEqual({ lastReadLocation: 'Started', percent: 0, updatedAt: now })
    expect(statements[1]!.sql).toContain('json_patch(reading_state_json, ?)')
    for (const statement of statements) expect(statement.params.length, statement.sql).toBe(placeholders(statement.sql))
  })
})
