/**
 * Book index device trial (spec 020-5, T021, research R1 (1) – (2), parent FR-023) — development builds only
 * (`/spike/book-index`, registered in `App.tsx` behind `import.meta.env.DEV`). Not linked from the app.
 *
 * On the phone it runs, through the REAL Mobile SQL driver (the host's expo-sqlite, exposed in development builds as
 * `window.__readmateDevSql` by `platforms/native/bridge/index.ts`) and the WebView:
 *   1. `PRAGMA compile_options` lists `ENABLE_FTS5`, and the migration's contentless trigram table can be created,
 *      written, matched (`hoc sinh` → `học sinh`, `们在学`, `abc` → `ＡＢＣ`) and deleted from — on a temporary table
 *      that is dropped afterwards;
 *   2. `Intl.Segmenter` (word granularity) splits `zh` / `ja` / `th` / `lo` / `km` / `my` samples into word-like
 *      segments; `navigator.userAgent` gives the WebView version.
 * Each check shows ✓ / ✗; "Copy results" copies the report for `trial-results.md` (T022).
 *
 * Developer tooling: English only; its texts are data, not interface text (the trial is never shipped).
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { foldForSearch } from '@core'
import { copyTextToClipboard } from '../../../../utils/clipboard'

interface DevSqlDriver {
  query<Row = Record<string, unknown>>(sql: string, params?: readonly (string | number | null)[]): Promise<Row[]>
  run(sql: string, params?: readonly (string | number | null)[]): Promise<unknown>
}

interface CheckResult {
  name: string
  ok: boolean
  detail: string
}

const TABLE = 'readmate_trial_trigram_fts'

/** Research R1 (2): one sample per language that needs a segmenter. */
const SEGMENTER_SAMPLES: readonly { lang: string; text: string }[] = [
  { lang: 'zh', text: '学生们在学习中文。' },
  { lang: 'ja', text: '私は毎日本を読みます。' },
  { lang: 'th', text: 'ฉันชอบอ่านหนังสือทุกวัน' },
  { lang: 'lo', text: 'ຂ້ອຍມັກອ່ານປຶ້ມທຸກມື້' },
  { lang: 'km', text: 'ខ្ញុំចូលចិត្តអានសៀវភៅរៀងរាល់ថ្ងៃ' },
  { lang: 'my', text: 'ကျွန်တော်စာအုပ်ဖတ်ရတာကြိုက်တယ်' },
]

const LABELS = {
  title: 'Book index device trial (spec 020-5)',
  run: 'Run checks',
  running: 'Running…',
  copy: 'Copy results',
  back: 'Back to Library',
  empty: 'Press "Run checks".',
}

function devSql(): DevSqlDriver | null {
  const driver = (window as Window & { __readmateDevSql?: DevSqlDriver }).__readmateDevSql
  return driver ?? null
}

