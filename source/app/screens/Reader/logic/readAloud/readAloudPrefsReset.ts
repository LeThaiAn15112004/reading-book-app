/**
 * Settings → Advanced → Reset App Settings for Read Aloud (spec 020-6 T036), without importing the store (it pulls in
 * the speech engine): the phone's speed goes back to 1×. The computer's speed / volume key stays out of the reset, as
 * before (docs/implementation_plan/reset_app_settings.md lists it as out of scope).
 */

/** The phone's speed (`phoneReadAloudStore`). */
export const PHONE_READ_ALOUD_PREFS_KEY = 'readmate.phoneReadAloudPrefs.v1'

const listeners = new Set<() => void>()

/** The store's own default, applied in memory on reset. */
export function onReadAloudPrefsReset(listener: () => void): void {
  listeners.add(listener)
}

/** In-memory values first; false when the stored values could not be removed (the reset runner reports the group). */
export function resetReadAloudPrefsGroup(): boolean {
  for (const listener of listeners) listener()
  try {
    localStorage.removeItem(PHONE_READ_ALOUD_PREFS_KEY)
    return true
  } catch {
    return false
  }
}
