/**
 * Spec 024 FR-003 / FR-004 / FR-005: which actions an error page / inline box offers, in order (the first is primary).
 */
export type ErrorAction = 'retry' | 'back' | 'library' | 'reopenBook' | 'restart'
export type ErrorSize = 'inline' | 'page'

export type ErrorAdviceInput = {
  size: ErrorSize
  /** The route path the error happened on (`/library`, `/reader/…`, `/settings/…`). */
  pathname: string
  /** "Try again" presses that failed again for this part. */
  retryCount: number
  /** A book is open here (Reader places): "Reopen the book" makes sense. */
  bookOpen?: boolean
  /** A previous screen exists in the history. */
  canGoBack?: boolean
}

/** After this many failed "Try again" in a row, retry is no longer the first action (FR-005). */
export const ERROR_RETRY_LIMIT = 2

export type ErrorAdvice = {
  actions: ErrorAction[]
  /** true once retries ran out: the message suggests the Library or a restart instead. */
  retriesExhausted: boolean
}

export function isLibraryPath(pathname: string): boolean {
  return pathname === '/library' || pathname.startsWith('/library/')
}

export function adviceFor(input: ErrorAdviceInput): ErrorAdvice {
  const exhausted = input.retryCount >= ERROR_RETRY_LIMIT
  const onLibrary = isLibraryPath(input.pathname)
  if (input.size === 'inline') {
    return { actions: exhausted ? [] : ['retry'], retriesExhausted: exhausted }
  }
  const actions: ErrorAction[] = []
  if (!exhausted) actions.push('retry')
  if (input.bookOpen === true) actions.push('reopenBook')
  if (!onLibrary) {
    if (input.canGoBack === true) actions.push('back')
    actions.push('library')
  }
  if (exhausted || onLibrary) actions.push('restart')
  if (exhausted && !onLibrary) {
    // Primary = the safe screen once retries ran out.
    const i = actions.indexOf('library')
    actions.splice(i, 1)
    actions.unshift('library')
  }
  return { actions, retriesExhausted: exhausted }
}
