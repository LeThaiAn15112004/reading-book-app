import { useId, useState, type ReactNode } from 'react'
import {
  INK_PEN_PRESETS,
  INK_PEN_STYLES,
  PDF_SHAPE_KINDS,
  PDF_SHAPE_MAX_STROKE,
  PDF_SHAPE_MIN_STROKE,
  type InkPenStyle,
  type MessageKey,
  type PdfShapeKind,
  type PhoneToolId,
  type TypewriterTextStyle,
} from '@core'
import { useT } from '../../../../i18n'
import { inkWidthToPoints, usePdfInkPrefsStore } from '../../logic/pdfInk/pdfInkPrefsStore'
import { usePdfShapePrefsStore } from '../../logic/pdfShapes/pdfShapePrefsStore'
import { usePdfTypewriterPrefsStore } from '../../logic/pdfTypewriter/pdfTypewriterPrefsStore'
import { usePhoneReaderChromeStore } from '../logic/phoneReaderChromeStore'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { MobileTypewriterStyleControls } from './MobileTypewriterStyleControls'

/** The computer's names of the four freehand styles. */
const INK_STYLE_LABEL: Record<InkPenStyle, MessageKey> = {
  pen: 'reader.chrome.ink.styles.pen',
  pencil: 'reader.chrome.ink.styles.pencil',
  marker: 'reader.chrome.ink.styles.marker',
  brush: 'reader.chrome.ink.styles.brush',
}

/** The computer's names of the four shapes. */
const SHAPE_KIND_LABEL: Record<PdfShapeKind, MessageKey> = {
  rectangle: 'reader.chrome.shape.kinds.rectangle',
  ellipse: 'reader.chrome.shape.kinds.ellipse',
  line: 'reader.chrome.shape.kinds.line',
  arrow: 'reader.chrome.shape.kinds.arrow',
}

const sectionLabel = 'text-[12px] font-bold tracking-wide text-lib-faint uppercase'

