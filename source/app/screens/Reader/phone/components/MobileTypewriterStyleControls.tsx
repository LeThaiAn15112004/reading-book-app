import { useId, useState, type ReactNode } from 'react'
import {
  TYPEWRITER_ALIGNS,
  familyHasItalic,
  typewriterFamilies,
  type TypewriterAlign,
  type TypewriterFamilyId,
  type TypewriterTextStyle,
} from '@core'
import { TransText, useT } from '../../../../i18n'
import type { TypewriterFormatValues } from '../../components/rightPanel/TypewriterFormatControls'
import { useSettledColor } from '../logic/useSettledColor'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { MobileReaderIcon } from './MobileReaderIcons'
import { ALIGN_ICON, ALIGN_LABEL, TYPEWRITER_FLAGS, TYPEWRITER_PAGE_PT, TYPEWRITER_SIZES_PT, flagPatch, ptOf } from './typewriterStyleMeta'

const sectionLabel = 'text-[12px] font-bold tracking-wide text-lib-faint uppercase'
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className={sectionLabel}>{label}</span>
      {children}
    </div>
  )
}

/** The size list (pt) as finger-sized choices; the current size is checked (none while it is mixed). */
export function MobileTypewriterSizeChoices({ values, onSize }: { values: TypewriterFormatValues; onSize: (size: number) => void }) {
  const t = useT()
  const current = values.mixed.has('size') ? null : ptOf(values.style.size)
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-lib-hint p-1" role="radiogroup" aria-label={t('reader.sidebar.typewriter.fontSize')}>
      {TYPEWRITER_SIZES_PT.map((pt) => (
        <button
          key={pt}
          type="button"
          role="radio"
          aria-checked={current === pt}
          onPointerDown={keepFocus}
          onClick={() => onSize(pt / TYPEWRITER_PAGE_PT)}
          className={`focus-ring min-h-[44px] min-w-[52px] flex-1 rounded-lg px-2 text-[14px] font-semibold ${current === pt ? 'bg-lib-surface text-lib-text-strong' : 'text-lib-muted'}`}
        >
          {t('reader.phone.typewriter.sizePt', { size: pt })}
        </button>
      ))}
    </div>
  )
}

/**
 * The phone's full set of Typewriter style controls (spec 020-4, FR-007a / FR-007b / FR-009b; research R4): font family
 * (the computer's list; italic disabled for a family without an italic face, with the computer's reason), size, colour
 * with HEX, bold / italic / underline / strikethrough and paragraph alignment. Pure view, as the computer's
 * `TypewriterFormatControls`: the caller passes the values of its target and applies the change to it —
 *
 * - `session`: the text being typed ("Aa" sheet: the selected range, else the next typed text, else the empty box);
 * - `note`: a selected note's whole box (Properties: one history step per change);
 * - `defaults`: the defaults of new notes (the Typewriter tool's options).
 */
