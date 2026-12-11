/**
 * Mobile-only rules of the stores and the migration runner (spec 008, T042, T044, T045): what the shared contract
 * does not cover because Desktop has no such rule.
 */
import { Book, DocumentFormat, defaultTypewriterStyle, emptyTypewriterDoc } from '@core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MOBILE_MIGRATIONS, migrate, splitSqlStatements } from '../db/migrate'
import { MOBILE_MIGRATIONS_WITHOUT_FTS, migrateWithoutFts } from './migrate-without-fts'
import { MobileBookRuleError, MobileLibraryStore, bookCoverPath, bookFilePath } from '../stores/library-store'
import { MobileOverlayStore, OverlayValidationError } from '../stores/overlay-store'
import { createNodeSqliteDriver, type NodeSqliteDriver } from './node-sqlite-driver'

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const SHA = 'a'.repeat(64)
const book = (over: Partial<ConstructorParameters<typeof Book>[0]> = {}) =>
  new Book({ id: ID, title: 'T', filePath: bookFilePath(ID), format: DocumentFormat.Epub, sha256: SHA, addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over })

let driver: NodeSqliteDriver
beforeEach(async () => {
  driver = createNodeSqliteDriver()
  await migrateWithoutFts(driver)
})
afterEach(() => driver.close())

describe('splitSqlStatements', () => {
  it('splits on top-level semicolons only', () => {
    const sql = [
      "-- a comment; not a split",
      "CREATE TABLE a (x TEXT DEFAULT 'semi;colon', \"we;ird\" INTEGER);",
      '/* block; comment */ CREATE INDEX i ON a (x);',
      "CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE a SET x = 'y;z'; DELETE FROM a WHERE 0; END;",
      "INSERT INTO a (x) VALUES ('it''s; fine')",
    ].join('\n')
    const parts = splitSqlStatements(sql)
    expect(parts).toHaveLength(4)
    expect(parts[0]).toMatch(/^CREATE TABLE a/)
    expect(parts[2]).toMatch(/BEGIN UPDATE a SET x = 'y;z'; DELETE FROM a WHERE 0; END$/)
    expect(parts[3]).toBe("INSERT INTO a (x) VALUES ('it''s; fine')")
  })

  it('splits the baseline into its statements', () => {
    expect(splitSqlStatements(MOBILE_MIGRATIONS[0]!.sql)).toHaveLength(6 + 11)
  })
})

