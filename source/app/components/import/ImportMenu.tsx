import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { ExternalLibraryProvider } from '@core'
import { features } from '@core/config'
import { useT } from '../../i18n'
import { useZipImportStore, zipJobShortLabel } from '../../hooks/library'
import { isFeatureAvailable } from '../../platforms/host'
import { SpinnerIcon } from './SpinnerIcon'
import { useAdBlocker } from '../../hooks/app/useAdBlocker'
import { useIsOnline } from '../../hooks/app/connectivityStore'
import { cloudProviderUnavailableLabel, useCloudProviderAvailability } from '../../hooks/app/cloudProviderAvailabilityStore'

export type ImportMenuProps = {
  onFromDevice: () => void
  onFromUrl: () => void
  /** Spec 021 (FR-003): open that provider's Cloud Sources panel (the same path as the Cloud Sources menu). */
  onFromCloud?: (provider: ExternalLibraryProvider) => void
  /** md = top bar; lg = empty-state CTA cluster */
  size?: 'md' | 'lg'
}

/** Product names are not translated. */
const CLOUD_ENTRIES: readonly { provider: ExternalLibraryProvider; name: string }[] = [
  { provider: 'google_drive', name: 'Google Drive' },
  { provider: 'dropbox', name: 'Dropbox' },
  { provider: 'onedrive', name: 'OneDrive' },
]

/** Spec 022: the Audiobook ZIP entry needs both the build switch and the host (Desktop only). */
const zipImportOffered = features.audiobookZipImportEnabled && isFeatureAvailable('audiobookZipImport')

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2.5}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
    </svg>
  )
}

function LinkIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244"
      />
    </svg>
  )
}

function ZipIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
      />
    </svg>
  )
}

function DeviceIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25m18 0A2.25 2.25 0 0 0 18.75 3H5.25A2.25 2.25 0 0 0 3 5.25m18 0V12a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 12V5.25"
      />
    </svg>
  )
}

/** Spec 021: the "needs an internet connection" mark (an icon besides the text, never colour only). */
function NoConnectionIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.17-2.83M19 13a10 10 0 0 0-2.4-1.73M2 9.5a15 15 0 0 1 4.2-2.73M22 9.5A15 15 0 0 0 10.7 5.06M12 20h.01"
      />
    </svg>
  )
}

function CloudIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.25 15a4.5 4.5 0 0 0 4.5 4.5H18a3.75 3.75 0 0 0 1.332-7.257 3 3 0 0 0-3.758-3.848 5.25 5.25 0 0 0-10.233 2.33A4.502 4.502 0 0 0 2.25 15Z"
      />
    </svg>
  )
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2.5}
      stroke="currentColor"
      className={className}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m19.5 8.25-7.5 7.5-7.5-7.5"
      />
    </svg>
  )
}

/**
 * The "Audiobook ZIP" entry: while an import runs in the background it shows a spinner and the count, and a click opens or
 * hides the progress panel (a second ZIP cannot be started meanwhile); otherwise a click starts a new import.
 */
function useZipEntry() {
  const t = useT()
  const job = useZipImportStore((s) => s.job)
  const inspecting = useZipImportStore((s) => s.phase === 'inspecting')
  const running = job?.status === 'running'
  const busy = running || inspecting
  // Reading the archive and importing it are both "working": a spinner, and a click opens / hides the small progress card.
  const label = running && job ? zipJobShortLabel(t, job) : inspecting ? t('import.menu.zip.readingShort') : ''
  const onClick = () => {
    const state = useZipImportStore.getState()
    if (busy) state.setPanelOpen(!state.panelOpen)
    else void state.start()
  }
  const text = inspecting
    ? t('import.menu.zip.reading')
    : busy
      ? t('import.menu.zip.importing', { progress: label })
      : t('import.menu.zip.label')
  return { running: busy, inspecting, label, text, onClick }
}

/**
 * UX-IMP entry (spec 021 FR-003, research R9): ONE "Import" button with a dropdown at every width and both sizes —
 * Add file, From URL, Audiobook ZIP (when offered), then the cloud providers. Offline, From URL stays usable with a
 * "needs an internet connection" mark (the job waits), each cloud entry stays visible but cannot be chosen, and Add
 * file / ZIP are unchanged. The Mobile host keeps its single "Add file" button.
 */
export function ImportMenu({ onFromDevice, onFromUrl, onFromCloud, size = 'md' }: ImportMenuProps) {
  const t = useT()
  const isLg = size === 'lg'
  const iconClass = isLg ? 'size-5' : 'size-4'

  const primaryClass = isLg
    ? 'focus-ring inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl border-none bg-lib-accent px-7 text-[15px] font-semibold text-lib-on-accent shadow-[0_6px_20px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'
    : 'focus-ring inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-2 rounded-lg border-none bg-lib-accent px-4 text-[13px] font-semibold text-lib-on-accent shadow-[0_4px_14px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'

  // Mobile host (spec 008, T068; spec 022): no URL or audiobook ZIP import, so "Add file" (which also takes audio files
  // once audiobooks are on) is the only entry.
  if (!isFeatureAvailable('urlImport') && !zipImportOffered) {
    return (
      <button type="button" className={primaryClass} aria-label={t('import.menu.addFileAria')} onClick={onFromDevice}>
        <PlusIcon className={iconClass} />
        <span>{t('import.menu.addFile')}</span>
      </button>
    )
  }

  return (
    <ImportDropdown
      onFromDevice={onFromDevice}
      onFromUrl={onFromUrl}
      onFromCloud={onFromCloud}
      triggerClass={primaryClass}
      size={size}
    />
  )
}