async function sqlChecks(sql: DevSqlDriver): Promise<CheckResult[]> {
  const out: CheckResult[] = []
  const options = (await sql.query<{ compile_options: string }>('PRAGMA compile_options')).map((r) => r.compile_options)
  const version = (await sql.query<{ v: string }>('SELECT sqlite_version() AS v'))[0]?.v ?? '?'
  out.push({ name: `SQLite ${version}: compile_options has ENABLE_FTS5`, ok: options.includes('ENABLE_FTS5'), detail: options.join(', ') })
  out.push({
    name: "app_meta 'book_index.fts' = 'trigram' (migration 002)",
    ok: (await sql.query<{ value: string }>("SELECT value FROM app_meta WHERE key = 'book_index.fts'"))[0]?.value === 'trigram',
    detail: '',
  })
  try {
    await sql.run(`DROP TABLE IF EXISTS ${TABLE}`)
    await sql.run(
      `CREATE VIRTUAL TABLE ${TABLE} USING fts5(content, content = '', contentless_delete = 1, tokenize = 'trigram case_sensitive 0 remove_diacritics 1')`,
    )
    out.push({ name: 'create the contentless trigram table', ok: true, detail: '' })
    const rows = ['Các học sinh đang học bài.', '学生们在学习中文。', 'Fullwidth ＡＢＣ letters.']
    for (const [i, text] of rows.entries()) await sql.run(`INSERT INTO ${TABLE} (rowid, content) VALUES (?, ?)`, [i + 1, foldForSearch(text).folded])
    out.push({ name: 'insert 3 rows (NFKC-folded)', ok: true, detail: '' })
    for (const [query, rowid] of [
      ['hoc sinh', 1],
      ['们在学', 2],
      ['abc', 3],
    ] as const) {
      const hit = await sql.query<{ rowid: number }>(`SELECT rowid FROM ${TABLE} WHERE ${TABLE} MATCH ?`, [`"${query}"`])
      out.push({ name: `match "${query}" → row ${rowid}`, ok: hit.length === 1 && Number(hit[0]!.rowid) === rowid, detail: JSON.stringify(hit) })
    }
    await sql.run(`DELETE FROM ${TABLE} WHERE rowid = 2`)
    const left = await sql.query<{ rowid: number }>(`SELECT rowid FROM ${TABLE} WHERE ${TABLE} MATCH ?`, ['"们在学"'])
    out.push({ name: 'delete by rowid, then no match', ok: left.length === 0, detail: JSON.stringify(left) })
  } catch (err) {
    out.push({ name: 'trigram table', ok: false, detail: err instanceof Error ? err.message : String(err) })
  } finally {
    await sql.run(`DROP TABLE IF EXISTS ${TABLE}`).catch(() => {})
  }
  return out
}

function segmenterChecks(): CheckResult[] {
  if (typeof Intl.Segmenter !== 'function') return [{ name: 'Intl.Segmenter exists', ok: false, detail: 'missing' }]
  const out: CheckResult[] = [{ name: 'Intl.Segmenter exists', ok: true, detail: '' }]
  for (const { lang, text } of SEGMENTER_SAMPLES) {
    const words = [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)].filter((s) => s.isWordLike).map((s) => s.segment)
    out.push({ name: `Intl.Segmenter ${lang}: more than one word-like segment`, ok: words.length > 1, detail: words.join(' · ') })
  }
  return out
}

export function BookIndexTrialPage() {
  const [results, setResults] = useState<CheckResult[]>([])
  const [running, setRunning] = useState(false)

  const run = async () => {
    setRunning(true)
    const sql = devSql()
    const sqlResults = sql
      ? await sqlChecks(sql).catch((err: unknown) => [{ name: 'SQL checks', ok: false, detail: String(err) }])
      : [{ name: 'Mobile SQL driver (run this page on the phone)', ok: false, detail: 'window.__readmateDevSql is not set' }]
    setResults([...sqlResults, ...segmenterChecks(), { name: 'navigator.userAgent', ok: true, detail: navigator.userAgent }])
    setRunning(false)
  }

  const report = () =>
    [`Book index device trial — ${new Date().toISOString()}`, ...results.map((r) => `${r.ok ? '✓' : '✗'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)].join('\n')

  return (
    <div style={{ padding: 16, overflow: 'auto', height: '100%', fontSize: 14 }}>
      <h1 style={{ fontSize: 18, marginBottom: 12 }}>{LABELS.title}</h1>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button type="button" className="focus-ring" disabled={running} onClick={() => void run()}>
          {running ? LABELS.running : LABELS.run}
        </button>
        <button type="button" className="focus-ring" disabled={results.length === 0} onClick={() => void copyTextToClipboard(report())}>
          {LABELS.copy}
        </button>
        <Link to="/library">{LABELS.back}</Link>
      </div>
      {results.length === 0 ? <p>{LABELS.empty}</p> : null}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {results.map((r) => (
          <li key={r.name} style={{ marginBottom: 6, wordBreak: 'break-word' }}>
            <span style={{ color: r.ok ? 'var(--lib-success, green)' : 'var(--lib-danger, red)' }}>{r.ok ? '✓' : '✗'}</span> {r.name}
            {r.detail ? <div style={{ opacity: 0.7, fontSize: 12 }}>{r.detail}</div> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
