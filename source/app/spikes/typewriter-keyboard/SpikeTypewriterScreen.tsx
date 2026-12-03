/**
 * Keyboard trial page (spec 020-4, parent FR-023, research R2; quickstart.md T1 / T2) — development builds only
 * (`/spike/typewriter`, registered in `App.tsx` behind `import.meta.env.DEV`). Not linked from the app.
 *
 * Runs the REAL Typewriter editing session (`typewriterEditorStore`) on a fixed "page", typed either in place with the
 * computer's `PdfTypewriterEditor` or in the phone's fallback `MobileTypewriterTextField`, against 20 scripted target
 * texts (Vietnamese Telex / VNI, deletions inside and after words, a mid-word correction, a prediction, a paste). "Check"
 * compares the session text with the target; the event log (beforeinput / input / composition*) can be copied for the
 * write-up. The result decides `TYPEWRITER_INPUT_MODE` (`screens/Reader/phone/logic/typewriterInputMode.ts`).
 *
 * Developer tooling: English only, no catalogue strings (the `spikes/` folder is outside the i18n rule).
 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { defaultTypewriterStyle, diffTextEdit } from '@core'
import { PdfTypewriterEditor } from '../../components/reader/renderers/pdf/PdfTypewriterEditor'
import { useTypewriterFonts } from '../../components/reader/renderers/pdf/typewriterBox'
import { useTypewriterEditorStore } from '../../screens/Reader/logic/pdfTypewriter/typewriterEditorStore'
import { MobileTypewriterDraft } from '../../screens/Reader/phone/components/MobileTypewriterDraft'
import { MobileTypewriterTextField } from '../../screens/Reader/phone/components/MobileTypewriterTextField'
import { copyTextToClipboard } from '../../utils/clipboard'

type Mode = 'inPlace' | 'field'
type Target = { text: string; how: string }

/** quickstart.md T1: the 20 scripted notes. `how` says what to do with the keyboard while typing `text`. */
const TARGETS: readonly Target[] = [
  { text: 'Ghi chú quan trọng', how: 'Telex, type straight through' },
  { text: 'Tiếng Việt có dấu', how: 'Telex' },
  { text: 'Người ta thường nói rằng', how: 'Telex (ươ, ằ)' },
  { text: 'Hôm nay trời đẹp quá', how: 'Telex' },
  { text: 'Đường phố đông đúc', how: 'Telex (dd → đ)' },
  { text: 'Thứ Hai, ngày 3 tháng 12', how: 'Telex with digits and a comma' },
  { text: 'Xin chào thế giới', how: 'type "Xin chàao", then backspace INSIDE the word to remove one a' },
  { text: 'Ghi chú', how: 'type "Ghi chú abc", then backspace AFTER the word until "Ghi chú"' },
  { text: 'Sách này rất hay', how: 'VNI' },
  { text: 'Nguyễn Thị Hương', how: 'VNI' },
  { text: 'quyển sách', how: 'type "quyeenr sachs", then fix the mark of "quyển" mid-word by moving the caret' },
  { text: 'Học, học nữa, học mãi', how: 'Telex, backspace the last mark once and retype it' },
  { text: 'Phương pháp đọc nhanh', how: 'Telex' },
  { text: 'Ý kiến của tôi là đúng', how: 'Telex, capital Ý' },
  { text: 'Ừ, được rồi nhé', how: 'Telex' },
  { text: 'Thank you very much', how: 'English, accept a predicted word from the suggestion strip' },
  { text: 'Câu hỏi?\nCâu trả lời.', how: 'two lines: Enter after "?"' },
  { text: 'Mỗi ngày một trang sách', how: 'Telex, accept one suggestion' },
  { text: 'Dán: đoạn văn được dán vào', how: 'type "Dán: ", then PASTE "đoạn văn được dán vào" (copy it from the list first)' },
  { text: 'Kết thúc thử nghiệm 😀', how: 'Telex, then an emoji from the keyboard' },
]

/** The page box: a US Letter page in page-width units. */
const HEIGHT_RATIO = 792 / 612
const BOX = { x: 0.06, y: 0.06, width: 0.88, height: 0 }

type LogLine = { t: number; type: string; inputType?: string; data?: string | null; composing?: boolean }

function begin() {
  useTypewriterEditorStore.getState().begin({ pageIndex: 0, box: BOX, heightRatio: HEIGHT_RATIO, style: defaultTypewriterStyle(), align: 'left' })
}