export function MobileTypewriterStyleControls({
  values,
  onStyle,
  onAlign,
  target,
  hint,
}: {
  values: TypewriterFormatValues
  onStyle: (patch: Partial<TypewriterTextStyle>) => void
  onAlign: (align: TypewriterAlign) => void
  target: 'session' | 'note' | 'defaults'
  /** The line saying what the controls change; the target's default line when absent. */
  hint?: ReactNode
}) {
  const t = useT()
  const familyId = useId()
  const { style, mixed, align } = values
  const italicOk = familyHasItalic(style.family)
  const [color, setColor] = useSettledColor(style.color, (hex) => onStyle({ color: hex.toUpperCase() }))
  const [familyOpen, setFamilyOpen] = useState(false)

  const defaultHint =
    target === 'defaults' ? (
      <TransText k="reader.sidebar.typewriter.defaults" slots={{ b: (text) => <span className="font-semibold text-lib-text-strong">{text}</span> }} />
    ) : target === 'note' ? (
      t('reader.sidebar.typewriter.wholeBox')
    ) : null

  return (
    <div className="flex flex-col gap-4 p-4" data-tw-style-controls={target}>
      {hint ?? defaultHint ? <p className="m-0 text-[13px] text-lib-muted">{hint ?? defaultHint}</p> : null}

      <Section label={t('reader.sidebar.typewriter.fontFamily')}>
        <button
          type="button"
          id={familyId}
          aria-expanded={familyOpen}
          onPointerDown={keepFocus}
          onClick={() => setFamilyOpen((open) => !open)}
          className="focus-ring flex min-h-[48px] items-center justify-between rounded-xl border border-lib-border px-3 text-left text-[15px] text-lib-text-strong"
        >
          <span>{mixed.has('family') ? t('reader.sidebar.typewriter.mixed') : (typewriterFamilies.find((f) => f.id === style.family)?.label ?? style.family)}</span>
          <MobileReaderIcon name="next" size={18} className={familyOpen ? '-rotate-90' : 'rotate-90'} />
        </button>
        {familyOpen ? (
          <div role="radiogroup" aria-labelledby={familyId} className="flex flex-col overflow-hidden rounded-xl border border-lib-border">
            {typewriterFamilies.map((family) => {
              const checked = !mixed.has('family') && family.id === style.family
              return (
                <button
                  key={family.id}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onPointerDown={keepFocus}
                  onClick={() => {
                    onStyle({ family: family.id as TypewriterFamilyId })
                    setFamilyOpen(false)
                  }}
                  className={`focus-ring flex min-h-[48px] items-center justify-between border-b border-lib-border/60 px-3 text-left text-[15px] last:border-b-0 ${checked ? 'bg-lib-hint font-semibold text-lib-text-strong' : 'text-lib-text'}`}
                >
                  <span>{family.label}</span>
                  {checked ? <MobileReaderIcon name="check" size={18} /> : null}
                </button>
              )
            })}
          </div>
        ) : null}
      </Section>

      <Section label={t('reader.sidebar.typewriter.fontSize')}>
        <MobileTypewriterSizeChoices values={values} onSize={(size) => onStyle({ size })} />
      </Section>

      <Section label={t('reader.sidebar.typewriter.textColour')}>
        {mixed.has('color') ? <span className="text-[13px] text-lib-muted">{t('reader.sidebar.typewriter.mixed')}</span> : null}
        <MobileHexColorPicker value={color} onChange={setColor} />
      </Section>

      <Section label={t('reader.sidebar.typewriter.format')}>
        <div className="flex gap-1 rounded-xl bg-lib-hint p-1" role="group" aria-label={t('reader.sidebar.typewriter.format')}>
          {TYPEWRITER_FLAGS.map((flag) => {
            const disabled = flag.key === 'italic' && !italicOk
            const isMixed = mixed.has(flag.key)
            const on = style[flag.key] && !isMixed
            return (
              <button
                key={flag.key}
                type="button"
                aria-label={t(flag.label)}
                aria-pressed={isMixed ? 'mixed' : on}
                disabled={disabled}
                title={disabled ? t('reader.sidebar.typewriter.noItalic') : undefined}
                onPointerDown={keepFocus}
                onClick={() => onStyle(flagPatch(values, flag.key))}
                className={`focus-ring flex min-h-[48px] flex-1 items-center justify-center rounded-lg disabled:opacity-35 ${on ? 'bg-lib-surface text-lib-text-strong' : 'text-lib-muted'} ${isMixed ? 'outline outline-1 outline-dashed outline-lib-border' : ''}`}
              >
                <MobileReaderIcon name={flag.icon} size={20} />
              </button>
            )
          })}
        </div>
        {!italicOk ? <span className="text-[12px] text-lib-muted">{t('reader.sidebar.typewriter.noItalic')}</span> : null}
      </Section>

      <Section label={t('reader.phone.typewriter.alignNext', { align: align === 'mixed' ? t('reader.sidebar.typewriter.mixed') : t(ALIGN_LABEL[align]) })}>
        <div className="flex gap-1 rounded-xl bg-lib-hint p-1" role="radiogroup" aria-label={t('reader.phone.typewriter.alignment')}>
          {TYPEWRITER_ALIGNS.map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={align === a}
              aria-label={t(ALIGN_LABEL[a])}
              onPointerDown={keepFocus}
              onClick={() => onAlign(a)}
              className={`focus-ring flex min-h-[48px] flex-1 items-center justify-center rounded-lg ${align === a ? 'bg-lib-surface text-lib-text-strong' : 'text-lib-muted'}`}
            >
              <MobileReaderIcon name={ALIGN_ICON[a]} size={20} />
            </button>
          ))}
        </div>
      </Section>
    </div>
  )
}
