import { longPressAction, rowTapAction, toolsForFormat, type PhoneToolId, type ToolListing } from '@core'
import { useT } from '../../../../i18n'
import { withLongPress } from '../../../../platforms/longPress'
import { usePhoneReaderChromeStore } from '../logic/phoneReaderChromeStore'
import type { ReadingSurface } from '../logic/readingSurface'
import { MobileReaderIcon } from './MobileReaderIcons'
import { MobileSheet } from './MobileSheet'
import { GROUP_LABEL, TOOL_LABEL, toolIcon } from './phoneToolMeta'

/**
 * The Tools panel (spec 020-1, FR-001 / FR-002 / FR-003c): the tools of the open book's format the phone ships, grouped
 * like the computer's toolbar; an empty group is left out. A tap picks a tool (the panel closes at once); a long-press
 * picks it AND opens its options (when it has some). A tool that cannot run now is listed with its reason: with a fix,
 * a tap asks to fix it; without one, a tap does nothing.
 */
export function MobileToolsSheet({
  surface,
  onFix,
  onClose,
}: {
  surface: ReadingSurface
  /** An unavailable tool with a fix was tapped: open the "Fix it" dialog for it. */
  onFix: (tool: PhoneToolId) => void
  onClose: () => void
}) {
  const t = useT()
  const activeTool = usePhoneReaderChromeStore((s) => s.activeTool)
  const pickTool = usePhoneReaderChromeStore((s) => s.pickTool)
  const groups = toolsForFormat(surface.format, surface.tools.availability)

  return (
    <MobileSheet title={t('reader.phone.tools.title')} onClose={onClose}>
      <div className="flex flex-col gap-1 pb-3">
        {groups.map(({ group, tools }) => (
          <section key={group} aria-labelledby={`phone-tools-${group}`}>
            <h3 id={`phone-tools-${group}`} className="m-0 px-4 pt-3 pb-1 text-[12px] font-bold tracking-wide text-lib-faint uppercase">
              {t(GROUP_LABEL[group])}
            </h3>
            <div role="radiogroup" aria-labelledby={`phone-tools-${group}`} className="flex flex-col">
              {tools.map((listing) => (
                <ToolRow
                  key={listing.def.id}
                  listing={listing}
                  active={activeTool === listing.def.id}
                  onPick={(withOptions) => pickTool(listing.def.id, withOptions)}
                  onFix={() => onFix(listing.def.id)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </MobileSheet>
  )
}

function ToolRow({
  listing,
  active,
  onPick,
  onFix,
}: {
  listing: ToolListing
  active: boolean
  onPick: (withOptions: boolean) => void
  onFix: () => void
}) {
  const t = useT()
  const { def, availability } = listing
  const tap = rowTapAction(availability)
  const ready = tap === 'pick'
  const reason = availability.status === 'unavailable' ? t(availability.reasonKey, availability.reasonParams) : null

  const onClick = () => {
    if (tap === 'pick') onPick(false)
    else if (tap === 'fix') onFix()
  }
  const longPress = withLongPress<HTMLButtonElement>((event) => {
    event.preventDefault()
    const action = longPressAction('row', def.id, availability)
    if (action === 'pick' || action === 'pick-with-options') onPick(action === 'pick-with-options')
  })

  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-disabled={tap === 'none' ? true : undefined}
      onClick={onClick}
      {...longPress}
      className={`focus-ring flex min-h-[52px] w-full items-center gap-3 border-b border-lib-border/60 px-4 py-2 text-left active:bg-lib-hint ${
        active ? 'bg-lib-hint' : ''
      } ${ready ? 'text-lib-text-strong' : 'text-lib-muted'}`}
      style={{ WebkitTouchCallout: 'none' }}
    >
      <span
        aria-hidden
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-lib-accent text-lib-on-accent' : 'bg-lib-hint'}`}
      >
        <MobileReaderIcon name={toolIcon(def.id)} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-semibold">{t(TOOL_LABEL[def.id])}</span>
        {reason ? <span className="text-[12px] leading-snug text-lib-muted">{reason}</span> : null}
      </span>
      {active ? <MobileReaderIcon name="check" size={20} className="shrink-0 text-lib-accent" /> : null}
    </button>
  )
}