export function SpikeTypewriterScreen() {
  const { ready, error } = useTypewriterFonts()
  const session = useTypewriterEditorStore((s) => s.session)
  const [mode, setMode] = useState<Mode>('field')
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<Record<number, boolean>>({})
  const [log, setLog] = useState<LogLine[]>([])
  const rootRef = useRef<HTMLDivElement>(null)
  const target = TARGETS[index]!

  useEffect(() => {
    begin()
    return () => useTypewriterEditorStore.getState().end()
  }, [])

  // Every input event under the trial area, as the browser fires it (copied into the trial write-up).
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const start = performance.now()
    const onEvent = (event: Event) => {
      const input = event as InputEvent
      setLog((lines) => [
        ...lines.slice(-399),
        {
          t: Math.round(performance.now() - start),
          type: event.type,
          inputType: 'inputType' in input ? input.inputType : undefined,
          data: 'data' in input ? (input.data as string | null) : undefined,
          composing: 'isComposing' in input ? input.isComposing : undefined,
        },
      ])
    }
    const types = ['beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend']
    for (const type of types) root.addEventListener(type, onEvent, true)
    return () => {
      for (const type of types) root.removeEventListener(type, onEvent, true)
    }
  }, [])

  const text = session?.text ?? ''
  const check = () => setResults((r) => ({ ...r, [index]: text === target.text }))
  const next = (step: 1 | -1) => {
    setIndex((i) => Math.max(0, Math.min(TARGETS.length - 1, i + step)))
    setLog([])
    begin()
  }
  const diff = diffTextEdit(target.text, text)
  const passed = Object.values(results).filter(Boolean).length
  const checked = Object.keys(results).length

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-lib-bg-deep p-3 text-lib-text">
      <header className="flex items-center gap-2">
        <Link to="/library" className="rounded border border-lib-border px-2 py-1 text-sm">
          Back
        </Link>
        <h1 className="m-0 flex-1 text-base font-semibold">Typewriter keyboard trial (020-4)</h1>
        <span className="text-sm">
          {passed} / {checked} ✓
        </span>
      </header>

      <div className="flex gap-2" role="radiogroup" aria-label="Input mode">
        {(['inPlace', 'field'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => {
              setMode(m)
              setLog([])
              begin()
            }}
            className={`min-h-[44px] flex-1 rounded border px-2 text-sm ${mode === m ? 'border-lib-accent bg-lib-hint font-semibold' : 'border-lib-border'}`}
          >
            {m === 'inPlace' ? 'T1 — in place (page editor)' : 'T2 — text field (fallback)'}
          </button>
        ))}
      </div>

      <section className="rounded border border-lib-border p-2 text-sm">
        <div className="flex items-center gap-2">
          <button type="button" className="min-h-[44px] min-w-[44px] rounded border border-lib-border" onClick={() => next(-1)}>
            ‹
          </button>
          <div className="flex-1">
            <div className="font-semibold">
              {index + 1} / {TARGETS.length}: <span className="whitespace-pre-wrap">{target.text}</span>{' '}
              {results[index] === undefined ? '' : results[index] ? '✓' : '✗'}
            </div>
            <div className="text-lib-muted">{target.how}</div>
          </div>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded border border-lib-border" onClick={() => next(1)}>
            ›
          </button>
        </div>
        <div className="mt-2 flex gap-2">
          <button type="button" className="min-h-[44px] flex-1 rounded bg-lib-accent font-semibold text-lib-on-accent" onClick={check}>
            Check
          </button>
          <button type="button" className="min-h-[44px] flex-1 rounded border border-lib-border" onClick={() => void copyTextToClipboard(target.text)}>
            Copy target
          </button>
          <button
            type="button"
            className="min-h-[44px] flex-1 rounded border border-lib-border"
            onClick={() => {
              setLog([])
              begin()
            }}
          >
            Clear
          </button>
        </div>
        {diff ? (
          <div className="mt-2 font-mono text-xs">
            diff at {diff.start}–{diff.end}: expected “{target.text.slice(diff.start, diff.end)}”, got “{diff.insert}”
          </div>
        ) : text.length > 0 ? (
          <div className="mt-2 font-mono text-xs">equal</div>
        ) : null}
      </section>

      <div ref={rootRef} className="flex flex-col gap-2">
        {error ? <p role="alert">Fonts failed to load: {error}</p> : null}
        <div className="relative w-full bg-white" style={{ aspectRatio: `${1 / HEIGHT_RATIO}`, containerType: 'inline-size', maxHeight: '45vh' }}>
          {ready && session ? (
            mode === 'inPlace' ? (
              <PdfTypewriterEditor
                key={session.id}
                box={session.box}
                heightRatio={HEIGHT_RATIO}
                value={session}
                truncated={session.truncated}
                onChange={(n) => useTypewriterEditorStore.getState().change(n)}
                onSelect={(sel) => useTypewriterEditorStore.getState().select(sel)}
                onUndo={() => useTypewriterEditorStore.getState().undo()}
                onRedo={() => useTypewriterEditorStore.getState().redo()}
                onToggleFlag={(key) => useTypewriterEditorStore.getState().toggleFlag(key)}
                onCommit={check}
                onRebuild={() => useTypewriterEditorStore.getState().rebuild()}
              />
            ) : (
              <MobileTypewriterDraft key={session.id} session={session} heightRatio={HEIGHT_RATIO} />
            )
          ) : null}
        </div>
        {mode === 'field' && ready && session ? <MobileTypewriterTextField key={session.id} /> : null}
      </div>

      <section className="text-xs">
        <div className="flex items-center gap-2">
          <span className="flex-1 font-semibold">Event log ({log.length})</span>
          <button
            type="button"
            className="min-h-[36px] rounded border border-lib-border px-2"
            onClick={() =>
              void copyTextToClipboard(
                `target ${index + 1}: ${JSON.stringify(target.text)}\nmode: ${mode}\nresult: ${JSON.stringify(text)}\n` +
                  log.map((l) => `${l.t}\t${l.type}\t${l.inputType ?? ''}\t${JSON.stringify(l.data ?? null)}\t${l.composing ?? ''}`).join('\n'),
              )
            }
          >
            Copy log
          </button>
        </div>
        <pre className="m-0 max-h-48 overflow-auto rounded border border-lib-border p-1 font-mono text-[11px]">
          {log.map((l) => `${l.t} ${l.type} ${l.inputType ?? ''} ${JSON.stringify(l.data ?? null)}${l.composing ? ' (composing)' : ''}`).join('\n')}
        </pre>
      </section>
    </div>
  )
}