describe('migrate', () => {
  it('is idempotent and records each migration once', async () => {
    const again = await migrateWithoutFts(driver)
    const all = ['001_baseline.sql', '002_book_index.sql', '003_txt_documents.sql', '004_book_audio_chapters.sql']
    expect(again).toEqual({ applied: [], alreadyApplied: all })
    expect(await driver.query('SELECT name FROM schema_migrations')).toEqual(all.map((name) => ({ name })))
  })

  it('leaves nothing behind when a migration fails, so it is retried', async () => {
    const fresh = createNodeSqliteDriver()
    const bad = [...MOBILE_MIGRATIONS_WITHOUT_FTS, { name: '999_bad.sql', sql: 'CREATE TABLE ok_part (x TEXT); CREATE TABLE books (dup TEXT);' }]
    await expect(migrate(fresh, bad)).rejects.toThrow()
    expect(await fresh.query("SELECT name FROM sqlite_master WHERE name = 'ok_part'")).toEqual([])
    expect((await fresh.query<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name)).toEqual([
      '001_baseline.sql',
      '002_book_index.sql',
      '003_txt_documents.sql',
      '004_book_audio_chapters.sql',
    ])
    fresh.close()
  })

  it('003 (spec 020-9) adds an empty txt_documents to a populated 002 database and keeps its rows', async () => {
    const old = createNodeSqliteDriver()
    await migrateWithoutFts(old, MOBILE_MIGRATIONS_WITHOUT_FTS.slice(0, 2))
    await new MobileLibraryStore(old).save(book({ format: DocumentFormat.Txt }))
    await old.run(
      "INSERT INTO book_index_state (book_id, rule_version, status, updated_at) VALUES (?, 1, 'ready', '2026-01-01T00:00:00.000Z')",
      [ID],
    )
    expect(await migrateWithoutFts(old)).toEqual({ applied: ['003_txt_documents.sql', '004_book_audio_chapters.sql'], alreadyApplied: ['001_baseline.sql', '002_book_index.sql'] })
    expect(await old.query('SELECT id FROM books')).toEqual([{ id: ID }])
    expect(await old.query('SELECT book_id FROM book_index_state')).toEqual([{ book_id: ID }])
    expect(await old.query('SELECT * FROM txt_documents')).toEqual([])
    const columns = (await old.query<{ name: string }>('PRAGMA table_info(txt_documents)')).map((c) => c.name)
    expect(columns).toEqual(['book_id', 'revision', 'content_sha256', 'char_count', 'source_sha256', 'updated_at'])
    // The computer's checks: revision ≥ 1, char_count ≥ 0.
    await expect(
      old.run("INSERT INTO txt_documents VALUES (?, 0, 'h', 0, NULL, 'x')", [ID]),
    ).rejects.toThrow()
    await expect(
      old.run("INSERT INTO txt_documents VALUES (?, 1, 'h', -1, NULL, 'x')", [ID]),
    ).rejects.toThrow()
    old.close()
  })

  it('refuses a database written by a newer app', async () => {
    await driver.run("INSERT INTO schema_migrations (name, applied_at) VALUES ('999_future.sql', 'x')")
    await expect(migrateWithoutFts(driver)).rejects.toThrow(/newer version/)
  })
})

describe('MobileLibraryStore rules', () => {
  const rule = async (b: Book) => {
    try {
      await new MobileLibraryStore(driver).save(b)
    } catch (error) {
      return error instanceof MobileBookRuleError ? error.rule : String(error)
    }
    return 'saved'
  }

  it('accepts a book that follows every rule', async () => {
    expect(await rule(book({ coverPath: bookCoverPath(ID) }))).toBe('saved')
  })
  it('refuses an id that is not a UUID', async () => {
    expect(await rule(book({ id: 'book-1', filePath: bookFilePath('book-1') }))).toBe('id')
  })
  it('refuses an absolute or foreign file path', async () => {
    expect(await rule(book({ filePath: '/data/user/0/app/files/books/x/file' }))).toBe('file_path')
    expect(await rule(book({ filePath: `books/${ID}/book.epub` }))).toBe('file_path')
  })
  it('refuses a cover outside covers/{id}.png', async () => {
    expect(await rule(book({ coverPath: 'covers/other.png' }))).toBe('cover_path')
  })
  it('refuses formats the phone does not store (audiobooks are stored since spec 022)', async () => {
    expect(await rule(book({ format: 'docx' as DocumentFormat }))).toBe('file_format')
    expect(await rule(book({ format: 'aiff' as DocumentFormat }))).toBe('file_format')
    expect(await rule(book({ format: DocumentFormat.Mp3 }))).toBe('saved')
  })
  it('refuses a sha256 that is not lowercase hex SHA-256', async () => {
    expect(await rule(book({ sha256: 'ABC' }))).toBe('sha256')
  })
  it('refuses a signature status (Mobile never checks one)', async () => {
    expect(await rule(book({ signature: { status: 'unsigned' } as never }))).toBe('signatureStatus')
  })
  it('removes notes, collection links and author links with the book, even with foreign keys off', async () => {
    const store = new MobileLibraryStore(driver)
    await store.save(book())
    await driver.run("INSERT INTO authors (id, name, created_at) VALUES ('a1', 'A', 't')")
    await store.linkAuthors(ID, [{ bookId: ID, authorId: 'a1', sortOrder: 0 } as never])
    await driver.run("INSERT INTO collections (id, name, created_at, updated_at) VALUES ('c1', 'C', 't', 't')")
    await driver.run("INSERT INTO collection_books (collection_id, book_id, added_at) VALUES ('c1', ?, 't')", [ID])
    await new MobileOverlayStore(driver).saveBookmark({ bookId: ID, locator: { kind: 'cfi', cfi: 'epubcfi(/6/2!/4/2/1:0)', chapterIndex: 0 } })
    driver.raw.exec('PRAGMA foreign_keys = OFF')
    await store.deleteCascade(ID)
    for (const table of ['books', 'notes', 'collection_books', 'book_authors']) {
      expect((await driver.query<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0]!.n, table).toBe(0)
    }
  })
})

