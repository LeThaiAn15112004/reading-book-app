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
  // audio surfaces stay off: transcription, the mini player (and its shortcuts, `keyboardShortcuts`). Spec 026: ZIP import
  // is available (still behind `features.audiobookZipImportEnabled`); a build without the native extractor answers
  // NOT_AVAILABLE_ON_PLATFORM from the bridge.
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

/**
 * Spec 027 (contracts/phone-platform-availability.md): audiobooks and the audiobook ZIP import depend on WHICH phone
 * this is — always on Android, only where switched on on iPhone (`features.iosAudiobooksEnabled` or a development
 * build). The bridge sets them at the host handshake, before the shared UI is shown; the defaults are Android's.
 */
const phoneFeatures: Record<'audiobooks' | 'audiobookZipImport', boolean> = { audiobooks: true, audiobookZipImport: true }

export function setPhonePlatformFeatures(next: { platform: 'android' | 'ios'; audiobooks: boolean; audiobookZipImport: boolean }): void {
  phoneFeatures.audiobooks = next.audiobooks
  phoneFeatures.audiobookZipImport = next.audiobooks && next.audiobookZipImport
}

export function isFeatureAvailable(feature: AppFeature): boolean {
  if (feature === 'audiobooks' || feature === 'audiobookZipImport') return phoneFeatures[feature]
  return !MOBILE_UNAVAILABLE.has(feature)
}
