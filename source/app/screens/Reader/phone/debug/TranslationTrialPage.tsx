/**
 * Translation device trial (spec 020-7, T038; quickstart T1 / T2, parent SC-011) — development builds only
 * (`/spike/translation`, registered in `App.tsx` behind `import.meta.env.DEV` and the phone host). Not linked from the app.
 *
 * On the phone it drives the REAL path: `translationModels.download` (the host's line, ranged + hashed download), then
 * `translation.translate` (the WebView worker: transformers.js web + ONNX Runtime WASM, one thread) five times on a
 * passage the tester pastes, showing each run's time and the first run's load time; "Unload" frees the model through the
 * worker (`window.__readmateDevTranslation`, set by the bridge in development builds). "Copy results" copies the report.
 *
 * Developer tooling: English only; its texts are data, not interface text (the trial is never shipped).
 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { modelPercent, type ModelStatus } from '@core'
import { translationApi } from '../../../../bridge/translation'
import { translationModels } from '../../../../platforms/translationModels'
import { copyTextToClipboard } from '../../../../utils/clipboard'

// i18n-ignore: development trial page
const LABELS = {
  title: 'Translation device trial (spec 020-7)',
  downloadPair: 'Download en → vi',
  downloadNllb: 'Download NLLB',
  passage: 'Paste the 500-character passage here',
  runPair: 'Translate × 5 (en → vi)',
  runNllb: 'Translate × 5 (vi → ja)',
  unload: 'Unload',
  copy: 'Copy results',
  back: 'Back to Library',
  noAdapter: 'translationModels is not available here (run this page on the phone).',
}

const PAIR = { modelId: 'Xenova/opus-mt-en-vi', source: 'en', target: 'vi' }
const NLLB = { modelId: 'Xenova/nllb-200-distilled-600M', source: 'vi', target: 'ja' }
const RUNS = 5

interface RunLine {
  run: number
  ms: number
  ok: boolean
  detail: string
}

export function TranslationTrialPage() {
  const [statuses, setStatuses] = useState<Record<string, ModelStatus>>({})
  const [text, setText] = useState('')
  const [lines, setLines] = useState<RunLine[]>([])
  const [loadMs, setLoadMs] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const loadStart = useRef<number | null>(null)

  const note = (line: string) => setLog((prev) => [...prev, `${new Date().toISOString().slice(11, 19)} ${line}`])

  useEffect(() => {
    if (!translationModels) return
    const models = translationModels
    void Promise.all([models.status(PAIR.modelId), models.status(NLLB.modelId)]).then(([a, b]) => setStatuses({ [a.modelId]: a, [b.modelId]: b }))
    return models.onChange((status) => setStatuses((prev) => ({ ...prev, [status.modelId]: status })))
  }, [])

  useEffect(
    () =>
      translationApi.onProgress((p) => {
        if (p.status === 'initiate' && loadStart.current === null) loadStart.current = performance.now()
        if (p.status === 'ready' && loadStart.current !== null) {
          setLoadMs(Math.round(performance.now() - loadStart.current))
          loadStart.current = null
        }
      }),
    [],
  )

  async function download(modelId: string) {
    if (!translationModels) return
    const answer = await translationModels.download(modelId)
    note(`download ${modelId}: ${JSON.stringify(answer)}`)
  }

  async function runFive(pair: typeof PAIR) {
    setBusy(true)
    setLines([])
    setLoadMs(null)
    loadStart.current = null
    const out: RunLine[] = []
    for (let run = 1; run <= RUNS; run++) {
      const started = performance.now()
      const result = await translationApi.translate({ requestId: `trial-${Date.now()}-${run}`, text, sourceLang: pair.source, targetLang: pair.target })
      const ms = Math.round(performance.now() - started)
      out.push({ run, ms, ok: result.state === 'ok', detail: result.state === 'ok' ? result.text.slice(0, 80) : `${result.code}: ${result.message}` })
      setLines([...out])
    }
    setBusy(false)
  }

  function unload() {
    const runtime = (window as Window & { __readmateDevTranslation?: { unloadIdle(): void } | null }).__readmateDevTranslation
    runtime?.unloadIdle()
    note(runtime ? 'unloadIdle sent' : 'no translation runtime')
  }

  const report = () =>
    [
      `Translation device trial — ${new Date().toISOString()}`,
      `userAgent: ${navigator.userAgent}`,
      ...Object.values(statuses).map((s) => `${s.modelId}: ${s.state} ${modelPercent(s)}%`),
      `first-run load: ${loadMs ?? '—'} ms`,
      ...lines.map((l) => `run ${l.run}: ${l.ms} ms ${l.ok ? '✓' : '✗'} ${l.detail}`),
      ...log,
    ].join('\n')

  const statusLine = (modelId: string) => {
    const s = statuses[modelId]
    return s ? `${s.state} · ${modelPercent(s)}%${s.failed ? ` · ${s.failed.reason}` : ''}` : '—'
  }

  return (
    <div style={{ padding: 16, overflow: 'auto', height: '100%', fontSize: 14 }}>
      <h1 style={{ fontSize: 18, marginBottom: 12 }}>{LABELS.title}</h1>
      {translationModels ? null : <p>{LABELS.noAdapter}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button type="button" className="focus-ring" onClick={() => void download(PAIR.modelId)}>
          {LABELS.downloadPair}
        </button>
        <span>{statusLine(PAIR.modelId)}</span>
        <button type="button" className="focus-ring" onClick={() => void download(NLLB.modelId)}>
          {LABELS.downloadNllb}
        </button>
        <span>{statusLine(NLLB.modelId)}</span>
      </div>
      <textarea
        aria-label={LABELS.passage}
        placeholder={LABELS.passage}
        value={text}
        onChange={(event) => setText(event.target.value)}
        style={{ width: '100%', minHeight: 120, marginBottom: 12 }}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button type="button" className="focus-ring" disabled={busy || !text.trim()} onClick={() => void runFive(PAIR)}>
          {LABELS.runPair}
        </button>
        <button type="button" className="focus-ring" disabled={busy || !text.trim()} onClick={() => void runFive(NLLB)}>
          {LABELS.runNllb}
        </button>
        <button type="button" className="focus-ring" onClick={unload}>
          {LABELS.unload}
        </button>
        <button type="button" className="focus-ring" onClick={() => void copyTextToClipboard(report())}>
          {LABELS.copy}
        </button>
        <Link to="/library">{LABELS.back}</Link>
      </div>
      <p>{`first-run load: ${loadMs ?? '—'} ms`}</p>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {lines.map((l) => (
          <li key={l.run} style={{ marginBottom: 6, wordBreak: 'break-word' }}>
            {`run ${l.run}: ${l.ms} ms ${l.ok ? '✓' : '✗'} `}
            <span style={{ opacity: 0.7 }}>{l.detail}</span>
          </li>
        ))}
      </ul>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, opacity: 0.7 }}>{log.join('\n')}</pre>
    </div>
  )
}
