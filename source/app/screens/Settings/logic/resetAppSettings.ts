import type { MessageKey } from '@core'
import { isFeatureAvailable, type AppFeature } from '../../../platforms/host'
import { useShortcutsStore } from '../../../shortcuts/shortcutsStore'
import { useAppAppearanceStore } from '../../../theme/appAppearanceStore'
import { usePdfViewStore } from '../../Reader/logic/pdfView/pdfViewStore'
import { useLibraryBrowseStore } from '../../Library/logic/libraryBrowseStore'
import { usePdfInkPrefsStore } from '../../Reader/logic/pdfInk/pdfInkPrefsStore'
import { usePdfShapePrefsStore } from '../../Reader/logic/pdfShapes/pdfShapePrefsStore'
import { usePdfTypewriterPrefsStore } from '../../Reader/logic/pdfTypewriter/pdfTypewriterPrefsStore'
import { useBackgroundStore } from './backgroundStore'
import { useNotificationsStore } from './notificationsStore'
import { useListeningPrefsStore } from '../../AudioBook/logic/listeningPrefsStore'
import { resetReadAloudPrefsGroup } from '../../Reader/logic/readAloud/readAloudPrefsReset'

/**
 * One group of application-level preferences that Reset App Settings restores. Each group's store
 * owns its defaults and persistence; `reset` writes those defaults back (selectively — only that
 * group's own keys/fields) and returns false when the write failed. Groups owned by Main (Background &
 * System Tray) answer asynchronously over IPC.
 */
export type AppSettingsResetter = {
  id: string
  labelKey: MessageKey
  reset: () => boolean | Promise<boolean>
  /** The group exists only where this feature does (spec 008: the Mobile host has no Main-owned preferences). */
  feature?: AppFeature
}

/**
 * Everything Settings → Advanced → Reset App Settings restores. A new resettable group adds a line here.
 *
 * Never listed: books, book files, collections, annotations, reading progress, book metadata,
 * reading or search history, per-book reading settings (SQLite `books.reading_state_json`) and the
 * global reading defaults in `GlobalReadingPrefs` — only its `theme` follows Appearance, via
 * `AppAppearanceBridge`.
 */
export const APP_SETTINGS_RESETTERS: readonly AppSettingsResetter[] = [
  { id: 'appearance', labelKey: 'settings.advanced.groups.appearance', reset: () => useAppAppearanceStore.getState().reset() },
  { id: 'library', labelKey: 'settings.advanced.groups.library', reset: () => useLibraryBrowseStore.getState().reset() },
  { id: 'pdf-view', labelKey: 'settings.advanced.groups.pdfView', reset: () => usePdfViewStore.getState().reset() },
  { id: 'pdf-ink', labelKey: 'settings.advanced.groups.pdfInk', reset: () => usePdfInkPrefsStore.getState().reset() },
  { id: 'pdf-shape', labelKey: 'settings.advanced.groups.pdfShape', reset: () => usePdfShapePrefsStore.getState().reset() },
  {
    id: 'pdf-typewriter',
    labelKey: 'settings.advanced.groups.pdfTypewriter',
    reset: () => usePdfTypewriterPrefsStore.getState().reset(),
  },
  {
    id: 'notifications',
    labelKey: 'settings.advanced.groups.notifications',
    reset: () => useNotificationsStore.getState().reset(),
    feature: 'notificationSettings',
  },
  {
    id: 'background',
    labelKey: 'settings.advanced.groups.background',
    reset: () => useBackgroundStore.getState().reset(),
    feature: 'notificationSettings',
  },
  {
    id: 'audiobook-listening',
    labelKey: 'settings.advanced.groups.audiobook',
    reset: () => useListeningPrefsStore.getState().reset(),
    feature: 'audiobooks',
  },
  {
    // Spec 020-6: the phone's Read Aloud speed (the computer's speed / volume stay out of scope, as before).
    id: 'read-aloud',
    labelKey: 'settings.advanced.groups.readAloud',
    reset: resetReadAloudPrefsGroup,
  },
  {
    id: 'keyboard-shortcuts',
    labelKey: 'settings.advanced.groups.keyboard',
    reset: () => useShortcutsStore.getState().reset(),
    feature: 'keyboardShortcuts',
  },
]

/** The groups that exist on this platform: all of them in Electron. */
export function availableAppSettingsResetters(): readonly AppSettingsResetter[] {
  return APP_SETTINGS_RESETTERS.filter((r) => r.feature === undefined || isFeatureAvailable(r.feature))
}

export type ResetAppSettingsResult = {
  /** Groups whose defaults could not be saved (in-memory state is still reset where possible). */
  failed: readonly AppSettingsResetter[]
}

/**
 * Restore every application preference group to its defaults. Each group runs on its own so one
 * failure does not stop the rest. Stores update in place, so the UI reflects the defaults at once.
 */
export async function resetAppSettings(
  resetters: readonly AppSettingsResetter[] = availableAppSettingsResetters(),
): Promise<ResetAppSettingsResult> {
  const failed: AppSettingsResetter[] = []
  for (const resetter of resetters) {
    try {
      if (!(await resetter.reset())) failed.push(resetter)
    } catch {
      failed.push(resetter)
    }
  }
  return { failed }
}
