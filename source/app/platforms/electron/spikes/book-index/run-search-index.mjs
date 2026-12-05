/**
 * spec 020-5 (T020) — the computer's book text index on the REAL better-sqlite3 / SQLite (FTS5 trigram) that ship with
 * the app, through the REAL chunk worker. Relaunches itself in the app's Electron binary as Node (no window).
 *
 *   1. Migration 031 on a populated 030 database: old chunks and their FTS rows are gone, the 021 triggers are
 *      dropped, the trigram table, `book_index_state` and the `app_meta` flag exist, books are untouched.
 *   2. An EPUB (vi + zh, nav document and a linear="no" item in the spine), a PDF (/Lang en), a TXT (fullwidth ＡＢＣ)
 *      and a Markdown book are indexed: state `ready`, one progress message per part, words per language add up,
 *      nav / non-linear / Markdown markup never indexed, one FTS row per chunk.
 *   3. Trigram candidates + the exact matcher find `hoc sinh`, `们在学`, `abc`; the 2-character `学生` has no trigram
 *      expression and is answered by the ordered scan.
 *   4. Deleting a book leaves no chunk, FTS or state row.
 *
 * The worker is the built one: the npm script runs `npm run build` first.
 *
 * Run: npm run spike:search:index
 */
import { ensureElectron } from './relaunch.mjs'

ensureElectron(import.meta.url)

const assert = (await import('node:assert/strict')).default
const fx = await import('./book-index-fixtures.mjs')
const core = await import('@core')
const q = core.bookIndexStatements

const results = []
const check = (name, fn) => {
  try {
    fn()
    results.push(['PASS', name])
  } catch (err) {
    results.push(['FAIL', name, err.message])
  }
}
const one = (db, st) => db.prepare(st.sql).get(...st.params)
const all = (db, st) => db.prepare(st.sql).all(...st.params)
const count = (db, sql, ...params) => db.prepare(sql).get(...params).n

