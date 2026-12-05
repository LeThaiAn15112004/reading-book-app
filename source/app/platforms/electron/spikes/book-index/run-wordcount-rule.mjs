/**
 * spec 020-5 (T020) — Word count by THE word rule on the computer: totals by language and by chapter range, read from
 * the index the REAL chunk worker wrote with the REAL better-sqlite3 (`json_each` over `word_langs`). Relaunches
 * itself in the app's Electron binary as Node (no window).
 *
 *   1. A mixed EPUB (vi book; a zh and an en chapter by `lang`): the stored totals per language equal the word rule
 *      run on the same paragraphs; a chapter range counts only its chapters; the ranges add up to the book.
 *   2. A Markdown book: sections start at each heading (`chapterIndex` = headings before), so each section's total is
 *      the word rule on that section's visible text, and the text before the first heading is section 0.
 *
 * The worker is the built one: the npm script runs `npm run build` first.
 *
 * Run: npm run spike:wordcount:rule
 */
import { ensureElectron } from './relaunch.mjs'

ensureElectron(import.meta.url)

const assert = (await import('node:assert/strict')).default
const fx = await import('./book-index-fixtures.mjs')
const core = await import('@core')
const { mdVisibleParagraphs } = await import('../../../../components/reader/renderers/md/mdVisibleText.ts')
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
const all = (db, st) => db.prepare(st.sql).all(...st.params)
const totals = (db, bookId, range) => Object.fromEntries(all(db, q.selectWordTotalsByLang(bookId, range)).map((r) => [r.lang, r.words]))
const add = (into, byLang) => {
  for (const [lang, n] of Object.entries(byLang)) into[lang] = (into[lang] ?? 0) + n
  return into
}
const sorted = (o) => Object.fromEntries(Object.entries(o).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)))

try {
  const dicts = await core.loadWordDictionaries(['vi', 'th'])
  const { db, dbPath } = fx.migratedDatabase()

  // ---- 1. mixed EPUB -------------------------------------------------------------------------------------------------
  const chapters = [
    '<h1>Chương một</h1><p>Tôi là học sinh của trường này. Chúng tôi học tiếng Việt mỗi ngày.</p>',
    '<section lang="zh"><p>我们在学校学习中文。学生很多，老师也很好。</p></section>',
    '<p lang="en">The students read every page of the book, and they wrote three short notes.</p><p>Cuối cùng là một câu tiếng Việt.</p>',
  ]
  const epub = await fx.writeEpub('mixed-count', chapters)
  fx.insertBook(db, 'epub', 'epub', epub)
  await fx.indexBook({ bookId: 'epub', filePath: epub, format: 'epub', dbPath })
  // Expected: the word rule on the same paragraphs (spine: 0 = nav, chapters from 1).
  const expected = chapters.map((body) => {
    const html = `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`
    return core.htmlToLangParagraphs(html, 'vi').reduce(
      (acc, p) => add(acc, core.countWords(p.text, { declaredLangs: p.langs, bookLang: 'vi' }, dicts).byLang),
      {},
    )
  })
  const book = expected.reduce((acc, e) => add(acc, e), {})
  check('epub: book totals by language equal the word rule', () => assert.deepEqual(sorted(totals(db, 'epub')), sorted(book)))
  check('epub: languages are vi, zh, en', () => assert.deepEqual(Object.keys(sorted(book)), ['en', 'vi', 'zh']))
  chapters.forEach((_, i) => {
    check(`epub: chapter range ${i + 1}–${i + 1} counts only that chapter`, () =>
      assert.deepEqual(sorted(totals(db, 'epub', { from: i + 1, to: i + 1 })), sorted(expected[i])))
  })
  check('epub: ranges 1–2 + 3–3 add up to the book', () =>
    assert.deepEqual(sorted(add(add({}, totals(db, 'epub', { from: 1, to: 2 })), totals(db, 'epub', { from: 3, to: 3 }))), sorted(book)))
  check('epub: the stored total equals the sum of the languages', () => {
    const stats = db.prepare(q.selectBookChunkStats('epub').sql).get(...q.selectBookChunkStats('epub').params)
    assert.equal(stats.total_words, Object.values(book).reduce((a, b) => a + b, 0))
  })

  // ---- 2. Markdown sections ------------------------------------------------------------------------------------------
  const md = [
    'Lời mở đầu trước mọi tiêu đề.',
    '',
    '# Phần một',
    '',
    'Học sinh đọc sách **mỗi ngày**. See the [guide](https://example.com/guide).',
    '',
    '## Phần hai',
    '',
    '| Cột | Ghi chú |',
    '| --- | --- |',
    '| một | hai ba |',
    '',
    '```',
    'code words here',
    '```',
  ].join('\n')
  const mdFile = fx.writeText('sections', 'md', md)
  fx.insertBook(db, 'md', 'md', mdFile)
  await fx.indexBook({ bookId: 'md', filePath: mdFile, format: 'md', dbPath })
  const sections = new Map()
  for (const p of mdVisibleParagraphs(md)) sections.set(p.chapterIndex, add(sections.get(p.chapterIndex) ?? {}, core.countWords(p.text, {}, dicts).byLang))
  check('md: three sections (before the first heading, # Phần một, ## Phần hai)', () => assert.deepEqual([...sections.keys()], [0, 1, 2]))
  for (const [index, byLang] of sections) {
    check(`md: section ${index} total equals the word rule on its visible text`, () =>
      assert.deepEqual(sorted(totals(db, 'md', { from: index, to: index })), sorted(byLang)))
  }
  check('md: link URL and markup are not counted', () => {
    const text = all(db, q.selectBookChunkPage('md', 0, 100)).map((r) => r.content).join('\n')
    assert.ok(!text.includes('example.com') && !text.includes('**') && !text.includes('|'), text)
  })
  db.close()
} catch (err) {
  results.push(['FAIL', 'unexpected error', err.stack ?? String(err)])
} finally {
  fx.cleanup()
}

for (const [status, name, detail] of results) console.log(`${status}  ${name}${detail ? `\n      ${detail}` : ''}`)
const failed = results.filter((r) => r[0] === 'FAIL').length
console.log(`\nspike:wordcount:rule — ${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