describe('MobileLibraryStore.restartBook ("Read again", spec 013)', () => {
  const stateOf = async () =>
    (await driver.query<{ reading_status: string; reading_state_json: string }>(
      'SELECT reading_status, reading_state_json FROM books WHERE id = ?',
      [ID],
    ))[0]!

  it('sets status reading, the Started label and 0 %, keeping every other reading-state key and the notes', async () => {
    const store = new MobileLibraryStore(driver)
    await store.save(book())
    const location = JSON.stringify({ kind: 'cfi', cfi: 'epubcfi(/6/8!/4/2/1:0)', chapterIndex: 3 })
    await driver.run("UPDATE books SET reading_status = 'completed', reading_state_json = ? WHERE id = ?", [
      JSON.stringify({ lastReadLocation: location, percent: 100, fontSize: 18, translationSourceLang: 'fr', updatedAt: '2026-01-02T00:00:00.000Z' }),
      ID,
    ])
    await new MobileOverlayStore(driver).saveBookmark({ bookId: ID, locator: { kind: 'cfi', cfi: 'epubcfi(/6/2!/4/2/1:0)', chapterIndex: 0 } })

    await store.restartBook(ID, '2026-11-12T10:00:00.000Z')

    const row = await stateOf()
    expect(row.reading_status).toBe('reading')
    expect(JSON.parse(row.reading_state_json)).toEqual({
      lastReadLocation: 'Started',
      percent: 0,
      fontSize: 18,
      translationSourceLang: 'fr',
      updatedAt: '2026-11-12T10:00:00.000Z',
    })
    expect((await driver.query<{ n: number }>('SELECT count(*) AS n FROM notes WHERE book_id = ?', [ID]))[0]!.n).toBe(1)
  })
})

