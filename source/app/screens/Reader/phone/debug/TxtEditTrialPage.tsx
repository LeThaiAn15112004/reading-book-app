/**
 * TXT typing-speed device trial T1 (spec 020-9 FR-021b / SC-010a, research R7) — trial builds only (`/spike/txt-edit`,
 * registered in `App.tsx` behind `TRIALS`). Not linked from the app.
 *
 * It mounts the REAL `TxtRenderer`, editable, on a generated text of 50 000 / 100 000 / 200 000 / 400 000 characters
 * (Vietnamese + ASCII lines; no book, no bridge, nothing saved) and measures, for every `input` event of the text box,
 * the time from the event to the second animation frame after it — i.e. until the keystroke is on screen:
 *   - "Run 30 inserts" types one character at 30 places spread over the text (`execCommand('insertText')`, which goes
 *     through the same `beforeinput` / `input` path as a keyboard);
 *   - typing by hand (Gboard, Telex) is measured the same way, in its own bucket.
 * Each bucket shows the median and the p95. The pass rule (quickstart § T1): the phone's limit is the largest size
 * whose p95 ≤ 100 ms and whose hand typing does not visibly lag. "Backdrop deferral at 30 000" passes
 * `backdropDeferMinChars={30_000}` (the computer's default is 100 000). "Copy results" copies every run for
 * quickstart.md § Results.
 *
 * Developer tooling: English only; its texts are data, not interface text (the trial is never shipped).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { applyTextEdit, type TextEdit } from '@core'
import { TxtRenderer, type TxtRendererApi } from '../../../../components/reader/renderers/txt'
import { copyTextToClipboard } from '../../../../utils/clipboard'

const SIZES = [50_000, 100_000, 200_000, 400_000] as const
const INSERTS = 30
const LOW_DEFER = 30_000
/** Wait between scripted inserts, after the measurement of the previous one, so they never overlap. */
const SETTLE_MS = 60

const LINES = [
  'Các học sinh đang học bài trong thư viện, ánh nắng chiếu qua cửa sổ.',
  'The quick brown fox jumps over the lazy dog, then reads another chapter.',
  'Người đọc gõ thêm vài chữ vào giữa đoạn văn để thử tốc độ bàn phím.',
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod.',
  'Mỗi dòng có dấu tiếng Việt: ă â đ ê ô ơ ư, và dấu hỏi ngã nặng sắc huyền.',
  '',
]

const LABELS = {
  title: 'TXT typing-speed trial T1 (spec 020-9)',
  size: 'Size',
  generate: 'Generate',
  run: `Run ${INSERTS} inserts`,
  running: 'Running…',
  deferral: `Backdrop deferral at ${LOW_DEFER.toLocaleString('en-US')}`,
  clearHand: 'Clear hand typing',
  copy: 'Copy results',
  back: 'Back to Library',
  empty: 'Pick a size and press "Generate", then "Run inserts" and type a sentence by hand in the text below.',
  scripted: 'Scripted',
  hand: 'Hand typing',
}

/** `length` characters of Vietnamese + ASCII lines, `\n` line breaks. */
function generateText(length: number): string {
  const parts: string[] = []
  let total = 0
  for (let i = 0; total < length; i++) {
    const line = `${LINES[i % LINES.length]!}\n`
    parts.push(line)
    total += line.length
  }
  return parts.join('').slice(0, length)
}

function stats(samples: readonly number[]): { n: number; median: number; p95: number } | null {
  if (samples.length === 0) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!
  return { n: sorted.length, median: at(0.5), p95: at(0.95) }
}

const ms = (value: number) => `${value.toFixed(1)} ms`
const describe = (samples: readonly number[]) => {
  const s = stats(samples)
  return s ? `n=${s.n} median ${ms(s.median)} p95 ${ms(s.p95)}${s.p95 <= 100 ? ' ✓' : ' ✗'}` : '—'
}

const nextFrames = () => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))))
const sleep = (time: number) => new Promise<void>((resolve) => window.setTimeout(resolve, time))

interface RunRecord {
  size: number
  lowDeferral: boolean
  scripted: number[]
  hand: number[]
}

