import type { SaveOutcome } from '../../../../components/errors'
import { useTypewriterEditorStore } from '../pdfTypewriter/typewriterEditorStore'
import { useTxtDocumentStore } from '../txtDocument/txtDocumentStore'
import { flushRegisteredSession } from './sessionFlushRegistry'

/**
 * Spec 024 FR-016: when the Reader fails, save what can be saved before the error page says whether the latest change
 * was saved — the reading session (position) and a TXT document's pending edits. A typewriter note still being typed
 * is committed only by its editor, which is gone: if it holds text, it is reported as not saved.
 */
export async function flushReaderBeforeError(): Promise<SaveOutcome> {
  await flushRegisteredSession()
  let saved = true
  const txt = useTxtDocumentStore.getState()
  if (txt.bookId !== undefined) saved = (await txt.flush()) && saved
  const typing = useTypewriterEditorStore.getState().session
  if (typing && typing.text.length > 0) saved = false
  return saved ? 'saved' : 'notSaved'
}