describe('audiobooks in the phone library (spec 022 T034 / T035)', () => {
  const progress = { positionSeconds: 3723, durationSeconds: 7446, playbackRate: 1.5, scope: 'chapter', chapterId: 'c3', updatedAt: '2026-12-04T08:00:00.000Z' }
  const seed = async (state: Record<string, unknown>) => {
    const store = new MobileLibraryStore(driver)
    await store.save(book({ format: DocumentFormat.M4b, durationSeconds: 7446 }))
    await driver.run("UPDATE books SET reading_status = 'reading', reading_state_json = ? WHERE id = ?", [JSON.stringify(state), ID])
    return store
  }

  it('an audio row is stored with its duration and listed with its listening summary (recent / Continue Reading)', async () => {
    const store = await seed({ audioProgress: progress, percent: 50 })
    const [item] = await store.listItems()
    expect(item?.book.format).toBe('m4b')
    expect(item?.book.durationSeconds).toBe(7446)
    expect(item?.session).toEqual({ lastReadLocation: '1:02:03', lastReadAt: '2026-12-04T08:00:00.000Z', progressPercent: 50 })
    expect((await store.getItem(ID))?.session?.lastReadAt).toBe('2026-12-04T08:00:00.000Z')
  })

  it('an audiobook never listened to has no summary', async () => {
    const store = await seed({})
    expect((await store.getItem(ID))?.session).toBeUndefined()
  })

  it('"Read again" of an audiobook: position 0 s, speed kept, chapter cleared, status reading — one transaction', async () => {
    const store = await seed({ audioProgress: progress, percent: 50, translationSourceLang: 'fr' })
    await driver.run("UPDATE books SET reading_status = 'completed' WHERE id = ?", [ID])
    await store.restartBook(ID, '2026-12-04T09:00:00.000Z')
    const row = (await driver.query<{ reading_status: string; reading_state_json: string }>('SELECT reading_status, reading_state_json FROM books WHERE id = ?', [ID]))[0]!
    expect(row.reading_status).toBe('reading')
    const state = JSON.parse(row.reading_state_json)
    expect(state.audioProgress).toEqual({ positionSeconds: 0, durationSeconds: 7446, playbackRate: 1.5, scope: 'chapter', updatedAt: '2026-12-04T09:00:00.000Z' })
    expect(state.percent).toBe(0)
    expect(state.translationSourceLang).toBe('fr')
    expect((await store.getItem(ID))?.session).toMatchObject({ lastReadLocation: '0:00', progressPercent: 0 })
  })

  it('"Read again" of a text book does not write audio progress', async () => {
    const store = new MobileLibraryStore(driver)
    await store.save(book())
    await store.restartBook(ID, '2026-12-04T09:00:00.000Z')
    const state = JSON.parse((await driver.query<{ j: string }>('SELECT reading_state_json AS j FROM books WHERE id = ?', [ID]))[0]!.j)
    expect(state.audioProgress).toBeUndefined()
  })
})

describe('MobileOverlayStore validation (Main re-validation, SDK functions)', () => {
  const overlay = () => new MobileOverlayStore(driver)
  const save = async (over: Record<string, unknown>) => {
    const library = new MobileLibraryStore(driver)
    if (!(await library.findById(ID))) await library.save(book({ format: DocumentFormat.Pdf }))
    return overlay().saveHighlight({ bookId: ID, locator: { kind: 'page-rect', page: 1, chapterIndex: 0 }, styleKind: 'highlight', colorHex: '#FFEB3B', ...over } as never)
  }

  it('refuses a locator that is not a Location', async () => {
    await expect(save({ locator: { kind: 'nonsense' } })).rejects.toBeInstanceOf(OverlayValidationError)
  })
  it('refuses kinds Mobile does not create (attachments, text-box notes)', async () => {
    for (const styleKind of ['attachment', 'textbox']) await expect(save({ styleKind })).rejects.toThrow(/does not create/)
  })
  it('refuses PDF markup whose page does not match the locator', async () => {
    await expect(save({ pdfAnnotation: { pageIndex: 3, rects: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.02, pageIndex: 3 }] } })).rejects.toThrow(/PDF markup/)
  })
  it('refuses an invalid TXT range', async () => {
    await expect(save({ locator: { kind: 'text-offset', offset: 0, blockId: 'txt', chapterIndex: 0 }, txtAnnotation: { startOffset: 5, endOffset: 2 } })).rejects.toThrow(/TXT range/)
  })
  it('accepts underline, strikethrough and squiggly', async () => {
    for (const styleKind of ['underline', 'strikethrough', 'squiggly']) await expect(save({ styleKind })).resolves.toMatchObject({ styleKind })
  })
  it('accepts Replace and Insert with their text (spec 020-2), and a PDF Insert caret', async () => {
    await expect(save({ styleKind: 'replace', note: 'new words' })).resolves.toMatchObject({ styleKind: 'replace', note: 'new words' })
    await expect(save({ styleKind: 'insert', note: 'added' })).resolves.toMatchObject({ styleKind: 'insert' })
    const caret = { pageIndex: 0, rects: [{ x: 0.4, y: 0.2, width: 0.01, height: 0.02, pageIndex: 0 }], caret: true }
    await expect(save({ styleKind: 'insert', colorHex: '#ec407a', note: 'added', pdfAnnotation: caret })).resolves.toMatchObject({ styleKind: 'insert' })
  })

  // Spec 020-3: shapes are created on Mobile with Main's rule (a shape kind carries its geometry; nothing else may).
  const box = { pageIndex: 0, rects: [{ x: 0.1, y: 0.1, width: 0.3, height: 0.2, pageIndex: 0 }] }
  const lineShape = { strokeWidth: 0.003, line: [0.1, 0.1, 0.4, 0.3] }
  it('accepts rectangle / ellipse with a shape, line / arrow only with endpoints (spec 020-3)', async () => {
    for (const styleKind of ['rectangle', 'ellipse']) {
      await expect(save({ styleKind, colorHex: '#E53935FF', pdfAnnotation: { ...box, shape: { strokeWidth: 0.003 } } })).resolves.toMatchObject({ styleKind })
    }
    for (const styleKind of ['line', 'arrow']) {
      await expect(save({ styleKind, colorHex: '#E53935FF', pdfAnnotation: { ...box, shape: lineShape } })).resolves.toMatchObject({ styleKind })
      await expect(save({ styleKind, colorHex: '#E53935FF', pdfAnnotation: { ...box, shape: { strokeWidth: 0.003 } } })).rejects.toBeInstanceOf(OverlayValidationError)
    }
    await expect(save({ styleKind: 'rectangle', colorHex: '#E53935FF', pdfAnnotation: { ...box, shape: lineShape } })).rejects.toBeInstanceOf(OverlayValidationError)
  })
  it('refuses a shape kind without its geometry, and a shape on any other kind', async () => {
    await expect(save({ styleKind: 'rectangle', colorHex: '#E53935FF', pdfAnnotation: box })).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save({ styleKind: 'rectangle', colorHex: '#E53935FF' })).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save({ styleKind: 'highlight', pdfAnnotation: { ...box, shape: { strokeWidth: 0.003 } } })).rejects.toBeInstanceOf(OverlayValidationError)
  })
})

