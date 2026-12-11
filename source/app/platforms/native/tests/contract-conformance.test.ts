/**
 * Data contract, Mobile side (spec 008, T046 / FR-019, SC-006): the same versioned fixtures and the same runner that
 * Desktop's real stores pass (`spike:contract:fixtures`), run through `MobileOverlayStore` and `MobileLibraryStore`
 * on the Mobile baseline schema, on `node:sqlite`. Plus: the baseline has exactly Desktop's columns for every
 * first-release table.
 */
import { Book, Location, ReadingSessionState, packTxtAnnotationRef } from '@core'
import { afterAll, describe, expect, it } from 'vitest'
import { firstDifference, runOverlayContract, type ContractHost, type NoteRowRaw } from '../../../../core/tests/contracts/contract-runner'
import { loadContractFixtures } from '../../../../core/tests/contracts/fixtures'
import { columnsOf, migratedDesktopDatabase, schemaOf } from '../scripts/dump-desktop-schema.mjs'
import { migrateWithoutFts } from './migrate-without-fts'
import { MobileLibraryStore, bookFilePath } from '../stores/library-store'
import { MobileOverlayStore } from '../stores/overlay-store'
import { createNodeSqliteDriver } from './node-sqlite-driver'
import { createFakeHost } from './fake-host'
import txtFixture from '../../../../core/tests/contracts/fixtures/v1/txt-underline.json'

const FIRST_RELEASE_TABLES = ['books', 'authors', 'book_authors', 'collections', 'collection_books', 'notes']
/** Spec 020-5: the book text index (Mobile 002 = Desktop 021 + 031; their FTS5 objects are left out on node:sqlite). */
const BOOK_INDEX_TABLES = ['book_chunks', 'book_index_state', 'app_meta']
/** Spec 020-9: the TXT revision row (Mobile 003 = Desktop 025). */
const TXT_EDIT_TABLES = ['txt_documents']
/** Spec 026: chapters of a multi-chapter audiobook (Mobile 004 = Desktop 028). */
const AUDIO_CHAPTER_TABLES = ['book_audio_chapters']

