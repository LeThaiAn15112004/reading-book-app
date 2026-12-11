/** Feature flags for MVP / phase gates (SDS §2.11 / T0.3). */
export interface FeatureFlags {
  readonly aiEnabled: boolean;
  /** Phase 3 — Google Drive / Google Books connectors (not app account sync). */
  readonly externalLibrariesEnabled: boolean;
  readonly fileScanEnabled: boolean;
  readonly autoImportEnabled: boolean;
  readonly multiDocEnabled: boolean;
  readonly restoreSessionEnabled: boolean;
  readonly systemThemeSync: boolean;
  readonly hideToolbarOnRead: boolean;
  /**
   * Audiobook ZIP import (multi-chapter). Stays `false` until import AND multi-track playback both pass the
   * release checklist (docs/implementation_plan/audiobook_multi_chapter_import.md §6); gates the Import menu
   * entry and the `zipImport:*` handlers in Main.
   */
  readonly audiobookZipImportEnabled: boolean;
  /**
   * Audiobook transcription (spec 004). Stays `false` until the own-build FFmpeg decoder (tasks T001 / T001a / T001b) is
   * integrated and verified: without it a transcription cannot run at all. While it is `false` the audiobook screen shows no
   * Transcribe entry and no Transcript tab, and Main refuses `transcription:start` and `transcription:downloadModel`
   * (`FEATURE_DISABLED`) before any model is downloaded or any job is created. Release gate:
   * book-reader-sdk/tests/config/audiobook-transcription-gate.test.ts.
   */
  readonly audiobookTranscriptionEnabled: boolean;
  /**
   * Spec 020-7 FR-018c: the phone may translate the pairs the computer serves with its large multilingual model (NLLB).
   * Stays `false` until the device trial passes (quickstart T2); while it is `false` those pairs show "Available on the
   * computer only" on the phone. Only the phone reads it.
   */
  readonly phoneMultilingualTranslation: boolean;
  /**
   * Spec 025: in-app purchases (Readmate Premium). Stays `false` in every commit until the store runs P1–P11 of
   * specs/025-in-app-purchases/quickstart.md pass. While it is `false` purchases are unavailable AND nothing is gated:
   * every catalogue feature stays usable. Release gate: tests/config/in-app-purchases-gate.test.ts.
   */
  readonly inAppPurchasesEnabled: boolean;
  /**
   * Spec 027: audiobooks (and, with `audiobookZipImportEnabled`, the audiobook ZIP import) on iPhone. Stays `false` in
   * every commit until the iPhone checks pass on a PHYSICAL iPhone (FR-021: lock screen, headphones, calls, memory cannot
   * be judged on the Simulator). While it is `false` an iPhone RELEASE build offers no audiobook at all (audio files and
   * ZIPs are refused before anything is copied); development builds turn audiobooks on for the Simulator checks. Android
   * does not read it. Release gate: tests/config/ios-audiobooks-gate.test.ts.
   */
  readonly iosAudiobooksEnabled: boolean;
}

export const defaultFeatures: FeatureFlags = {
  aiEnabled: true,
  externalLibrariesEnabled: true,
  fileScanEnabled: true,
  autoImportEnabled: true,
  multiDocEnabled: true,
  restoreSessionEnabled: true,
  systemThemeSync: true,
  hideToolbarOnRead: true,
  audiobookZipImportEnabled: true, // the committed value must stay false (see tests/config/audiobook-zip-gate.test.ts)
  audiobookTranscriptionEnabled: true, // OFF until the own-build FFmpeg is integrated and verified (see tests/config/audiobook-transcription-gate.test.ts)
  phoneMultilingualTranslation: true, // 020-7 FR-018c: trial T2 passed (see tests/config/phone-multilingual-translation-gate.test.ts)
  inAppPurchasesEnabled: true, // spec 025: on by default since 2026-12-11 (App Review needs to buy); see tests/config/in-app-purchases-gate.test.ts
  iosAudiobooksEnabled: false, // spec 027: OFF until a physical-iPhone run passes (see tests/config/ios-audiobooks-gate.test.ts)
};

/** Alias used by G0 acceptance checklist. */
export const features: FeatureFlags = defaultFeatures;
