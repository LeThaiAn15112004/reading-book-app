import { useId, useState } from 'react'
import { useIsOnline } from '../../../../hooks/app/connectivityStore'
import { useImportQueueStore } from '../../../../hooks/library/importQueueStore'
import { progressPercent as jobPercent } from '@core'
import type { Translator } from '@core'
import { TransText, useFormat, useT } from '../../../../i18n'
import {
  getProviderDisplayName,
  type ExternalCatalogEntry,
  type ExternalLibraryInfo,
  type ExternalLibraryProvider,
} from '@core'
import type { LibraryBook } from '@core'

const FORMAT_LABELS: Record<string, string> = {
  epub: 'EPUB',
  pdf: 'PDF',
  mobi: 'MOBI',
  azw3: 'AZW3',
  fb2: 'FB2',
  cbz: 'CBZ',
  txt: 'TXT',
  md: 'Markdown',
  docx: 'DOCX',
  doc: 'DOC',
}

const GOOGLE_DRIVE_FORMATS = ['epub', 'pdf', 'mobi', 'azw3', 'fb2', 'txt', 'md'] as const
const DROPBOX_FORMATS = ['epub', 'pdf', 'txt', 'md'] as const
const ONEDRIVE_FORMATS = [
  'epub',
  'pdf',
  'txt',
  'mobi',
  'md',
  'docx',
  'doc',
  'azw3',
  'fb2',
  'cbz',
] as const

const PROVIDER_FORMATS: Record<ExternalLibraryProvider, readonly string[]> = {
  google_drive: GOOGLE_DRIVE_FORMATS,
  dropbox: DROPBOX_FORMATS,
  onedrive: ONEDRIVE_FORMATS,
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

/**
 * Determinate ring inside the "Downloading…" button — the filled arc always
 * reflects the real bytes-received/total ratio (0% while the total isn't
 * known yet). No spinning/indeterminate animation.
 */
function DownloadRing({ percent, className }: { percent: number | null; className?: string }) {
  const size = 14
  const strokeWidth = 2
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const isIndeterminate = percent == null || !Number.isFinite(percent)
  const clamped = Math.min(100, Math.max(0, percent ?? 0))
  const dashOffset = circumference * (1 - clamped / 100)
  const svgClassName = [className, isIndeterminate ? 'animate-spin' : null]
    .filter(Boolean)
    .join(' ')

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={svgClassName} aria-hidden>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.25}
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={isIndeterminate ? `${circumference * 0.35} ${circumference}` : circumference}
        strokeDashoffset={isIndeterminate ? 0 : dashOffset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={isIndeterminate ? undefined : { transition: 'stroke-dashoffset 150ms ease-out' }}
      />
    </svg>
  )
}

function CheckIcon({ className }: { className?: string }) {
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
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  )
}

function statusLabel(t: Translator, status: ExternalLibraryInfo['status']): string {
  switch (status) {
    case 'linked':
      return t('library.cloud.status.linked')
    case 'syncing':
      return t('library.cloud.status.syncing')
    case 'error':
      return t('library.cloud.status.error')
    case 'disabled':
      return t('library.cloud.status.disabled')
    case 'unlinked':
    default:
      return t('library.cloud.status.unlinked')
  }
}

function statusPillClass(status: ExternalLibraryInfo['status']): string {
  if (status === 'linked') return 'bg-lib-accent-soft text-lib-accent'
  if (status === 'error') return 'bg-red-500/10 text-red-400'
  return 'bg-lib-chip text-lib-muted'
}

export type CloudSourcesHubProps = {
  /** Which provider this dedicated screen manages — set by the Cloud Sources dropdown. */
  provider: ExternalLibraryProvider
  info: ExternalLibraryInfo
  entries: ExternalCatalogEntry[]
  folderPath: string
  onFolderPathChange: (value: string) => void
  isConnecting: boolean
  isSyncing: boolean
  onConnect: () => void
  onDisconnect: () => void
  onSync: () => void
  /** Spec 021: queues the file (the import queue downloads it, online or once back online). */
  onDownload: (entry: ExternalCatalogEntry) => void
  /** Local library, used to tell which catalog entries are already downloaded. */
  books: LibraryBook[]
  onOpenBook: (bookId: string) => void
}

