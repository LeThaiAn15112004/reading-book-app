import { create } from 'zustand'

/** The bottom sheets of the phone player (`contracts/phone-audiobook-ui.md`). Sleep and Notes join with US2 / US3. */
export type PhoneAudioSheet = 'chapters' | 'speed' | 'options' | 'sleep' | 'notes'

type PhoneAudioSheetState = {
  /** The one open sheet, or `null`. Only one sheet is open at a time. */
  open: PhoneAudioSheet | null
  show: (sheet: PhoneAudioSheet) => void
  close: () => void
}

/**
 * Spec 022 (T041): which phone player sheet is open — UI state only. The listening session lives in `audioPlayerStore`,
 * which must not know about phone sheets; component state would be lost when the lazy route re-renders, and the Note
 * menu (a shared store) must be able to tell that the Notes sheet is the layer under it. Reason recorded in
 * `specs/022-mobile-audiobooks/contracts/phone-audiobook-ui.md` ("Mobile-only state").
 */
export const usePhoneAudioSheetStore = create<PhoneAudioSheetState>((set) => ({
  open: null,
  show: (sheet) => set({ open: sheet }),
  close: () => set({ open: null }),
}))
