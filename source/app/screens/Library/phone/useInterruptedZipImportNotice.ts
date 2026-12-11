/**
 * Spec 026 (FR-012, clarification 2026-12-10 Q1): an audiobook ZIP import runs only while the app is open; one the
 * system stopped is cleaned up by the start-up sweep (the bridge counts it). The phone Library reports it ONCE, with
 * "Import again" (opens the ZIP picker: the app's copy of the archive is gone). Nothing happens on Desktop (0).
 */
import { useEffect } from 'react'
import { features } from '@core/config'
import { zipImportApi } from '../../../bridge/zipImport'
import { useAppToastStore } from '../../../hooks/app/appToastStore'
import { useZipImportStore } from '../../../hooks/library/zipImportStore'

const NOTICE_MS = 10_000

export function useInterruptedZipImportNotice(): void {
  useEffect(() => {
    if (!features.audiobookZipImportEnabled) return
    void zipImportApi
      .interruptedImports()
      .catch(() => 0)
      .then((count) => {
        // No unmount guard: the count is taken once, and the toast store is global (a StrictMode re-run must not lose it).
        if (count <= 0) return
        useAppToastStore.getState().show('import.zip.interrupted', undefined, {
          durationMs: NOTICE_MS,
          action: { labelKey: 'import.zip.importAgain', run: () => void useZipImportStore.getState().start() },
        })
      })
  }, [])
}
