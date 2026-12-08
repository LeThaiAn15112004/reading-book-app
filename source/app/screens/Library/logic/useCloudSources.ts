import { useCallback, useState } from 'react'
import { useLinkedLibraries } from '../../../hooks/app/index.js'
import { useImportQueueStore } from '../../../hooks/library/importQueueStore'
import {
  getProviderDisplayName,
  isNetworkFailureError,
  type ExternalCatalogEntry,
  type ExternalLibraryProvider,
} from '@core'
import type { UiText } from '../../../i18n'
import { cloudApi, connectivityApi } from '../../../bridge'
import { getIsOnline } from '../../../hooks/app/connectivityStore'

/**
 * Google Drive is scoped by folder ID, not a path — default to empty (whole
 * Drive) so we never send a bogus query. Dropbox/OneDrive use real paths.
 */
const DEFAULT_FOLDER_PATH: Record<ExternalLibraryProvider, string> = {
  google_drive: '',
  dropbox: '/Ebooks',
  onedrive: '/Ebooks',
}

export type CloudToastVariant = 'success' | 'error' | 'info'

/** Optional one-click follow-up on a toast (Open / Retry / Connect). */
export type CloudToastAction = { label: UiText; run: () => void }

export type UseCloudSourcesOptions = {
  showToast: (message: UiText, variant: CloudToastVariant, action?: CloudToastAction) => void
}

/**
 * Cloud Sources tab controller: connect/disconnect, folder-scoped sync. Spec 021 (research R5): a file is downloaded
 * through the import queue (`addCloud`) — it waits while offline, survives a relaunch, and the queue card shows its
 * progress, Cancel and result (incl. "already in your library").
 */
export function useCloudSources(options: UseCloudSourcesOptions) {
  const { providers, isLoading, link, unlink, pullCatalog } = useLinkedLibraries()
  const [folderPaths, setFolderPaths] = useState<
    Record<ExternalLibraryProvider, string>
  >({ ...DEFAULT_FOLDER_PATH })
  const [catalogs, setCatalogs] = useState<
    Partial<Record<ExternalLibraryProvider, ExternalCatalogEntry[]>>
  >({})
  const [connectingProvider, setConnectingProvider] =
    useState<ExternalLibraryProvider | null>(null)
  const [syncingProvider, setSyncingProvider] =
    useState<ExternalLibraryProvider | null>(null)

  function setFolderPath(provider: ExternalLibraryProvider, value: string) {
    setFolderPaths((prev) => ({ ...prev, [provider]: value }))
  }

  const connect = useCallback(
    async (provider: ExternalLibraryProvider) => {
      setConnectingProvider(provider)
      try {
        const result = await cloudApi.connect(provider)
        if (!result.ok) {
          options.showToast(
            result.errorMessage ?? {
              key: 'library.toast.cloudConnectFailed',
              params: { provider: getProviderDisplayName(provider) },
            },
            'error',
          )
          return
        }
        const token = await cloudApi.getAccessToken(provider)
        await link(provider, {
          apiKey: token ?? undefined,
          folderPath: folderPaths[provider],
        })
        options.showToast({ key: 'library.toast.cloudConnected' }, 'success')
      } catch (err) {
        options.showToast(
          err instanceof Error ? err.message : { key: 'library.toast.cloudConnectFailedShort' },
          'error',
        )
      } finally {
        setConnectingProvider(null)
      }
    },
    [link, folderPaths, options],
  )

  const disconnect = useCallback(
    async (provider: ExternalLibraryProvider) => {
      await cloudApi.disconnect(provider)
      await unlink(provider)
      setCatalogs((prev) => ({ ...prev, [provider]: undefined }))
    },
    [unlink],
  )

  /**
   * "Sync now" (spec 021 FR-009): lists the files with a fresh token WITHOUT re-linking (re-linking re-tested the
   * account and turned it into an error when offline). Offline it does nothing — the panel says why. A dead connection
   * keeps the list on screen and is reported to Main, whose reachability check decides (FR-005): nothing reachable →
   * the app shows itself offline (no toast here); the internet works → this provider is not answering, said in a toast.
   */
  const sync = useCallback(
    async (provider: ExternalLibraryProvider) => {
      if (!getIsOnline()) return
      setSyncingProvider(provider)
      try {
        const token = await cloudApi.getAccessToken(provider)
        const entries = await pullCatalog(provider, undefined, {
          apiKey: token ?? undefined,
          folderPath: folderPaths[provider],
        })
        setCatalogs((prev) => ({ ...prev, [provider]: entries }))
      } catch (err) {
        if (isNetworkFailureError(err)) {
          const kind = err.failure.kind
          if (kind === 'cancelled') return
          if (kind === 'refused') {
            options.showToast({ key: 'library.toast.cloudSyncFailed' }, 'error')
            return
          }
          const report = await connectivityApi.reportFailure(kind).catch(() => null)
          if (report?.verdict === 'offline') return
          options.showToast(
            report?.verdict === 'server_unreachable'
              ? { key: 'network.cloud.panel.serverUnreachable', params: { provider: getProviderDisplayName(provider) } }
              : { key: 'library.toast.cloudSyncFailed' },
            'error',
          )
          return
        }
        console.error(`[Cloud Sources] Sync now failed for ${provider}:`, err)
        options.showToast(
          err instanceof Error ? err.message : { key: 'library.toast.cloudSyncFailed' },
          'error',
        )
      } finally {
        setSyncingProvider(null)
      }
    },
    [pullCatalog, folderPaths, options],
  )

  /** Spec 021 (Story 2 sc. 1): online or offline, the file joins the import queue. */
  const download = useCallback(
    (provider: ExternalLibraryProvider, entry: ExternalCatalogEntry): void => {
      useImportQueueStore.getState().addCloud(provider, {
        externalId: entry.externalId,
        title: entry.title,
        formatHint: entry.formatHint,
        downloadUrl: entry.downloadUrl,
        fileSizeBytes: entry.fileSizeBytes,
      })
      options.showToast({ key: 'network.cloud.queuedShort', params: { title: entry.title } }, 'info')
    },
    [options],
  )

  return {
    providers,
    isLoading,
    folderPaths,
    setFolderPath,
    catalogs,
    connectingProvider,
    syncingProvider,
    connect,
    disconnect,
    sync,
    download,
  }
}