/** Spec 021: the "needs an internet connection" mark (an icon besides the text, never colour only). */
function NoConnectionIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.17-2.83M19 13a10 10 0 0 0-2.4-1.73M2 9.5a15 15 0 0 1 4.2-2.73M22 9.5A15 15 0 0 0 10.7 5.06M12 20h.01" />
    </svg>
  )
}

/** Dedicated per-provider Cloud Sources screen — connect, point at a folder, lazily download. */
export function CloudSourcesHub({
  provider,
  info,
  entries,
  folderPath,
  onFolderPathChange,
  isConnecting,
  isSyncing,
  onConnect,
  onDisconnect,
  onSync,
  onDownload,
  books,
  onOpenBook,
}: CloudSourcesHubProps) {
  const t = useT()
  const format = useFormat()
  const [searchQuery, setSearchQuery] = useState('')
  const [formatFilter, setFormatFilter] = useState('all')
  const downloadedByExternalId = new Map<string, string>(
    books
      .filter((b) => b.sourceProvider && b.externalId)
      .map((b) => [`${b.sourceProvider}:${b.externalId}`, b.id]),
  )
  const isLinked = info.status === 'linked'
  // Spec 021 (research R5): this provider's files waiting / downloading in the import queue, by file id.
  const queueJobs = useImportQueueStore((s) => s.queue.jobs)
  const queuedByExternalId = new Map(
    queueJobs.flatMap((job) =>
      (job.state === 'waiting' || job.state === 'running') && job.source.kind === 'cloud' && job.source.provider === provider
        ? [[job.source.externalId, job] as const]
        : [],
    ),
  )
  // Spec 021 (FR-003 / FR-009): offline, a linked account stays linked; Link and Sync now wait for the connection; a
  // list already on screen stays (marked as possibly out of date). Lists are never restored from storage.
  const online = useIsOnline()
  const offlineReasonId = useId()
  const providerName = getProviderDisplayName(provider)
  const providerFormats = PROVIDER_FORMATS[provider]
  const visibleEntries = entries.filter((entry) => {
    const format = entry.formatHint?.replace(/^\./, '').toLowerCase() ?? ''
    if (!providerFormats.includes(format)) {
      return false
    }
    if (formatFilter !== 'all' && format !== formatFilter) {
      return false
    }
    return entry.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
  })

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      role="region"
      aria-label={t('library.cloud.region', { provider: providerName })}
    >
      <header className="app-titlebar flex h-16 shrink-0 items-center justify-between gap-4 border-b border-lib-border-soft bg-lib-topbar pl-7 pr-7 backdrop-blur-sm">
        <div className="min-w-0">
          <h1 className="m-0 truncate text-[22px] leading-tight font-semibold tracking-tight text-lib-text-strong">
            {providerName}
          </h1>
          <p className="m-0 mt-0.5 text-[13px] text-lib-muted">
            {t('library.cloud.subtitle')}
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-x-hidden overflow-y-auto px-7 py-7">
        <div className="mx-auto w-full max-w-[900px] rounded-xl border border-lib-border-soft bg-lib-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg bg-lib-chip text-lib-muted">
                <CloudIcon className="size-5" />
              </div>
              <div>
                <h2 className="m-0 text-[15px] font-semibold text-lib-text-strong">
                  {providerName}
                </h2>
                <span
                  className={`mt-1 inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase ${statusPillClass(info.status)}`}
                >
                  {statusLabel(t, info.status)}
                </span>
                {info.lastError ? (
                  <p className="m-0 mt-1 text-[11px] text-red-400">{info.lastError}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              className={
                isLinked
                  ? 'inline-flex h-9 cursor-pointer items-center rounded-lg border border-lib-border bg-transparent px-3.5 text-[13px] font-semibold text-lib-muted transition-colors hover:bg-white/5 hover:text-lib-text-strong disabled:cursor-not-allowed disabled:opacity-60'
                  : 'inline-flex h-9 cursor-pointer items-center rounded-lg border-none bg-lib-accent px-3.5 text-[13px] font-semibold text-lib-on-accent transition-colors hover:bg-lib-accent-hover disabled:cursor-not-allowed disabled:opacity-60'
              }
              disabled={isConnecting}
              aria-disabled={!isLinked && !online ? true : undefined}
              aria-describedby={!isLinked && !online ? offlineReasonId : undefined}
              onClick={() => {
                if (isLinked) onDisconnect()
                else if (online) onConnect()
              }}
            >
              {isConnecting
                ? t('library.cloud.connecting')
                : isLinked
                  ? t('library.cloud.disconnect')
                  : t('library.cloud.connect')}
            </button>
          </div>

          {online ? null : (
            <div role="status" className="mt-4 flex flex-col gap-1 rounded-lg border border-lib-border-soft bg-lib-chip/40 px-3 py-2.5">
              <p className="m-0 inline-flex items-start gap-1.5 text-[12px] leading-relaxed text-lib-text">
                <NoConnectionIcon className="mt-0.5 size-3.5 shrink-0 text-lib-muted" />
                <span>
                  {isLinked && entries.length > 0
                    ? t('network.cloud.panel.staleList')
                    : isLinked
                      ? t('network.cloud.panel.offlineList', { provider: providerName })
                      : t('network.cloud.panel.linkDisabledLabel')}
                </span>
              </p>
              <p id={offlineReasonId} className="m-0 text-[11px] text-lib-muted">
                {isLinked ? t('network.cloud.panel.linkDisabledLabel') : t('network.cloud.panel.linkDisabledDetail')}
              </p>
              <p className="m-0 text-[11px] text-lib-muted">{t('network.cloud.panel.reassuranceShort')}</p>
            </div>
          )}

          {isLinked ? (
            <div className="mt-4 border-t border-lib-border-soft pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-[12px] text-lib-muted">
                  <span className="shrink-0">{t('library.cloud.folder')}</span>
                  <input
                    type="text"
                    value={folderPath}
                    onChange={(e) => onFolderPathChange(e.target.value)}
                    placeholder={
                      provider === 'google_drive' ? t('library.cloud.folderPlaceholderDrive') : '/Ebooks'
                    }
                    className="h-8 min-w-0 flex-1 rounded-md border border-lib-border bg-lib-bg-deep px-2.5 text-[12px] text-lib-text-strong outline-none focus:border-lib-accent-ring"
                  />
                </label>
                <button
                  type="button"
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-md border border-lib-border bg-transparent px-3 text-[12px] font-semibold text-lib-text-strong transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSyncing}
                  aria-disabled={online ? undefined : true}
                  aria-describedby={online ? undefined : offlineReasonId}
                  onClick={() => {
                    if (online) onSync()
                  }}
                >
                  {isSyncing ? t('library.cloud.status.syncing') : t('library.cloud.syncNow')}
                </button>
              </div>
              {provider === 'google_drive' ? (
                <p className="m-0 mt-1.5 text-[11px] text-lib-faint">
                  <TransText
                    k="library.cloud.driveFolderHint"
                    slots={{ b: (text) => <strong>{text}</strong>, code: (text) => <code>{text}</code> }}
                  />
                </p>
              ) : null}
            </div>
          ) : null}

          {isLinked ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <label className="min-w-[180px] flex-1">
                <span className="sr-only">{t('library.cloud.searchFiles', { provider: providerName })}</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('library.cloud.searchPlaceholder')}
                  className="h-9 w-full rounded-md border border-lib-border bg-lib-bg-deep px-3 text-[12px] text-lib-text-strong outline-none placeholder:text-lib-faint focus:border-lib-accent-ring"
                />
              </label>
              <label className="flex min-w-[150px] items-center">
                <span className="sr-only">{t('library.cloud.filterFormat', { provider: providerName })}</span>
                <select
                  value={formatFilter}
                  onChange={(e) => setFormatFilter(e.target.value)}
                  className="h-9 w-full rounded-md border border-lib-border bg-lib-bg-deep px-2.5 text-[12px] text-lib-text-strong outline-none focus:border-lib-accent-ring"
                >
                  <option value="all">{t('library.cloud.allFormats')}</option>
                  {providerFormats.map((value) => (
                    <option key={value} value={value}>
                      {value === 'txt' ? t('library.cloud.plainText') : (FORMAT_LABELS[value] ?? value.toUpperCase())}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          {isLinked && visibleEntries.length > 0 ? (
            <div className="mt-3 max-h-[min(55vh,520px)] overflow-y-auto pr-1">
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {visibleEntries.map((entry) => {
                const key = `${entry.sourceProvider}:${entry.externalId}`
                const downloadedBookId = downloadedByExternalId.get(key)
                const size =
                  entry.fileSizeBytes != null && entry.fileSizeBytes >= 0 ? format.bytes(entry.fileSizeBytes) : undefined
                const queued = queuedByExternalId.get(entry.externalId) ?? null
                const isDownloading = queued?.state === 'running'
                const progressPercent = queued && isDownloading ? jobPercent(queued) : null
                const receivedLabel =
                  queued && isDownloading && queued.progress ? format.bytes(queued.progress.done) : undefined
                return (
                  <li
                    key={entry.externalId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-lib-border-soft bg-lib-bg-deep/40 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[13px] font-medium text-lib-text-strong">
                        {entry.title}
                      </p>
                      <p className="m-0 truncate text-[11px] text-lib-faint">
                        {[entry.formatHint?.toUpperCase(), size].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {downloadedBookId ? (
                      <button
                        type="button"
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border-none bg-lib-accent-soft px-2.5 text-[11px] font-semibold text-lib-accent"
                        onClick={() => onOpenBook(downloadedBookId)}
                      >
                        <CheckIcon className="size-3.5" />
                        {t('library.cloud.read')}
                      </button>
                    ) : (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-lib-border bg-transparent px-2.5 text-[11px] font-semibold text-lib-muted transition-colors hover:bg-white/5 hover:text-lib-text-strong disabled:cursor-not-allowed disabled:opacity-60"
                          disabled={queued !== null}
                          onClick={() => onDownload(entry)}
                        >
                          {isDownloading ? (
                            <>
                              <DownloadRing percent={progressPercent} />
                              {receivedLabel
                                ? t('library.cloud.downloadingBytes', { received: receivedLabel })
                                : t('library.cloud.downloading')}
                            </>
                          ) : queued ? (
                            t('import.queue.placeholder.waiting')
                          ) : (
                            <>
                              <CloudIcon className="size-3.5" />
                              {t('library.cloud.download')}
                            </>
                          )}
                        </button>
                        {queued ? (
                          <button
                            type="button"
                            className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-md border-none bg-transparent px-2 text-[11px] font-semibold text-lib-faint transition-colors hover:bg-white/5 hover:text-lib-text-strong"
                            aria-label={t('library.cloud.cancelDownloadAria', { title: entry.title })}
                            onClick={() => useImportQueueStore.getState().cancel(queued.id)}
                          >
                            {t('common.actions.cancel')}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </li>
                )
              })}
              </ul>
            </div>
          ) : null}

          {isLinked && visibleEntries.length === 0 ? (
            <p className="m-0 mt-3 text-[12px] text-lib-faint">
              {entries.length === 0
                ? t('library.cloud.noFilesSynced')
                : t('library.cloud.noFilesMatch')}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
