/**
 * The phone's book text index store (spec 020-5, T009 / T018) on the migrated Mobile schema, on `node:sqlite` (no
 * FTS5: the FTS table, its trigger and the flag row are left out by `migrateWithoutFts`).
 */
import { Book, DocumentFormat, WORD_RULE_VERSION } from '@core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MobileBookIndexStore, skippedUnitOf, type IndexChunkInput } from '../stores/book-index-store'
import { MobileLibraryStore, bookFilePath } from '../stores/library-store'
import { migrateWithoutFts } from './migrate-without-fts'
import { createNodeSqliteDriver, type NodeSqliteDriver } from './node-sqlite-driver'

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

const chunk = (n: number, words: number, langs: Record<string, number> = { en: words }): IndexChunkInput => ({
  id: `${ID}:${n}`,
  content: `chunk ${n}`,
  locationStart: JSON.stringify({ kind: 'text-offset', offset: 0, blockId: 'spine:0', chapterIndex: n }),
  locationEnd: JSON.stringify({ kind: 'text-offset', offset: 9, blockId: 'spine:0', chapterIndex: n }),
  wordCount: words,
  wordLangs: langs,
})

let driver: NodeSqliteDriver
let store: MobileBookIndexStore

beforeEach(async () => {
  driver = createNodeSqliteDriver()
  await migrateWithoutFts(driver)
  await new MobileLibraryStore(driver).save(
    new Book({ id: ID, title: 'T', filePath: bookFilePath(ID), format: DocumentFormat.Epub, sha256: 'a'.repeat(64), addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
  )
  store = new MobileBookIndexStore(driver, () => '2026-12-04T00:00:00.000Z')
  await store.prepare(ID)
})
afterEach(() => driver.close())

describe('MobileBookIndexStore', () => {
  it('prepares a new book as building from part 0 under the current rule', async () => {
    expect(await store.getState(ID)).toMatchObject({ ruleVersion: WORD_RULE_VERSION, status: 'building', nextPart: 0, attempts: 0, skipped: [] })
  })

  it('beginPart raises attempts and attempt_part', async () => {
    expect(await store.beginPart(ID, 3)).toBe(1)
    expect(await store.beginPart(ID, 3)).toBe(2)
    expect(await store.getState(ID)).toMatchObject({ attemptPart: 3, attempts: 2 })
    expect(await store.beginPart(ID, 4)).toBe(1)
  })

  it('commitPart writes the chunks continuously, sets next_part and clears attempts', async () => {
    await store.beginPart(ID, 0)
    await store.commitPart(ID, 0, [chunk(0, 10), chunk(1, 5, { vi: 3, zh: 2 })], ['chunk 0', 'chunk 1'])
    await store.beginPart(ID, 1)
    await store.commitPart(ID, 1, [chunk(2, 7)], ['chunk 2'])

    const rows = await store.pageOfChunks(ID, 0, 10)
    expect(rows.map((r) => [r.chunk_index, r.part_index, r.word_start, r.word_count])).toEqual([
      [0, 0, 0, 10],
      [1, 0, 10, 5],
      [2, 1, 15, 7],
    ])
    expect(JSON.parse(rows[1]!.word_langs)).toEqual({ vi: 3, zh: 2 })
    expect(await store.getState(ID)).toMatchObject({ nextPart: 2, attemptPart: null, attempts: 0 })
    expect(await store.stats(ID)).toEqual({ chunkCount: 3, totalWords: 22 })
    expect(await store.wordTotals(ID)).toEqual([
      { lang: 'en', words: 17 },
      { lang: 'vi', words: 3 },
      { lang: 'zh', words: 2 },
    ])
    expect(await store.wordTotals(ID, { from: 1, to: 1 })).toEqual([
      { lang: 'vi', words: 3 },
      { lang: 'zh', words: 2 },
    ])
  })

  it('commitPart is all-or-nothing', async () => {
    await store.beginPart(ID, 0)
    await expect(store.commitPart(ID, 0, [chunk(0, 10), { ...chunk(0, 4) }], ['a', 'b'])).rejects.toThrow() // duplicate id
    expect(await store.pageOfChunks(ID, 0, 10)).toEqual([])
    expect(await store.getState(ID)).toMatchObject({ nextPart: 0, attemptPart: 0, attempts: 1 })
  })

  it('skipPart appends to skipped_json with the unit of the format and moves on', async () => {
    await store.beginPart(ID, 0)
    await store.skipPart(ID, { part: 0, chapterIndex: 0, unit: skippedUnitOf('epub'), reason: 'failed_twice' })
    await store.skipPart(ID, { part: 1, chapterIndex: 7, unit: skippedUnitOf('pdf'), reason: 'too_large' })
    expect(await store.getState(ID)).toMatchObject({
      nextPart: 2,
      attempts: 0,
      skipped: [
        { part: 0, chapterIndex: 0, unit: 'section', reason: 'failed_twice' },
        { part: 1, chapterIndex: 7, unit: 'page', reason: 'too_large' },
      ],
    })
  })

  it('hasFts is false without the flag row and true with it', async () => {
    expect(await store.hasFts()).toBe(false)
    await driver.run("INSERT INTO app_meta (key, value) VALUES ('book_index.fts', 'trigram')")
    expect(await new MobileBookIndexStore(driver).hasFts()).toBe(true)
  })

  it('resets a book built under another rule version', async () => {
    await store.commitPart(ID, 0, [chunk(0, 10)], ['x'])
    await store.markReady(ID)
    await driver.run('UPDATE book_index_state SET rule_version = ? WHERE book_id = ?', [WORD_RULE_VERSION + 1, ID])
    expect(await store.booksToResume()).toEqual([{ bookId: ID, addedAt: '2026-01-01T00:00:00.000Z' }])
    const state = await store.prepare(ID)
    expect(state).toMatchObject({ ruleVersion: WORD_RULE_VERSION, status: 'building', nextPart: 0 })
    expect(await store.pageOfChunks(ID, 0, 10)).toEqual([])
  })

  it('deleting the book removes its chunks and its state', async () => {
    await store.commitPart(ID, 0, [chunk(0, 10)], ['x'])
    await driver.run('DELETE FROM books WHERE id = ?', [ID])
    expect(await driver.query('SELECT * FROM book_chunks')).toEqual([])
    expect(await store.getState(ID)).toBeNull()
  })
})