/** A row of radio buttons, each at least 48 px high (the phone's segmented choice). */
export function MobileChoiceGroup<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string
  value: T
  choices: readonly { value: T; label: string; hint?: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className={sectionLabel}>{label}</span>
      <div className="flex flex-wrap gap-1 rounded-xl bg-lib-hint p-1" role="radiogroup" aria-label={label}>
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={value === choice.value}
            onClick={() => onChange(choice.value)}
            className={`focus-ring flex min-h-[48px] min-w-[64px] flex-1 flex-col items-center justify-center rounded-lg px-2 text-[14px] font-semibold ${value === choice.value ? 'bg-lib-surface text-lib-text-strong' : 'text-lib-muted'}`}
          >
            {choice.label}
            {choice.hint ? <span className="text-[11px] font-normal text-lib-faint">{choice.hint}</span> : null}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * A labelled slider, finger-sized. `onChange` fires on every move (the screen shows the value at once); `onCommit` once
 * the finger lets go (one save / one undo step, like the computer's `CommitSlider`).
 */
export function MobileSlider({
  label,
  valueText,
  min,
  max,
  value,
  onChange,
  onCommit,
}: {
  label: string
  valueText: string
  min: number
  max: number
  value: number
  onChange?: (value: number) => void
  onCommit: (value: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<number | null>(null)
  const shown = draft ?? value
  const commit = () => {
    if (draft === null) return
    onCommit(draft)
    setDraft(null)
  }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={`flex items-center justify-between ${sectionLabel}`}>
        <span>{label}</span>
        <span className="font-semibold tracking-normal text-lib-text normal-case">{valueText}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={(max - min) / 100}
        value={shown}
        aria-valuetext={valueText}
        onChange={(event) => {
          const next = Number(event.target.value)
          setDraft(next)
          onChange?.(next)
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="min-h-[44px] w-full accent-[var(--color-lib-accent)]"
      />
    </div>
  )
}

/** Style, colour, thickness and opacity of a freehand look — the NEXT stroke's (options) or a selected stroke's. */
export function StrokeLookControls({
  look,
  onStyle,
  onColor,
  onWidth,
  onOpacity,
}: {
  look: { penStyle: InkPenStyle; colorHex: string; width: number; opacity: number }
  onStyle: (style: InkPenStyle) => void
  onColor: (hex: string) => void
  onWidth: (width: number) => void
  onOpacity: (opacity: number) => void
}) {
  const t = useT()
  const preset = INK_PEN_PRESETS[look.penStyle]
  const [width, setWidth] = useState<number | null>(null)
  const [opacity, setOpacity] = useState<number | null>(null)
  const shownWidth = width ?? look.width
  const shownOpacity = opacity ?? look.opacity
  return (
    <div className="flex flex-col gap-4">
      <MobileChoiceGroup
        label={t('reader.chrome.ink.drawingStyle')}
        value={look.penStyle}
        choices={INK_PEN_STYLES.map((style) => ({ value: style, label: t(INK_STYLE_LABEL[style]) }))}
        onChange={onStyle}
      />
      <div className="flex flex-col gap-1.5">
        <span className={sectionLabel}>{t('reader.chrome.ink.color')}</span>
        <MobileHexColorPicker value={look.colorHex} onChange={onColor} />
      </div>
      <MobileSlider
        key={`w-${look.penStyle}`}
        label={t('reader.chrome.ink.thickness')}
        valueText={t('reader.chrome.ink.points', { value: inkWidthToPoints(shownWidth).toFixed(1) })}
        min={preset.widthMin}
        max={preset.widthMax}
        value={look.width}
        onChange={setWidth}
        onCommit={(value) => {
          setWidth(null)
          onWidth(value)
        }}
      />
      {preset.opacityEditable ? (
        <MobileSlider
          key={`o-${look.penStyle}`}
          label={t('reader.chrome.ink.opacity')}
          valueText={`${Math.round(shownOpacity * 100)}%`}
          min={preset.opacityMin}
          max={preset.opacityMax}
          value={look.opacity}
          onChange={setOpacity}
          onCommit={(value) => {
            setOpacity(null)
            onOpacity(value)
          }}
        />
      ) : (
        <p className="m-0 text-[13px] text-lib-muted">{t('reader.chrome.ink.penOpaque')}</p>
      )}
    </div>
  )
}

/** Freehand's options: the style the NEXT stroke uses and that style's look (the computer's `pdfInkPrefsStore`). */
function FreehandOptions() {
  const style = usePdfInkPrefsStore((s) => s.tool)
  const look = usePdfInkPrefsStore((s) => s.styles[s.tool])
  const prefs = usePdfInkPrefsStore.getState
  return (
    <StrokeLookControls
      look={{ penStyle: style, ...look }}
      onStyle={(next) => prefs().setTool(next)}
      onColor={(hex) => prefs().setStyleColor(style, hex)}
      onWidth={(width) => prefs().setStyleWidth(style, width)}
      onOpacity={(opacity) => prefs().setStyleOpacity(style, opacity)}
    />
  )
}

/** Shapes' options: the kind and the look of the NEXT shape (the computer's `pdfShapePrefsStore`). */
function ShapeOptions() {
  const t = useT()
  const kind = usePdfShapePrefsStore((s) => s.kind)
  const colorHex = usePdfShapePrefsStore((s) => s.colorHex)
  const width = usePdfShapePrefsStore((s) => s.width)
  const opacity = usePdfShapePrefsStore((s) => s.opacity)
  const prefs = usePdfShapePrefsStore.getState
  const [widthDraft, setWidthDraft] = useState<number | null>(null)
  const [opacityDraft, setOpacityDraft] = useState<number | null>(null)
  return (
    <>
      <MobileChoiceGroup
        label={t('reader.chrome.shape.shapeType')}
        value={kind}
        choices={PDF_SHAPE_KINDS.map((k) => ({ value: k, label: t(SHAPE_KIND_LABEL[k]) }))}
        onChange={(next) => prefs().setKind(next)}
      />
      <div className="flex flex-col gap-1.5">
        <span className={sectionLabel}>{t('reader.chrome.ink.color')}</span>
        <MobileHexColorPicker value={colorHex} onChange={(hex) => prefs().setColor(hex)} />
      </div>
      <MobileSlider
        label={t('reader.chrome.ink.thickness')}
        valueText={t('reader.chrome.ink.points', { value: inkWidthToPoints(widthDraft ?? width).toFixed(1) })}
        min={PDF_SHAPE_MIN_STROKE}
        max={PDF_SHAPE_MAX_STROKE}
        value={width}
        onChange={setWidthDraft}
        onCommit={(value) => {
          setWidthDraft(null)
          prefs().setWidth(value)
        }}
      />
      <MobileSlider
        label={t('reader.chrome.ink.opacity')}
        valueText={`${Math.round((opacityDraft ?? opacity) * 100)}%`}
        min={0.05}
        max={1}
        value={opacity}
        onChange={setOpacityDraft}
        onCommit={(value) => {
          setOpacityDraft(null)
          prefs().setOpacity(value)
        }}
      />
    </>
  )
}

/** The Eraser's one option (the computer's): whole strokes or only the part it passes over. */
function EraserOptions() {
  const t = useT()
  const mode = usePhoneReaderChromeStore((s) => s.eraserMode)
  const setMode = usePhoneReaderChromeStore((s) => s.setEraserMode)
  return (
    <MobileChoiceGroup
      label={t('reader.phone.drawing.eraserMode')}
      value={mode}
      choices={[
        { value: 'stroke', label: t('reader.chrome.strip.strokeEraser'), hint: t('reader.chrome.strip.strokeEraserHint') },
        { value: 'partial', label: t('reader.chrome.strip.partialEraser'), hint: t('reader.chrome.strip.partialEraserHint') },
      ]}
      onChange={setMode}
    />
  )
}

/** The options sheet of a Draw tool (spec 020-3); null for a tool without options here. */
/**
 * Spec 020-4 (US4, FR-007d): the Typewriter tool's options are the defaults of NEW notes — the computer's
 * `pdfTypewriterPrefsStore` (remembered across books and restarts, reset by Reset App Settings). Notes already on the
 * page keep their own look.
 */
function TypewriterDefaultsOptions() {
  const style = usePdfTypewriterPrefsStore((s) => s.style)
  const align = usePdfTypewriterPrefsStore((s) => s.align)
  const setStyle = usePdfTypewriterPrefsStore((s) => s.setStyle)
  const setAlign = usePdfTypewriterPrefsStore((s) => s.setAlign)
  return <MobileTypewriterStyleControls target="defaults" values={{ style, mixed: NO_MIXED, align }} onStyle={setStyle} onAlign={setAlign} />
}
const NO_MIXED: ReadonlySet<keyof TypewriterTextStyle> = new Set()

export function DrawToolOptions({ tool }: { tool: PhoneToolId }): ReactNode {
  if (tool === 'typewriter') return <TypewriterDefaultsOptions />
  const body = tool === 'pen' ? <FreehandOptions /> : tool === 'eraser' ? <EraserOptions /> : tool === 'shape' ? <ShapeOptions /> : null
  return body ? <div className="flex flex-col gap-4 p-4">{body}</div> : null
}