try {
  // ---- 1. migration 031 on a populated 030 database ----------------------------------------------------------------
  {
    const last030 = fx.migrationFiles.find((f) => f.startsWith('030_'))
    const { db } = fx.migratedDatabase(last030)
    fx.insertBook(db, 'old-book', 'txt', 'C:/books/old.txt')
    const insert = db.prepare(
      `INSERT INTO book_chunks (id, book_id, chunk_index, content, location_start, location_end, word_start, word_count, embedding, created_at)
       VALUES (?, 'old-book', ?, ?, '{}', '{}', ?, 3, NULL, '2026-01-01')`,
    )
    for (let i = 0; i < 3; i++) insert.run(`old-${i}`, i, `old chunk number ${i}`, i * 3)
    check('030: old chunks are in the 021 FTS table', () => assert.equal(count(db, "SELECT COUNT(*) AS n FROM book_chunks_fts WHERE book_chunks_fts MATCH 'chunk'"), 3))
    fx.applyMigration(db, fx.migrationFiles.find((f) => f.startsWith('031_')))
    check('031: every old chunk is deleted', () => assert.equal(count(db, 'SELECT COUNT(*) AS n FROM book_chunks'), 0))
    check('031: the FTS table is the trigram one and empty', () => {
      const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'book_chunks_fts'").get().sql
      assert.match(sql, /trigram/)
      assert.equal(count(db, 'SELECT COUNT(*) AS n FROM book_chunks_fts'), 0)
    })
    check('031: only the delete trigger is left', () =>
      assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'book_chunks'").all().map((r) => r.name), ['book_chunks_fts_after_delete']))
    check('031: app_meta flag and book_index_state exist', () => {
      assert.equal(one(db, q.selectAppMeta(q.BOOK_INDEX_FTS_META_KEY))?.value, 'trigram')
      assert.equal(count(db, 'SELECT COUNT(*) AS n FROM book_index_state'), 0)
    })
    check('031: books untouched, integrity clean', () => {
      assert.equal(count(db, "SELECT COUNT(*) AS n FROM books WHERE id = 'old-book'"), 1)
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
      assert.deepEqual(db.pragma('foreign_key_check'), [])
    })
    db.close()
  }

  // ---- 2. four formats through the real worker -----------------------------------------------------------------------
  const { db, dbPath } = fx.migratedDatabase()
  const books = {
    epub: await fx.writeEpub('mixed', [
      '<h1>Chương một</h1><p>Các học sinh đang học bài ở trường.</p><p lang="zh">我们在学校学习中文。学生很多。</p>',
      '<p lang="en">The students read every page of the book.</p>',
    ]),
    pdf: fx.writePdf('paper', ['Readers search the first page.', 'The second page has more words.']),
    txt: fx.writeText('plain', 'txt', 'Một đoạn văn bản thường.\n\nFullwidth letters ＡＢＣ stay searchable.\n'),
    md: fx.writeText('notes', 'md', 'Intro text before headings.\n\n# Heading one\n\nA paragraph with a [link](https://example.com/hidden-url) and *emphasis*.\n\n![alt words](img.png)\n'),
  }
  for (const [format, file] of Object.entries(books)) {
    fx.insertBook(db, `book-${format}`, format, file)
    const { chunkCount, progress } = await fx.indexBook({ bookId: `book-${format}`, filePath: file, format, dbPath })
    const state = core.bookIndexCodec.decodeBookIndexState(one(db, q.selectBookIndexState(`book-${format}`)))
    check(`${format}: state ready under rule ${core.WORD_RULE_VERSION}, every part done`, () => {
      assert.equal(state.status, 'ready')
      assert.equal(state.ruleVersion, core.WORD_RULE_VERSION)
      assert.ok(state.partsTotal >= 1)
      assert.equal(state.nextPart, state.partsTotal)
      assert.equal(progress.length, state.partsTotal)
      assert.deepEqual(state.skipped, [])
    })
    const rows = all(db, q.selectBookChunkPage(`book-${format}`, 0, 1000))
    check(`${format}: ${chunkCount} chunk(s), words per language add up, word_start continuous`, () => {
      assert.ok(chunkCount > 0)
      assert.equal(rows.length, chunkCount)
      let start = 0
      for (const row of rows) {
        const langs = JSON.parse(row.word_langs)
        assert.equal(Object.values(langs).reduce((a, b) => a + b, 0), row.word_count)
        assert.equal(row.word_start, start)
        start += row.word_count
      }
    })
    check(`${format}: one FTS row per chunk`, () => {
      const n = count(db, 'SELECT COUNT(*) AS n FROM book_chunks_fts f JOIN book_chunks c ON c.seq = f.rowid WHERE c.book_id = ?', `book-${format}`)
      assert.equal(n, chunkCount)
    })
    const text = rows.map((r) => r.content).join('\n')
    if (format === 'epub') {
      check('epub: the nav document and the linear="no" item are not indexed', () => {
        assert.ok(!text.includes('NAVWORD') && !text.includes('NONLINEARWORD'))
      })
      check('epub: words counted as vi, zh and en', () => {
        const langs = Object.fromEntries(all(db, q.selectWordTotalsByLang('book-epub')).map((r) => [r.lang, r.words]))
        assert.deepEqual(Object.keys(langs).sort(), ['en', 'vi', 'zh'])
      })
    }
    if (format === 'pdf') check('pdf: catalog /Lang makes the words en', () => assert.deepEqual(Object.keys(JSON.parse(rows[0].word_langs)), ['en']))
    if (format === 'md') {
      check('md: no markup, link URL or image alt text indexed', () => {
        assert.ok(!/[#*\[\]]/.test(text), text)
        assert.ok(!text.includes('hidden-url') && !text.includes('alt words'), text)
      })
    }
  }

  // ---- 3. trigram + exact matcher, and the ordered scan ----------------------------------------------------------------
  const search = (bookId, raw) => {
    const query = core.parseTextSearchQuery(raw)
    const matcher = core.createTextMatcher(query)
    const expr = core.toTrigramMatchExpression(query)
    if (expr !== null) {
      const rows = all(db, q.selectFtsCandidates(bookId, expr, 50))
      return { path: 'trigram', candidates: rows.length, hits: rows.flatMap((r) => matcher.find(r.content).map((m) => r.content.slice(m.start, m.end))) }
    }
    const hits = []
    for (let from = 0; ; ) {
      const page = all(db, q.selectBookChunkPage(bookId, from, 20))
      if (page.length === 0) break
      for (const r of page) hits.push(...matcher.find(r.content).map((m) => r.content.slice(m.start, m.end)))
      from = page[page.length - 1].chunk_index + 1
    }
    return { path: 'scan', candidates: 0, hits }
  }
  for (const [bookId, raw, expected] of [
    ['book-epub', 'hoc sinh', 'học sinh'],
    ['book-epub', '们在学', '们在学'],
    ['book-txt', 'abc', 'ＡＢＣ'],
  ]) {
    check(`trigram finds "${raw}" → "${expected}"`, () => {
      const r = search(bookId, raw)
      assert.equal(r.path, 'trigram')
      assert.ok(r.candidates >= 1, 'no FTS candidate')
      assert.ok(r.hits.includes(expected), `hits: ${JSON.stringify(r.hits)}`)
    })
  }
  check('"学生" (2 characters) has no trigram expression; the ordered scan finds it', () => {
    const r = search('book-epub', '学生')
    assert.equal(r.path, 'scan')
    assert.deepEqual(r.hits, ['学生'])
  })
  check('a word in another book is not a candidate', () => assert.equal(search('book-pdf', 'hoc sinh').candidates, 0))

  // ---- 4. deleting a book --------------------------------------------------------------------------------------------
  const ftsBefore = count(db, 'SELECT COUNT(*) AS n FROM book_chunks_fts')
  const epubChunks = count(db, "SELECT COUNT(*) AS n FROM book_chunks WHERE book_id = 'book-epub'")
  db.prepare("DELETE FROM books WHERE id = 'book-epub'").run()
  check('deleting a book removes its chunks, FTS rows and state', () => {
    assert.equal(count(db, "SELECT COUNT(*) AS n FROM book_chunks WHERE book_id = 'book-epub'"), 0)
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM book_chunks_fts'), ftsBefore - epubChunks)
    assert.equal(count(db, "SELECT COUNT(*) AS n FROM book_index_state WHERE book_id = 'book-epub'"), 0)
    assert.equal(search('book-epub', '们在学').candidates, 0)
  })
  db.close()
} catch (err) {
  results.push(['FAIL', 'unexpected error', err.stack ?? String(err)])
} finally {
  fx.cleanup()
}

for (const [status, name, detail] of results) console.log(`${status}  ${name}${detail ? `\n      ${detail}` : ''}`)
const failed = results.filter((r) => r[0] === 'FAIL').length
console.log(`\nspike:search:index — ${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
