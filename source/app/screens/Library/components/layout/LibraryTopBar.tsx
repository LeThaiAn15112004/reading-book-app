import type { ExternalLibraryProvider } from '@core'
import { ImportMenu } from '../../../../components/import'
import { useT } from '../../../../i18n'
import { isFeatureAvailable } from '../../../../platforms/host'
import { useAnnotationTransferStore } from '../../../Reader/logic/annotationTransferStore'
import { LibrarySearchBox } from './LibrarySearchBox'

type LibraryTopBarProps = {
  searchQuery: string
  onSearchChange: (value: string) => void
  /** Recent queries for the search dropdown ([] when search history is off). */
  recentSearches: readonly string[]
  onCommitSearch: (query: string) => void
  onRemoveRecentSearch: (query: string) => void
  onFromDevice: () => void
  onFromUrl: () => void
  /** Spec 021: a cloud entry of the Import dropdown opens that provider's Cloud Sources panel. */
  onFromCloud?: (provider: ExternalLibraryProvider) => void
}

/** SCR-01 top bar: search (with recent searches) + UX-IMP entry (Add file / Import URL). */
export function LibraryTopBar({
  searchQuery,
  onSearchChange,
  recentSearches,
  onCommitSearch,
  onRemoveRecentSearch,
  onFromDevice,
  onFromUrl,
  onFromCloud,
}: LibraryTopBarProps) {
  const t = useT()
  return (
    <header className="app-titlebar relative z-[35] flex h-16 shrink-0 items-center gap-2 border-b border-lib-border-soft bg-lib-topbar px-4 backdrop-blur-sm sm:gap-3 sm:pl-7">
      <LibrarySearchBox
        value={searchQuery}
        onChange={onSearchChange}
        recentSearches={recentSearches}
        onCommit={onCommitSearch}
        onRemoveRecent={onRemoveRecentSearch}
      />

      <ImportMenu
        size="md"
        onFromDevice={onFromDevice}
        onFromUrl={onFromUrl}
        onFromCloud={onFromCloud}
      />

      {/* Library-level annotation import: the file decides which book it belongs to (specs/006-annotation-import-export). */}
      {isFeatureAvailable('annotationTransfer') ? (
        <button
          type="button"
          className="hidden h-[38px] shrink-0 cursor-pointer items-center rounded-lg border border-lib-border bg-transparent px-3 text-[13px] font-medium text-lib-muted transition-colors hover:border-lib-accent hover:text-lib-text-strong md:inline-flex"
          title={t('library.topBar.importAnnotationsTitle')}
          onClick={() => void useAnnotationTransferStore.getState().startImport()}
        >
          {t('library.topBar.importAnnotations')}
        </button>
      ) : null}
    </header>
  )
}
