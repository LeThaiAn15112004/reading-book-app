/** App features that the first Mobile release does not have. A feature not listed here is everywhere. */
export type AppFeature =
  /** Library → Cloud Sources (Google Drive, Dropbox, OneDrive). */
  | 'cloudSources'
  /** Import → From URL. */
  | 'urlImport'
  /** Audiobooks in general: import of audio files, the player, Library markers. */
  | 'audiobooks'
  /** Spec 022: Import → Audiobook ZIP and `.zip` in "Add file" (multi-track audiobooks; Desktop only). */
  | 'audiobookZipImport'
  /** Spec 022: the Transcribe entry and the Transcript tab of the audiobook player (Desktop only). */
  | 'audiobookTranscription'
  /** Import / export of annotation files. */
  | 'annotationTransfer'
  /** Settings → Storage (sizes, cache, models). */
  | 'storageSettings'
  /** Settings → Notifications (reminders, background, tray). */
  | 'notificationSettings'
  /** Settings → Keyboard Shortcuts. */
  | 'keyboardShortcuts'
  /** Settings → Advanced → Updates. */
  | 'updates'
  /** Settings → Appearance → UI Density (spec 014 FR-017: the phone uses fixed touch sizes). */
  | 'uiDensity'
  /** Show in folder, copy file path, locate file, signature checks: things about a file on a computer. */
  | 'fileSystemActions'
  /** Desktop's title bar and menu bar (window chrome). */
  | 'desktopChrome'
  /** Spec 018: audiobook mini player bar, floating window, tray entry and system media controls. */
  | 'miniPlayer'
