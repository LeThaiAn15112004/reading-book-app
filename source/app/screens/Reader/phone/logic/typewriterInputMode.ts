/**
 * How the phone types a Typewriter note (spec 020-4, parent FR-023, research R2), picked by the keyboard trial
 * (`/spike/typewriter` in a development build, quickstart.md T1 / T2):
 *
 * - `inPlace`: the computer's model-authoritative editor on the page (`PdfTypewriterEditor`), kept only once Gboard and
 *   Samsung Keyboard gave exactly the typed text in the trial (SC-401);
 * - `field`: the IME-proof fallback — a real text field above the keyboard (`MobileTypewriterTextField`); the box on
 *   the page shows the result live and formatting acts on the field's selection.
 *
 * `field` until the trial has passed in place (see "Trial result" in `specs/020-phone-reader-tools/020-4-typewriter/spec.md`).
 */
export type TypewriterInputMode = 'inPlace' | 'field'

export const TYPEWRITER_INPUT_MODE: TypewriterInputMode = 'field'
