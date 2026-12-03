import { useMemo } from 'react'
import { TypewriterLines } from '../../../../components/reader/renderers/pdf/PdfTypewriterLayer'
import { layoutNote, noteHeightFraction } from '../../../../components/reader/renderers/pdf/typewriterBox'
import type { TypewriterSession } from '../../logic/pdfTypewriter/typewriterEditorStore'

/**
 * The note being typed, painted on its page while the text is typed in the field (spec 020-4, the input-mode fallback of
 * research R2): the same layout as a saved note (the computer's `layoutNote` / `TypewriterLines`), growing with its text,
 * with the editing outline. Rendered by the renderer's `renderTypewriterEditor` slot inside the page's Typewriter layer
 * (fonts are ready there). Takes no pointer events: a press on the page commits the note, as on the computer.
 */
export function MobileTypewriterDraft({ session, heightRatio }: { session: TypewriterSession; heightRatio: number }) {
  const layout = useMemo(() => layoutNote(session.doc, session.text, session.box.width), [session.doc, session.text, session.box.width])
  const height = Math.max(session.box.height, noteHeightFraction(layout, heightRatio))
  const { box } = session
  return (
    <div
      data-tw-draft=""
      aria-hidden
      style={{
        position: 'absolute',
        left: `${box.x * 100}%`,
        top: `${box.y * 100}%`,
        width: `${box.width * 100}%`,
        height: `${height * 100}%`,
        outline: '1.5px dashed #1E88E5',
        outlineOffset: 2,
        background: 'rgba(30, 136, 229, 0.06)',
        pointerEvents: 'none',
      }}
    >
      <TypewriterLines layout={layout} />
    </div>
  )
}
