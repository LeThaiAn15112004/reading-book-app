/** Shared values of the phone's Typewriter controls (spec 020-4): sizes, flag / alignment buttons, the flag rule. */
import {
  TYPEWRITER_MAX_SIZE,
  TYPEWRITER_MIN_SIZE,
  type MessageKey,
  type TypewriterAlign,
  type TypewriterTextStyle,
} from '@core'
import type { TypewriterFormatValues } from '../../components/rightPanel/TypewriterFormatControls'
import type { MobileReaderIconName } from './MobileReaderIcons'

/** The computer's sizes are points on a nominal 612 pt page. */
export const TYPEWRITER_PAGE_PT = 612
/** The phone's size list (pt), kept within the computer's limits. */
export const TYPEWRITER_SIZES_PT: readonly number[] = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72].filter(
  (pt) => pt / TYPEWRITER_PAGE_PT >= TYPEWRITER_MIN_SIZE && pt / TYPEWRITER_PAGE_PT <= TYPEWRITER_MAX_SIZE,
)
export const ptOf = (size: number) => Math.round(size * TYPEWRITER_PAGE_PT * 10) / 10

export type TypewriterFlagKey = 'bold' | 'italic' | 'underline' | 'strike'

export const TYPEWRITER_FLAGS: readonly { key: TypewriterFlagKey; icon: MobileReaderIconName; label: MessageKey }[] = [
  { key: 'bold', icon: 'bold', label: 'reader.sidebar.typewriter.bold' },
  { key: 'italic', icon: 'italic', label: 'reader.sidebar.typewriter.italic' },
  { key: 'underline', icon: 'underlineText', label: 'reader.sidebar.typewriter.underline' },
  { key: 'strike', icon: 'strikeText', label: 'reader.sidebar.typewriter.strike' },
]

export const ALIGN_LABEL: Record<TypewriterAlign, MessageKey> = {
  left: 'reader.sidebar.typewriter.alignLeft',
  center: 'reader.sidebar.typewriter.alignCenter',
  right: 'reader.sidebar.typewriter.alignRight',
  justify: 'reader.sidebar.typewriter.alignJustify',
}
export const ALIGN_ICON: Record<TypewriterAlign, MobileReaderIconName> = {
  left: 'alignLeft',
  center: 'alignCenter',
  right: 'alignRight',
  justify: 'alignJustify',
}

/** What a flag button does, as the computer's buttons: a mixed selection turns it on, otherwise it flips. */
export function flagPatch(values: TypewriterFormatValues, key: TypewriterFlagKey): Partial<TypewriterTextStyle> {
  return { [key]: values.mixed.has(key) ? true : !values.style[key] }
}
