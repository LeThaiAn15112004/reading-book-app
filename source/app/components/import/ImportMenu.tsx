import { useEffect, useId, useRef, useState } from 'react'
import { features } from '@core/config'
import { useT } from '../../i18n'
import { useZipImportStore, zipJobShortLabel } from '../../hooks/library'
import { isFeatureAvailable } from '../../platforms/host'
import { SpinnerIcon } from './SpinnerIcon'
import { useAdBlocker } from '../../hooks/app/useAdBlocker'

export type ImportMenuProps = {
  onFromDevice: () => void
  onFromUrl: () => void
  /** md = top bar; lg = empty-state CTA cluster */
  size?: 'md' | 'lg'
}

/** Matches Tailwind `sm` — below this, collapse to Import dropdown. */
const WIDE_MQ = '(min-width: 640px)'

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
 * UX-IMP entry — responsive:
 * - wide (≥640px): separate Add file + Import URL
 * - narrow: single Import control + dropdown
 */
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

export function ImportMenu({
  onFromDevice,
  onFromUrl,
  size = 'md',
}: ImportMenuProps) {
  const t = useT()
  const zip = useZipEntry()
  const isLg = size === 'lg'
  const iconClass = isLg ? 'size-5' : 'size-4'

  const primaryClass = isLg
    ? 'inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl border-none bg-lib-accent px-7 text-[15px] font-semibold text-lib-on-accent shadow-[0_6px_20px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'
    : 'inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-2 rounded-lg border-none bg-lib-accent px-4 text-[13px] font-semibold text-lib-on-accent shadow-[0_4px_14px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'

  const secondaryClass = isLg
    ? 'inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl border border-lib-border bg-transparent px-7 text-[15px] font-semibold text-lib-text-strong transition-colors hover:border-lib-accent hover:bg-lib-accent-soft'
    : 'inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-lib-border bg-transparent px-4 text-[13px] font-semibold text-lib-text-strong transition-colors hover:border-lib-accent hover:bg-lib-accent-soft'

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
    <div className="inline-flex shrink-0" aria-label={t('import.menu.importDocuments')}>
      {/* Narrow viewport — Import dropdown */}
      <div className="sm:hidden">
        <ImportDropdown
          onFromDevice={onFromDevice}
          onFromUrl={onFromUrl}
          size={size}
        />
      </div>

      {/* Wide viewport — two buttons */}
      <div
        className={`hidden sm:inline-flex items-center ${isLg ? 'flex-wrap justify-center gap-3' : 'gap-2'}`}
        role="group"
        aria-label={t('import.menu.importDocuments')}
      >
        <button
          type="button"
          className={primaryClass}
          aria-label={t('import.menu.addFileAria')}
          onClick={onFromDevice}
        >
          <PlusIcon className={iconClass} />
          <span>{t('import.menu.addFile')}</span>
        </button>
        <button
          type="button"
          className={secondaryClass}
          aria-label={t('import.menu.importUrlAria')}
          onClick={onFromUrl}
        >
          <LinkIcon className={iconClass} />
          <span>{t('import.menu.importUrl')}</span>
        </button>
        {zipImportOffered ? (
          <button
            type="button"
            className={secondaryClass}
            aria-label={
              zip.inspecting
                ? t('import.menu.zip.readingAria')
                : zip.running
                  ? t('import.menu.zip.runningAria', { progress: zip.label })
                  : t('import.menu.zip.idleAria')
            }
            aria-busy={zip.running}
            title={
              zip.inspecting
                ? t('import.menu.zip.readingTitle')
                : zip.running
                  ? t('import.menu.zip.runningTitle')
                  : undefined
            }
            onClick={zip.onClick}
          >
            {zip.running ? <SpinnerIcon className={`${iconClass} text-lib-accent`} /> : <ZipIcon className={iconClass} />}
            <span>{zip.text}</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}

function ImportDropdown({
  onFromDevice,
  onFromUrl,
  size,
}: {
  onFromDevice: () => void
  onFromUrl: () => void
  size: 'md' | 'lg'
}) {
  const t = useT()
  const zip = useZipEntry()
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const isLg = size === 'lg'
  // Spec 023: the open menu hides the phone banner (it is not in the back-close stack).
  useAdBlocker(open)

  useEffect(() => {
    if (!open) return

    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
      }
    }

    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // Close menu when viewport expands past the narrow breakpoint.
  useEffect(() => {
    const mq = window.matchMedia(WIDE_MQ)
    function onChange(e: MediaQueryListEvent) {
      if (e.matches) setOpen(false)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  function choose(action: () => void) {
    setOpen(false)
    action()
  }

  const triggerClass = isLg
    ? 'inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl border-none bg-lib-accent px-7 text-[15px] font-semibold text-lib-on-accent shadow-[0_6px_20px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'
    : 'inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-2 rounded-lg border-none bg-lib-accent px-4 text-[13px] font-semibold text-lib-on-accent shadow-[0_4px_14px_var(--lib-accent-ring)] transition-colors hover:bg-lib-accent-hover'

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        className={triggerClass}
        aria-label={t('import.menu.import')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        {zip.running ? <SpinnerIcon className={isLg ? 'size-5' : 'size-4'} /> : <PlusIcon className={isLg ? 'size-5' : 'size-4'} />}
        <span>{t('import.menu.import')}</span>
        <ChevronIcon className={isLg ? 'size-4' : 'size-3.5'} />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t('import.menu.importOptions')}
          className="absolute top-[calc(100%+6px)] right-0 z-[100] flex w-[210px] flex-col gap-1 rounded-lg border border-lib-border bg-lib-surface-strong p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.35)] backdrop-blur-md"
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-3 py-2.5 text-left text-[13px] text-lib-text transition-colors hover:bg-white/5 hover:text-lib-text-strong [&_svg]:text-lib-muted hover:[&_svg]:text-lib-accent"
            onClick={() => choose(onFromDevice)}
          >
            <DeviceIcon className="size-4" />
            <span>{t('import.menu.addFile')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-3 py-2.5 text-left text-[13px] text-lib-text transition-colors hover:bg-white/5 hover:text-lib-text-strong [&_svg]:text-lib-muted hover:[&_svg]:text-lib-accent"
            onClick={() => choose(onFromUrl)}
          >
            <LinkIcon className="size-4" />
            <span>{t('import.menu.importUrl')}</span>
          </button>
          {zipImportOffered ? (
            <button
              type="button"
              role="menuitem"
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-3 py-2.5 text-left text-[13px] text-lib-text transition-colors hover:bg-white/5 hover:text-lib-text-strong [&_svg]:text-lib-muted hover:[&_svg]:text-lib-accent"
              aria-busy={zip.running}
              onClick={() => choose(zip.onClick)}
            >
              {zip.running ? <SpinnerIcon className="size-4 !text-lib-accent" /> : <ZipIcon className="size-4" />}
              <span>{zip.text}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
