import { useT } from '../../../../i18n'
import { useTypewriterEditorStore } from '../../logic/pdfTypewriter/typewriterEditorStore'
import { typewriterFormatValues } from '../../logic/pdfTypewriter/typewriterFormatValues'
import type { SurfaceTypewriter } from '../logic/readingSurface'
import { useSettledColor } from '../logic/useSettledColor'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { MobileSheet } from './MobileSheet'
import { MobileTypewriterSizeChoices, MobileTypewriterStyleControls } from './MobileTypewriterStyleControls'

/** The sheets the format row opens while a note is typed (spec 020-4, FR-007c): Colour, Size and "Aa". */
export type TypewriterSessionSheet = 'colour' | 'size' | 'more'

/**
 * One of the format row's sheets, acting on the open session exactly as the row does: the selected range, else the text
 * typed next, else the empty box (the computer's rule, `typewriterEditorStore.formatStyle`). The session and its
 * selection stay in the store while the sheet has the screen; the caller refocuses the note when it closes.
 */
export function MobileTypewriterSessionSheet({
  sheet,
  typewriter,
  onClose,
}: {
  sheet: TypewriterSessionSheet
  typewriter: SurfaceTypewriter
  onClose: () => void
}) {
  const t = useT()
  const session = useTypewriterEditorStore((s) => s.session)
  const formatStyle = useTypewriterEditorStore((s) => s.formatStyle)
  const formatAlign = useTypewriterEditorStore((s) => s.formatAlign)
  const values = session ? typewriterFormatValues(session.doc, session.text, session.selection, session.pending) : null
  // The picker reports every drag step: the session gets ONE change once it settles (one typing-undo step).
  const [color, setColor] = useSettledColor(values?.style.color ?? '#000000', (hex) => formatStyle({ color: hex.toUpperCase() }))
  if (!session || !values) return null
  const range = session.selection.start !== session.selection.end
  const hint = range
    ? t('reader.sidebar.typewriter.selectedText')
    : session.text.length === 0
      ? t('reader.sidebar.typewriter.wholeBox')
      : t('reader.sidebar.typewriter.nextTyped')

  const title = sheet === 'colour' ? t('reader.phone.typewriter.colour') : sheet === 'size' ? t('reader.phone.typewriter.size') : t('reader.phone.typewriter.more')
  return (
    <MobileSheet title={title} onClose={onClose} dim={false} maxHeight={sheet === 'more' ? '70%' : '55%'}>
      {sheet === 'colour' ? (
        <div className="flex flex-col gap-3 p-4">
          <p className="m-0 text-[13px] text-lib-muted">{hint}</p>
          <MobileHexColorPicker value={color} onChange={setColor} />
        </div>
      ) : sheet === 'size' ? (
        <div className="flex flex-col gap-3 p-4">
          <p className="m-0 text-[13px] text-lib-muted">{hint}</p>
          <MobileTypewriterSizeChoices
            values={values}
            onSize={(size) => {
              typewriter.formatSessionSize(size)
              onClose()
            }}
          />
        </div>
      ) : (
        <MobileTypewriterStyleControls
          target="session"
          hint={hint}
          values={values}
          onStyle={(patch) => {
            if (patch.size !== undefined) typewriter.formatSessionSize(patch.size)
            else formatStyle(patch)
          }}
          onAlign={formatAlign}
        />
      )}
    </MobileSheet>
  )
}