describe('MobileOverlayStore.commitTxtRevision (spec 020-9 FR-021a)', () => {
  const HASH = 'b'.repeat(64)
  const SOURCE = 'c'.repeat(64)
  const mark = (id: string, startOffset = 0, endOffset = 5) =>
    ({
      id,
      bookId: ID,
      locator: { kind: 'text-offset', offset: startOffset, blockId: 'txt', chapterIndex: 0 },
      styleKind: 'highlight',
      colorHex: '#FFEB3B',
      txtAnnotation: { startOffset, endOffset },
    }) as never
  const saveTxtBook = () => new MobileLibraryStore(driver).save(book({ format: DocumentFormat.Txt }))
  const revisionRow = () => driver.query('SELECT revision, content_sha256, char_count, source_sha256 FROM txt_documents WHERE book_id = ?', [ID])
  const markIds = async () => (await driver.query<{ id: string }>('SELECT id FROM notes WHERE book_id = ? ORDER BY id', [ID])).map((r) => r.id)

  it('writes the revision row and the marks together; the source hash is written once', async () => {
    await saveTxtBook()
    const store = new MobileOverlayStore(driver)
    await store.commitTxtRevision({ bookId: ID, document: { revision: 1, contentSha256: HASH, charCount: 12, sourceSha256: SOURCE }, upserts: [mark('m1')], deletedIds: [] })
    expect(await revisionRow()).toEqual([{ revision: 1, content_sha256: HASH, char_count: 12, source_sha256: SOURCE }])
    expect(await markIds()).toEqual(['m1'])
    await store.commitTxtRevision({
      bookId: ID,
      document: { revision: 2, contentSha256: 'd'.repeat(64), charCount: 13, sourceSha256: 'e'.repeat(64) },
      upserts: [mark('m2', 1, 4)],
      deletedIds: ['m1'],
    })
    expect(await revisionRow()).toEqual([{ revision: 2, content_sha256: 'd'.repeat(64), char_count: 13, source_sha256: SOURCE }])
    expect(await markIds()).toEqual(['m2'])
  })

  it('a marks-only commit leaves the revision row as it is', async () => {
    await saveTxtBook()
    const store = new MobileOverlayStore(driver)
    await store.commitTxtRevision({ bookId: ID, document: { revision: 3, contentSha256: HASH, charCount: 5 }, upserts: [], deletedIds: [] })
    await store.commitTxtRevision({ bookId: ID, upserts: [mark('m1')], deletedIds: [] })
    expect(await revisionRow()).toEqual([{ revision: 3, content_sha256: HASH, char_count: 5, source_sha256: null }])
    expect(await markIds()).toEqual(['m1'])
  })

  it('is one transaction: when it fails, neither the revision nor the marks are written', async () => {
    await saveTxtBook()
    const failing = {
      ...driver,
      query: driver.query.bind(driver),
      run: driver.run.bind(driver),
      transaction: (statements: readonly { sql: string; params?: readonly unknown[] }[]) =>
        driver.transaction([...statements, { sql: 'INSERT INTO no_such_table (x) VALUES (1)' }] as never),
    }
    const store = new MobileOverlayStore(failing as never)
    await expect(
      store.commitTxtRevision({ bookId: ID, document: { revision: 1, contentSha256: HASH, charCount: 5 }, upserts: [mark('m1')], deletedIds: [] }),
    ).rejects.toThrow()
    expect(await revisionRow()).toEqual([])
    expect(await markIds()).toEqual([])
  })

  it('refuses a revision row that breaks the table’s rules, writing nothing', async () => {
    await saveTxtBook()
    const store = new MobileOverlayStore(driver)
    for (const document of [
      { revision: 0, contentSha256: HASH, charCount: 1 },
      { revision: 1.5, contentSha256: HASH, charCount: 1 },
      { revision: 1, contentSha256: HASH, charCount: -1 },
      { revision: 1, contentSha256: 'not-a-hash', charCount: 1 },
      { revision: 1, contentSha256: HASH, charCount: 1, sourceSha256: 'x' },
    ]) {
      await expect(store.commitTxtRevision({ bookId: ID, document, upserts: [mark('m1')], deletedIds: [] }), JSON.stringify(document)).rejects.toBeInstanceOf(
        OverlayValidationError,
      )
    }
    expect(await revisionRow()).toEqual([])
    expect(await markIds()).toEqual([])
  })
})

