/**
 * Copies plain text to the system clipboard; resolves `true` when it was copied.
 *
 * The async Clipboard API is tried first. On the phone it often refuses: the Android WebView grants no
 * `clipboard-write` permission, and in Expo Go the page is not a secure context (`secure-context-shims.ts` installs a
 * `writeText` that always rejects). The fallback is the older `execCommand('copy')` on a hidden, read-only textarea,
 * which the WebView honours inside a tap (no keyboard opens: the field is read-only).
 *
 * Call it from the tap's own handler: both paths need the user's gesture.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Refused: fall through to the textarea copy.
  }
  return copyWithTextarea(text)
}

function copyWithTextarea(text: string): boolean {
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.setAttribute('aria-hidden', 'true')
  // Off-screen but laid out (a `display: none` field cannot be selected); 16px keeps iOS from zooming.
  field.style.cssText = 'position:fixed;top:0;left:-9999px;width:1px;height:1px;opacity:0;font-size:16px;'
  document.body.appendChild(field)
  const active = document.activeElement as HTMLElement | null
  try {
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    active?.focus?.({ preventScroll: true })
  }
}