const ITEM_CLASS =
  'focus-ring flex w-full cursor-pointer items-start gap-2.5 rounded-md border-none bg-transparent px-3 py-2.5 text-left text-[13px] text-lib-text transition-colors hover:bg-white/5 hover:text-lib-text-strong focus-visible:bg-white/5 [&_svg]:mt-px [&_svg]:shrink-0 [&_svg]:text-lib-muted hover:[&_svg]:text-lib-accent aria-disabled:cursor-default aria-disabled:text-lib-muted aria-disabled:hover:bg-transparent aria-disabled:hover:text-lib-muted aria-disabled:hover:[&_svg]:text-lib-muted'

function ImportDropdown({
  onFromDevice,
  onFromUrl,
  onFromCloud,
  triggerClass,
  size,
}: {
  onFromDevice: () => void
  onFromUrl: () => void
  onFromCloud?: (provider: ExternalLibraryProvider) => void
  triggerClass: string
  size: 'md' | 'lg'
}) {
  const t = useT()
  const zip = useZipEntry()
  const online = useIsOnline()
  const availability = useCloudProviderAvailability()
  const menuId = useId()
  const urlDetailId = useId()
  const cloudDetailId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const isLg = size === 'lg'
  const urlOffered = isFeatureAvailable('urlImport')
  const cloudOffered = urlOffered && onFromCloud !== undefined
  // Spec 023: the open menu hides the phone banner (it is not in the back-close stack).
  useAdBlocker(open)

  const items = (): HTMLElement[] =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])

  const close = (returnFocus: boolean): void => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    // Focus the first entry when the menu opens (keyboard and pointer alike).
    items()[0]?.focus()

    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => window.removeEventListener('mousedown', onPointerDown)
  }, [open])

  function onMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      list[(at + step + list.length) % list.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close(true)
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  function choose(action: () => void) {
    close(true)
    action()
  }

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        className={triggerClass}
        aria-label={t('import.menu.import')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {zip.running ? <SpinnerIcon className={isLg ? 'size-5' : 'size-4'} /> : <PlusIcon className={isLg ? 'size-5' : 'size-4'} />}
        <span>{t('import.menu.import')}</span>
        <ChevronIcon className={isLg ? 'size-4' : 'size-3.5'} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t('import.menu.importOptions')}
          onKeyDown={onMenuKeyDown}
          className={`absolute top-[calc(100%+6px)] z-[100] flex w-[290px] flex-col gap-1 rounded-lg border border-lib-border bg-lib-surface-strong p-1.5 text-left shadow-[0_12px_32px_rgba(0,0,0,0.35)] backdrop-blur-md ${isLg ? 'left-1/2 -translate-x-1/2' : 'right-0'}`}
        >
          <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={() => choose(onFromDevice)}>
            <DeviceIcon className="size-4" />
            <span>{t('import.menu.addFile')}</span>
          </button>
          {urlOffered ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={ITEM_CLASS}
              aria-describedby={online ? undefined : urlDetailId}
              onClick={() => choose(onFromUrl)}
            >
              <LinkIcon className="size-4" />
              <span className="flex min-w-0 flex-col">
                <span>{t('import.menu.importUrl')}</span>
                {online ? null : (
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-lib-muted">
                    <NoConnectionIcon className="size-3.5" />
                    {t('network.url.markLabel')}
                  </span>
                )}
              </span>
              {online ? null : (
                <span id={urlDetailId} className="sr-only">
                  {t('network.url.markDetail')}
                </span>
              )}
            </button>
          ) : null}
          {zipImportOffered ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={ITEM_CLASS}
              aria-busy={zip.running}
              onClick={() => choose(zip.onClick)}
            >
              {zip.running ? <SpinnerIcon className="size-4 !text-lib-accent" /> : <ZipIcon className="size-4" />}
              <span>{zip.text}</span>
            </button>
          ) : null}
          {cloudOffered ? (
            <>
              <div role="separator" className="mx-1 my-0.5 h-px bg-lib-border-soft" />
              {online ? null : (
                <span id={cloudDetailId} className="sr-only">
                  {t('network.cloud.entryDetail')}
                </span>
              )}
              {CLOUD_ENTRIES.map((entry) => {
                const unavailable = cloudProviderUnavailableLabel(t, availability[entry.provider])
                const note = unavailable ?? (online ? null : t('network.cloud.entryLabel', { provider: entry.name }))
                const blocked = note !== null
                return (
                  <button
                    key={entry.provider}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={ITEM_CLASS}
                    aria-disabled={blocked || undefined}
                    aria-describedby={!online && unavailable === null ? cloudDetailId : undefined}
                    onClick={() => {
                      if (blocked) return
                      choose(() => onFromCloud?.(entry.provider))
                    }}
                  >
                    <CloudIcon className="size-4" />
                    <span className="flex min-w-0 flex-col">
                      <span>{entry.name}</span>
                      {note ? (
                        <span className="mt-0.5 inline-flex items-start gap-1 text-[11px] font-medium text-lib-muted">
                          {unavailable === null ? <NoConnectionIcon className="size-3.5" /> : null}
                          <span>{note}</span>
                        </span>
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