describe('MobileOverlayStore typewriter notes (spec 020-4, Main rule)', () => {
  const save = async (over: Record<string, unknown>) => {
    const library = new MobileLibraryStore(driver)
    if (!(await library.findById(ID))) await library.save(book({ format: DocumentFormat.Pdf }))
    return new MobileOverlayStore(driver).saveHighlight({ bookId: ID, locator: { kind: 'page-rect', page: 1, chapterIndex: 0 }, ...over } as never)
  }
  const doc = emptyTypewriterDoc(defaultTypewriterStyle())
  const rect = { x: 0.1, y: 0.1, width: 0.3, height: 0.05, pageIndex: 0 }
  const note = (over: Record<string, unknown> = {}) => ({
    styleKind: 'typewriter',
    colorHex: '#1E88E5',
    note: 'Ghi chú',
    pdfAnnotation: { pageIndex: 0, rects: [rect], typewriter: doc },
    ...over,
  })

  it('saves a typewriter note, keeps its text untrimmed and lists it with its document', async () => {
    const saved = await save(note({ note: ' Ghi chú ' }))
    expect(saved).toMatchObject({ styleKind: 'typewriter', note: ' Ghi chú ' })
    const listed = await new MobileOverlayStore(driver).listHighlights(ID)
    expect(listed).toHaveLength(1)
    expect(listed[0]!.pdfAnnotation?.typewriter).toEqual(doc)
    expect(listed[0]!.note).toBe(' Ghi chú ')
  })
  it('refuses a typewriter note without its document, with a blank or too long text, or a too narrow box', async () => {
    await expect(save(note({ pdfAnnotation: { pageIndex: 0, rects: [rect] } }))).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save(note({ note: '   ' }))).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save(note({ note: 'a'.repeat(10_001) }))).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save(note({ pdfAnnotation: { pageIndex: 0, rects: [{ ...rect, width: 0.02 }], typewriter: doc } }))).rejects.toBeInstanceOf(OverlayValidationError)
    await expect(save(note({ colorHex: '#1E88E5FF' }))).rejects.toBeInstanceOf(OverlayValidationError)
  })
  it('refuses a typewriter document on any other kind', async () => {
    await expect(save(note({ styleKind: 'highlight', colorHex: '#FFEB3B' }))).rejects.toBeInstanceOf(OverlayValidationError)
  })
})

