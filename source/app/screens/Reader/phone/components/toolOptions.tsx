import { isDrawTool, isMarkTool, type PhoneToolId } from '@core'
import type { ReactNode } from 'react'
import { useT } from '../../../../i18n'
import type { ReadingSurface } from '../logic/readingSurface'
import { DrawToolOptions } from './MobileDrawOptions'
import { MobileHexColorPicker } from './MobileHexColorPicker'

/**
 * What a tool's options sheet shows (spec 020-1 FR-003c / FR-003d). The Mark text tools: their colour — the format's ONE
 * current mark colour, shared with the selection bar. Draw tools: their own options (spec 020-3). Every other tool:
 * nothing yet; its sub-feature adds a case here.
 */
export function ToolOptions({ tool, surface }: { tool: PhoneToolId; surface: ReadingSurface }): ReactNode {
  const t = useT()
  if (isMarkTool(tool)) {
    return (
      <div className="flex flex-col gap-2 p-4">
        <span className="text-[12px] font-bold tracking-wide text-lib-faint uppercase">{t('reader.phone.tools.colour')}</span>
        <MobileHexColorPicker value={surface.lastColorHex} onChange={surface.setMarkColor} />
      </div>
    )
  }
  // Spec 020-3: Freehand (style + its look), Shapes (kind + look), the Eraser (Stroke / Partial).
  if (isDrawTool(tool)) return <DrawToolOptions tool={tool} />
  return null
}
