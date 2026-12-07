/**
 * Platform adapter `host`, Mobile WebView (spec 009 T041; contracts/platform-adapters.md). Chosen at build time by the
 * `.native` suffix, so this module is always the phone host. Width alone is never used: a phone in landscape can be
 * wider than 900 px.
 */
export type { AppFeature } from './host-types'
import type { AppFeature } from './host-types'

const MOBILE_UNAVAILABLE: ReadonlySet<AppFeature> = new Set<AppFeature>([
  'cloudSources',
  'urlImport',
  // Spec 022 (T044): 'audiobooks' is available — single-file audiobooks play through the native player. The Desktop-only
  // audio surfaces stay off: ZIP import, transcription, the mini player (and its shortcuts, `keyboardShortcuts`).
  'audiobookZipImport',
  'audiobookTranscription',
  'annotationTransfer',
  // Spec 020-7 FR-018f: 'storageSettings' is available — the phone's More → Storage lists its translation models.
  'notificationSettings',
  'keyboardShortcuts',
  'updates',
  'uiDensity',
  'fileSystemActions',
  'desktopChrome',
  'miniPlayer',
])

export function isMobileHost(): boolean {
  return true
}

export function isFeatureAvailable(feature: AppFeature): boolean {
  return !MOBILE_UNAVAILABLE.has(feature)
}