describe('MobileOverlayStore ink (spec 020-3)', () => {
  const overlay = () => new MobileOverlayStore(driver)
  const OTHER = '9b2d6a41-0c3e-4f5a-8b7c-1d2e3f4a5b6c'
  const locator = { kind: 'page-rect' as const, page: 1, chapterIndex: 0 }
  const ink = { pageIndex: 0, penStyle: 'pen' as const, width: 0.003, paths: [[[0.1, 0.1], [0.2, 0.25], [0.3, 0.2]]] as [number, number][][] }
  beforeEach(async () => {
    const library = new MobileLibraryStore(driver)
    await library.save(book({ format: DocumentFormat.Pdf }))
    await library.save(book({ id: OTHER, filePath: bookFilePath(OTHER), sha256: 'b'.repeat(64), format: DocumentFormat.Pdf }))
  })

  it('saves a stroke, lists it, updates it in place and keeps createdAt', async () => {
    const saved = await overlay().saveInk({ bookId: ID, locator, colorHex: '#1E88E5', opacity: 1, ink })
    expect(saved).toMatchObject({ bookId: ID, colorHex: '#1E88E5', opacity: 1, ink })
    const listed = await overlay().listInk(ID)
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ id: saved!.id, colorHex: '#1E88E5', opacity: 1, ink })
    const updated = await overlay().saveInk({ id: saved!.id, bookId: ID, locator, colorHex: '#000000', opacity: 0.5, ink: { ...ink, penStyle: 'marker' } })
    expect(updated).toMatchObject({ id: saved!.id, colorHex: '#000000', opacity: 0.5, createdAt: saved!.createdAt })
    const again = await overlay().listInk(ID)
    expect(again).toHaveLength(1)
    expect(again[0]!.ink.penStyle).toBe('marker')
  })

  it('never converts another kind of row into a stroke, and keeps strokes out of the highlights', async () => {
    const highlight = await overlay().saveHighlight({ bookId: ID, locator, styleKind: 'highlight', colorHex: '#FFEB3B' } as never)
    expect(await overlay().saveInk({ id: highlight.id, bookId: ID, locator, colorHex: '#1E88E5', opacity: 1, ink })).toBeNull()
    expect(await overlay().listHighlights(ID)).toHaveLength(1)
    await overlay().saveInk({ bookId: ID, locator, colorHex: '#1E88E5', opacity: 1, ink })
    expect(await overlay().listHighlights(ID)).toHaveLength(1)
    expect(await overlay().listInk(ID)).toHaveLength(1)
  })

  it('deletes a stroke of its own book only', async () => {
    const saved = await overlay().saveInk({ bookId: ID, locator, colorHex: '#1E88E5', opacity: 1, ink })
    expect(await overlay().listInk(OTHER)).toEqual([])
    expect(await overlay().deleteInk(OTHER, saved!.id)).toBe(false)
    expect(await overlay().deleteInk(ID, saved!.id)).toBe(true)
    expect(await overlay().listInk(ID)).toEqual([])
  })
})
