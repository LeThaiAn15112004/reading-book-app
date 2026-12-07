/**
 * Spec 020-7 (T017, research R13): SC-009a / SC-009b — does anything the reader does wait for a translation or a model
 * download? Reads the developer timing lines of the `responsiveness` flow and prints, per label and step, n / median / max.
 *
 *   npm run spike:translation:responsiveness [-- --file <timing.jsonl | logcat.txt>] [--compare baseline,<label>] [--self-test]
 *
 * - Default file: `{appData}/reading-book-desktop/logs/timing.jsonl` (the dev userData, `READMATE_TIMING=1`). Phone lines:
 *   `adb logcat -d | grep '\[timing\]' > phone.txt`, then `--file phone.txt` (the `[timing]` prefix is stripped).
 * - The label of a line comes from `localStorage['readmate.devTimingLabel']` in the app (`baseline`, `translate`,
 *   `download`, `load`); one log may hold every label.
 * - `--compare baseline,<label>` FAILS (exit 1) when, for any step, the label's median is above 120 % of the baseline
 *   median, or any single step of the label is above the baseline max + 500 ms (the spec's pass rule).
 * - FAILS (exit 1) when any timing line carries a key or a value outside the allowed ones — a line can never name a book
 *   (same rule as `spike:import:timing`). Offending lines are reported by number only, never by content.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { parseTimingLine } = await import('../../../../../core/src/perf/step-timing.ts')

const args = process.argv.slice(2)
const arg = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

/** Max ratio of a label's median to the baseline median, and the stall allowance over the baseline max (SC-009a/b). */
export const MEDIAN_RATIO = 1.2
export const STALL_MS = 500

function defaultLogFile() {
  const appData =
    process.env.APPDATA ??
    (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : path.join(os.homedir(), '.config'))
  return path.join(appData, 'reading-book-desktop', 'logs', 'timing.jsonl')
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Parses a log (JSON lines, or logcat lines carrying `[timing] {…}`). Lines of other flows are skipped but still
 * validated; any invalid timing line is reported by number.
 */
export function readLines(text) {
  const valid = []
  const invalid = []
  text.split(/\r?\n/).forEach((raw, i) => {
    let line = raw.trim()
    if (!line) return
    const tagged = line.indexOf('[timing]')
    if (tagged >= 0) line = line.slice(tagged + '[timing]'.length).trim()
    else if (!line.startsWith('{')) return // other logcat output
    const t = parseTimingLine(line)
    if (!t) {
      invalid.push(i + 1)
      return
    }
    if (t.flow === 'responsiveness') valid.push(t)
  })
  return { valid, invalid }
}

/** One row per label / host / step. */
export function summarize(lines) {
  const groups = new Map()
  for (const t of lines) {
    const key = [t.label, t.host, t.step].join('|')
    const g = groups.get(key) ?? []
    g.push(t.ms)
    groups.set(key, g)
  }
  return [...groups.entries()]
    .map(([key, ms]) => {
      const [label, host, step] = key.split('|')
      return { label, host, step, n: ms.length, medianMs: Math.round(median(ms)), maxMs: Math.round(Math.max(...ms)) }
    })
    .sort((a, b) => (a.label + a.host + a.step).localeCompare(b.label + b.host + b.step))
}

/** The pass rule: failures of `label` against `baseline`, per host and step (steps missing on either side are skipped). */
export function compare(rows, baseline, label) {
  const base = new Map(rows.filter((r) => r.label === baseline).map((r) => [`${r.host}|${r.step}`, r]))
  const failures = []
  for (const r of rows.filter((x) => x.label === label)) {
    const b = base.get(`${r.host}|${r.step}`)
    if (!b) continue
    if (r.medianMs > b.medianMs * MEDIAN_RATIO) {
      failures.push(`${r.host} ${r.step}: median ${r.medianMs} ms > ${Math.round(MEDIAN_RATIO * 100)} % of ${b.medianMs} ms`)
    }
    if (r.maxMs > b.maxMs + STALL_MS) failures.push(`${r.host} ${r.step}: max ${r.maxMs} ms > baseline max ${b.maxMs} + ${STALL_MS} ms`)
  }
  return failures
}

function printTable(rows) {
  const head = ['label', 'host', 'step', 'n', 'median ms', 'max ms']
  const body = rows.map((r) => [r.label, r.host, r.step, String(r.n), String(r.medianMs), String(r.maxMs)])
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)))
  const line = (cells) => '| ' + cells.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |'
  console.log(line(head))
  console.log('|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|')
  for (const row of body) console.log(line(row))
}

function selfTest() {
  const at = '2026-12-07T00:00:00.000Z'
  const l = (label, step, ms, host = 'desktop') => JSON.stringify({ flow: 'responsiveness', step, label, ms, host, at })
  const text = [
    l('baseline', 'page-turn', 100),
    l('baseline', 'page-turn', 120),
    `12-07 10:00:00.000 I/chromium: [timing] ${l('baseline', 'page-turn', 90, 'phone')}`,
    'some other logcat line',
    l('download', 'page-turn', 115),
    l('download', 'page-turn', 125),
    l('translate', 'page-turn', 200),
    l('translate', 'page-turn', 900),
    JSON.stringify({ flow: 'import', step: 'save', format: 'pdf', sizeBytes: 1, ms: 1, host: 'desktop', at }),
    JSON.stringify({ flow: 'responsiveness', step: 'page-turn', label: 'baseline', ms: 1, host: 'desktop', at, title: 'Secret' }),
  ].join('\n')
  const { valid, invalid } = readLines(text)
  if (valid.length !== 7 || invalid.join(',') !== '10') throw new Error(`self-test: parse ${valid.length} / ${invalid}`)
  const rows = summarize(valid)
  if (compare(rows, 'baseline', 'download').length !== 0) throw new Error('self-test: download should pass')
  const fails = compare(rows, 'baseline', 'translate')
  if (fails.length !== 2) throw new Error(`self-test: translate should fail twice, got ${fails.length}`)
  console.log('spike:translation:responsiveness self-test passed (parse, logcat prefix, refusal of extra keys, pass rule)')
}

if (args.includes('--self-test')) {
  selfTest()
} else {
  const file = arg('--file') ?? defaultLogFile()
  if (!fs.existsSync(file)) {
    console.error(`No timing log at ${file}. Run the app with timing on (READMATE_TIMING=1 / readmate.devTiming) first.`)
    process.exit(1)
  }
  const { valid, invalid } = readLines(fs.readFileSync(file, 'utf8'))
  if (invalid.length) {
    console.error(`FAIL: ${invalid.length} timing line(s) are not valid (line numbers: ${invalid.slice(0, 20).join(', ')}${invalid.length > 20 ? ', …' : ''}).`)
    console.error('A responsiveness line may only hold flow, step, label, ms, host, at — never anything about a book.')
    process.exit(1)
  }
  const rows = summarize(valid)
  console.log(`${valid.length} responsiveness line(s)`)
  printTable(rows)
  const pair = arg('--compare')
  if (pair) {
    const [baseline, label] = pair.split(',')
    if (!baseline || !label) {
      console.error('--compare needs "baseline,<label>"')
      process.exit(2)
    }
    const failures = compare(rows, baseline, label)
    if (failures.length) {
      console.error(`FAIL (${label} vs ${baseline}):`)
      for (const f of failures) console.error(`  - ${f}`)
      process.exit(1)
    }
    console.log(`PASS: ${label} vs ${baseline} — every median ≤ ${Math.round(MEDIAN_RATIO * 100)} % and no step > baseline max + ${STALL_MS} ms.`)
  }
}
