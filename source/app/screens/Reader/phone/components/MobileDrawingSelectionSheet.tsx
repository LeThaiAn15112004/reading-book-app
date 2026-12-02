import { shapeStrokeHex } from '@core'
import { useBackClose } from '../../../../hooks/app/useBackClose'
import { useT } from '../../../../i18n'
import type { DrawingSelection, SurfaceDrawing } from '../logic/readingSurface'
import { useSettledColor } from '../logic/useSettledColor'
import { StrokeLookControls } from './MobileDrawOptions'
import { MobileHexColorPicker } from './MobileHexColorPicker'
import { MobileReaderIcon } from './MobileReaderIcons'

/**
 * The panel of a selected stroke or shape (spec 020-3, clarification 4; layer `drawingSelection`): what the computer
 * lets you change on it — a stroke: style, colour, thickness, opacity, Delete (`PdfInkPanel`); a shape: colour (its
 * opacity kept) and Delete (the shape quick toolbar). Each change is ONE edit (one save, one undo step).
 *
 * Unlike `MobileSheet` it has no backdrop: the page above stays touchable, so the selected stroke / shape can still be
 * dragged (moved) or resized by its handles. Back or the ✕ deselects; so does a tap on blank page (the screen closes
 * the layer).
 */
export function MobileDrawingSelectionSheet({ drawing, selection }: { drawing: SurfaceDrawing; selection: DrawingSelection }) {
  const t = useT()
  useBackClose(true, drawing.clearSelection)
  const stroke = selection.kind === 'stroke' ? selection.stroke : null
  const title = stroke ? t('reader.chrome.ink.selectedStroke') : t('reader.phone.drawing.selectedShape')
  const shape = selection.kind === 'shape' ? selection.shape : null
  const [strokeColor, setStrokeColor] = useSettledColor(stroke?.colorHex ?? '#000000', (hex) => drawing.updateStroke({ colorHex: hex }))
  const [shapeColor, setShapeColor] = useSettledColor(shape ? shapeStrokeHex(shape.colorHex) : '#000000', drawing.recolourShape)

  return (
    <section
      role="dialog"
      aria-label={title}
      className="phone-reader-sheet fixed inset-x-0 bottom-0 z-[400] flex max-h-[45%] flex-col rounded-t-2xl border-t border-lib-border bg-lib-surface-strong text-lib-text shadow-2xl"
      style={{ paddingBottom: 'var(--app-safe-bottom, env(safe-area-inset-bottom))' }}
    >
      <header className="flex min-h-[52px] items-center gap-1 border-b border-lib-border pr-1 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-lib-text-strong">{title}</h2>
        <button
          type="button"
          onClick={drawing.deleteSelected}
          aria-label={stroke ? t('reader.chrome.ink.deleteStroke') : t('reader.phone.drawing.deleteShape')}
          className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--lib-danger,#dc2626)] active:bg-lib-hint"
        >
          <MobileReaderIcon name="delete" />
        </button>
        <button
          type="button"
          onClick={drawing.clearSelection}
          aria-label={t('reader.phone.sheet.close')}
          className="focus-ring flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-lib-muted active:bg-lib-hint"
        >
          <MobileReaderIcon name="close" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {stroke ? (
          <StrokeLookControls
            key={stroke.id}
            look={{ penStyle: stroke.penStyle, colorHex: strokeColor, width: stroke.width, opacity: stroke.opacity }}
            onStyle={(penStyle) => drawing.updateStroke({ penStyle })}
            onColor={setStrokeColor}
            onWidth={(width) => drawing.updateStroke({ width })}
            onOpacity={(opacity) => drawing.updateStroke({ opacity })}
          />
        ) : null}
        {shape ? (
          // A saved shape offers its colour and Delete, as on the computer (thickness / opacity are the next shape's).
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-bold tracking-wide text-lib-faint uppercase">{t('reader.chrome.ink.color')}</span>
            <MobileHexColorPicker key={shape.id} value={shapeColor} onChange={setShapeColor} />
          </div>
        ) : null}
      </div>
    </section>
  )
}