export function TxtEditTrialPage() {
  const [size, setSize] = useState<number>(SIZES[1])
  const [lowDeferral, setLowDeferral] = useState(false)
  const [text, setText] = useState<string | null>(null)
  /** Remounts the renderer on each Generate / deferral change (the textarea is uncontrolled). */
  const [generation, setGeneration] = useState(0)
  const [running, setRunning] = useState(false)
  const [current, setCurrent] = useState<RunRecord | null>(null)
  const [history, setHistory] = useState<RunRecord[]>([])

  const hostRef = useRef<HTMLDivElement | null>(null)
  const apiRef = useRef<TxtRendererApi | null>(null)
  /** Where the next measured `input` goes. */
  const bucketRef = useRef<'scripted' | 'hand'>('hand')
  /** Resolves the scripted insert waiting for its own measurement. */
  const pendingRef = useRef<((elapsed: number) => void) | null>(null)

  const record = useCallback((bucket: 'scripted' | 'hand', elapsed: number) => {
    setCurrent((run) => (run ? { ...run, [bucket]: [...run[bucket], elapsed] } : run))
  }, [])

  // Every input event of the text box: event → second frame after it.
  const hasText = text !== null
  useEffect(() => {
    const host = hostRef.current
    if (!host || !hasText) return
    const onInput = () => {
      const start = performance.now()
      const bucket = bucketRef.current
      void nextFrames().then((end) => {
        const elapsed = end - start
        if (bucket === 'scripted') {
          pendingRef.current?.(elapsed)
          pendingRef.current = null
        }
        record(bucket, elapsed)
      })
    }
    host.addEventListener('input', onInput, true)
    return () => host.removeEventListener('input', onInput, true)
  }, [hasText, record])

  const archive = useCallback(() => {
    setHistory((list) => (current && (current.scripted.length > 0 || current.hand.length > 0) ? [...list, current] : list))
  }, [current])

  const generate = () => {
    archive()
    setText(generateText(size))
    setCurrent({ size, lowDeferral, scripted: [], hand: [] })
    setGeneration((n) => n + 1)
  }

  const toggleDeferral = () => {
    archive()
    setLowDeferral((on) => !on)
    if (text !== null) {
      setCurrent({ size: text.length, lowDeferral: !lowDeferral, scripted: [], hand: [] })
      setGeneration((n) => n + 1)
    }
  }

  const runInserts = async () => {
    const input = hostRef.current?.querySelector('textarea')
    if (!input || text === null) return
    setRunning(true)
    setCurrent((run) => (run ? { ...run, scripted: [] } : run))
    try {
      for (let i = 0; i < INSERTS; i++) {
        const length = input.value.length
        const offset = Math.min(length, Math.round(((i + 0.5) / INSERTS) * length))
        input.focus({ preventScroll: true })
        input.setSelectionRange(offset, offset)
        bucketRef.current = 'scripted'
        const measured = new Promise<number>((resolve) => {
          pendingRef.current = resolve
        })
        // The same beforeinput / input path as a key press (the renderer derives the edit from it).
        document.execCommand('insertText', false, 'x')
        await Promise.race([measured, sleep(2000)])
        pendingRef.current = null
        await sleep(SETTLE_MS)
      }
    } finally {
      bucketRef.current = 'hand'
      setRunning(false)
    }
  }

  const onEdit = useCallback((edit: TextEdit) => {
    setText((value) => (value === null ? value : applyTextEdit(value, edit)))
  }, [])

  const noop = useCallback(() => {}, [])
  const highlights = useMemo(() => [], [])

  const report = () => {
    const runs = [...history, ...(current ? [current] : [])]
    return [
      `TXT typing-speed trial T1 — ${new Date().toISOString()}`,
      `navigator.userAgent: ${navigator.userAgent}`,
      ...runs.map(
        (r) =>
          `${r.size.toLocaleString('en-US')} chars${r.lowDeferral ? ` (deferral at ${LOW_DEFER})` : ''}: ${LABELS.scripted} ${describe(r.scripted)} · ${LABELS.hand} ${describe(r.hand)}`,
      ),
    ].join('\n')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', fontSize: 14 }}>
      <div style={{ padding: 12, borderBottom: '1px solid var(--lib-border, #ccc)' }}>
        <h1 style={{ fontSize: 18, marginBottom: 8 }}>{LABELS.title}</h1>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <label>
            {LABELS.size}{' '}
            <select value={size} disabled={running} onChange={(e) => setSize(Number(e.target.value))}>
              {SIZES.map((s) => (
                <option key={s} value={s}>
                  {s.toLocaleString('en-US')}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="focus-ring" disabled={running} onClick={generate}>
            {LABELS.generate}
          </button>
          <button type="button" className="focus-ring" disabled={running || text === null} onClick={() => void runInserts()}>
            {running ? LABELS.running : LABELS.run}
          </button>
          <label>
            <input type="checkbox" checked={lowDeferral} disabled={running} onChange={toggleDeferral} /> {LABELS.deferral}
          </label>
          <button
            type="button"
            className="focus-ring"
            disabled={running || !current || current.hand.length === 0}
            onClick={() => setCurrent((run) => (run ? { ...run, hand: [] } : run))}
          >
            {LABELS.clearHand}
          </button>
          <button type="button" className="focus-ring" onClick={() => void copyTextToClipboard(report())}>
            {LABELS.copy}
          </button>
          <Link to="/library">{LABELS.back}</Link>
        </div>
        {current ? (
          <div style={{ fontFamily: 'monospace', fontSize: 12 }}>
            <div>
              {current.size.toLocaleString('en-US')} · {LABELS.scripted}: {describe(current.scripted)}
            </div>
            <div>
              {LABELS.hand}: {describe(current.hand)}
            </div>
          </div>
        ) : (
          <p>{LABELS.empty}</p>
        )}
        {history.length > 0 ? (
          <ul style={{ fontFamily: 'monospace', fontSize: 11, opacity: 0.7, margin: '6px 0 0', padding: 0, listStyle: 'none' }}>
            {history.map((r, i) => (
              <li key={i}>
                {r.size.toLocaleString('en-US')}
                {r.lowDeferral ? ' (30k)' : ''} · {describe(r.scripted)} · {describe(r.hand)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div ref={hostRef} style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
        {text !== null ? (
          <TxtRenderer
            key={`${generation}-${lowDeferral ? 'low' : 'default'}`}
            text={text}
            highlights={highlights}
            focusedHighlightId={null}
            editable
            markupTool={null}
            margin="normal"
            chromeHidden={false}
            initialOffset={0}
            backdropDeferMinChars={lowDeferral ? LOW_DEFER : undefined}
            onEdit={onEdit}
            onSelectionContextMenu={noop}
            onMarkupSelection={noop}
            onHighlightClick={noop}
            onHighlightContextMenu={noop}
            onBlankClick={noop}
            onMarginClick={noop}
            onLocation={noop}
            onScrolled={noop}
            apiRef={apiRef}
          />
        ) : null}
      </div>
    </div>
  )
}