describe('Mobile stores pass the Desktop data contract', async () => {
  const driver = createNodeSqliteDriver()
  afterAll(() => driver.close())
  await migrateWithoutFts(driver)
  const library = new MobileLibraryStore(driver)
  let n = 0
  const host: ContractHost = {
    overlay: new MobileOverlayStore(driver),
    library,
    async addBook(format) {
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
      await library.save(new Book({ id, title: `Contract ${format}`, filePath: bookFilePath(id), format: format as Book['format'], sha256: id.replaceAll('-', '').padEnd(64, '0'), addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }))
      return id
    },
    async noteRow(id) {
      return driver.raw.prepare('SELECT id, book_id, note_json, created_at, updated_at FROM notes WHERE id = ?').get(id) as NoteRowRaw | undefined
    },
    async insertNoteRow(row) {
      driver.raw.prepare('INSERT INTO notes (id, book_id, note_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(row.id, row.book_id, row.note_json, row.created_at, row.updated_at)
    },
    async bookRow(id) {
      return driver.raw.prepare('SELECT * FROM books WHERE id = ?').get(id) as Record<string, unknown> | undefined
    },
    async countNotes(bookId) {
      return (driver.raw.prepare('SELECT count(*) AS n FROM notes WHERE book_id = ?').get(bookId) as { n: number }).n
    },
  }
  const fixtures = loadContractFixtures()
  const results = await runOverlayContract(host, { Location, ReadingSessionState, Book }, fixtures)

  it('runs every fixture', () => {
    expect(fixtures.length).toBe(9)
    expect(results.length).toBe(39)
  })

  for (const r of results) {
    it(r.name, () => {
      expect(r.detail ?? '').toBe('')
      expect(r.ok).toBe(true)
    })
  }
})

describe('Mobile baseline schema matches Desktop', () => {
  const desktop = migratedDesktopDatabase().db
  const mobile = createNodeSqliteDriver()
  afterAll(() => {
    desktop.close()
    mobile.close()
  })

  it('has the same columns, types, defaults and keys for every first-release table', async () => {
    await migrateWithoutFts(mobile)
    for (const table of [...FIRST_RELEASE_TABLES, ...BOOK_INDEX_TABLES, ...TXT_EDIT_TABLES, ...AUDIO_CHAPTER_TABLES]) expect(columnsOf(mobile.raw, table), table).toEqual(columnsOf(desktop, table))
  })

  it('has the same indexes, and no table outside the first release', () => {
    const indexes = (db: Parameters<typeof schemaOf>[0]) =>
      schemaOf(db, [...FIRST_RELEASE_TABLES, ...BOOK_INDEX_TABLES, ...TXT_EDIT_TABLES, ...AUDIO_CHAPTER_TABLES]).filter((r) => r.type === 'index').map((r) => r.sql.replace(/\s+/g, ' '))
    expect(indexes(mobile.raw)).toEqual(indexes(desktop))
    const tables = schemaOf(mobile.raw).filter((r) => r.type === 'table').map((r) => r.name).sort()
    expect(tables).toEqual([...FIRST_RELEASE_TABLES, ...BOOK_INDEX_TABLES, ...TXT_EDIT_TABLES, ...AUDIO_CHAPTER_TABLES, 'schema_migrations'].sort())
  })
})

/**
 * Spec 020-9 (T024): the TXT contract row written by the phone's `txt.commit` WITH a text commit (no longer marks-only):
 * the note row is the fixture's, and the `txt_documents` row carries the revision, the hash and length of the new
 * text and the original's hash — the columns the computer's `SqliteTxtStore.commit` writes through the same core
 * statements (`txtStatements.upsertTxtDocument`).
 */
describe('Mobile txt.commit with a text commit writes the Desktop TXT contract', () => {
  it('note_json = the txt-underline fixture; txt_documents = revision 1 of the new text', async () => {
    const host = await createFakeHost()
    try {
      const { save, expect: wanted } = txtFixture
      const { before, highlight, after } = save.selectionText
      const original = `${'x'.repeat(save.txtAnnotation.startOffset - before.length)}${before}${highlight}${after}`
      host.fs.queuePick('Contract.txt', original)
      const bookId = (await host.api.import.fromFile()).bookId!
      expect(await host.api.txt.open(bookId)).toMatchObject({ ok: true, revision: 0 })
      const text = `${original}\nA line added on the phone.`
      const result = await host.api.txt.commit({
        bookId,
        baseRevision: 0,
        text,
        upserts: [
          {
            id: 'contract-txt',
            bookId,
            locatorRef: JSON.stringify(save.locator),
            styleKind: save.styleKind,
            colorHex: save.colorHex,
            selectionTextRef: JSON.stringify(save.selectionText),
            txtAnnotationRef: packTxtAnnotationRef(save.txtAnnotation),
          } as never,
        ],
        deletedIds: [],
      })
      expect(result).toEqual({ ok: true, revision: 1 })

      const note = host.sql.db.prepare('SELECT note_json FROM notes WHERE id = ?').get('contract-txt') as { note_json: string }
      const stored = JSON.parse(note.note_json) as Record<string, unknown>
      for (const key of ['created', 'modified']) {
        expect(stored[key]).toMatch(/^\d{4}-\d{2}-\d{2}T/)
        stored[key] = '<timestamp>'
      }
      expect(firstDifference(stored, wanted.noteJson) ?? '').toBe('')

      const book = (await host.ctx.library.findById(bookId))!
      const row = host.sql.db.prepare('SELECT revision, content_sha256, char_count, source_sha256 FROM txt_documents WHERE book_id = ?').get(bookId)
      const { createHash } = await import('node:crypto')
      expect({ ...row }).toEqual({
        revision: 1,
        content_sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
        char_count: text.length,
        source_sha256: book.sha256,
      })
    } finally {
      host.sql.db.close()
    }
  })
})
