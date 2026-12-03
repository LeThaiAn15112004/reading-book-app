import { diffTextEdit, editText, normalizeTypewriterText } from '@core'
import type { TypewriterSession } from '../../logic/pdfTypewriter/typewriterEditorStore'

/**
 * One `input` of the field → ONE model edit of the session (spec 020-4, research R2): the common prefix / suffix of the
 * session's text and the field's new value gives the change, applied with the core `editText` and the session's
 * pending style (the text typed at a caret takes `typingStyle`, as on the page). Null when nothing changed.
 */
export function fieldInputEdit(
  session: Pick<TypewriterSession, 'text' | 'doc' | 'pending'>,
  value: string,
  selection: { start: number; end: number },
): { text: string; doc: TypewriterSession['doc']; selection: { start: number; end: number }; truncated: boolean } | null {
  const change = diffTextEdit(session.text, normalizeTypewriterText(value))
  if (!change) return null
  const result = editText(session.doc, session.text, { ...change, pending: session.pending ?? undefined })
  const clamp = (n: number) => Math.max(0, Math.min(n, result.text.length))
  // A truncated / normalized insert leaves the caret at its end.
  const exact = result.text === value
  const caret = change.start + (result.text.length - (session.text.length - (change.end - change.start)))
  const next = exact ? { start: clamp(selection.start), end: clamp(selection.end) } : { start: clamp(caret), end: clamp(caret) }
  return { text: result.text, doc: result.doc, selection: next, truncated: result.truncated }
}
