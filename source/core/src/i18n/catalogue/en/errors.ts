/**
 * English texts of area `errors` (spec 024): what the reader sees when something fails unexpectedly. Every message
 * says what could not be done and what to do next (FR-003). Never a path, a title or a raw error text (FR-014).
 */
export const en = {
  inline: {
    message: 'This part couldn’t be shown.',
    exhausted: 'This part still can’t be shown. Go to the Library or restart the app.',
  },
  page: {
    title: 'Something went wrong on this screen',
    body: 'Your books and notes are safe. Try again, or go somewhere else in the app.',
    exhausted: 'This screen still can’t be shown. Go to the Library, or restart the app if it happens again.',
    libraryBody: 'Your books and notes are safe. Try again, or restart the app if it happens again.',
    savedLatest: 'Your latest change was saved.',
    notSavedLatest: 'Your latest change couldn’t be saved.',
  },
  startup: {
    title: 'Readmate couldn’t start',
    body: 'Your books and notes are safe. Try again; if it keeps happening, restart your device.',
  },
  toast: {
    actionFailed: 'That didn’t work. Try again, or restart the app if it keeps happening.',
  },
  minimal: {
    message: 'Something went wrong. Reload to continue.',
  },
  actions: {
    retry: 'Try again',
    back: 'Go back',
    library: 'Go to Library',
    reopenBook: 'Reopen the book',
    restart: 'Restart the app',
    reload: 'Reload',
    close: 'Close',
  },
  details: {
    show: 'Details',
    hide: 'Hide details',
    code: 'Code: {code}',
    time: 'Time: {time}',
    copy: 'Copy',
    copied: 'Copied',
  },
} as const
