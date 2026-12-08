/**
 * English texts of area `network` (spec 021): everything the reader sees about a missing or lost connection.
 *
 * FR-016: every message has three parts in this order, separated by " — ": (1) what can't be done now, (2) the reason —
 * it needs an internet connection, (3) what will happen / what to do. Keys ending in `Label` / `Short` carry a short
 * form (parts 1–2, or a single plain line) and keys ending in `Detail` carry part 3 alone. No "error" / "failed" for a
 * missing connection (checked by tests/i18n/offline-wording.test.ts). The reassurance ("books still open as usual")
 * appears only in the queue card and the cloud panel.
 */
export const en = {
  url: {
    markLabel: 'Needs an internet connection',
    markDetail: 'The book is downloaded when you’re back online',
    dialogOffline:
      'The book can’t be downloaded right now — it needs an internet connection — it will be added when you’re back online',
  },
  cloud: {
    entryLabel: 'Needs an internet connection to see your files on {provider}',
    entryDetail: 'Choose it again when you’re back online',
    queuedShort: '{title} is in the import queue',
    panel: {
      offlineList:
        'Your files on {provider} can’t be listed right now — this needs an internet connection — they show again when you’re back online',
      staleList:
        'This list may be out of date — refreshing it needs an internet connection — files you add from it wait for the connection',
      serverUnreachable:
        'Your files on {provider} can’t be listed right now — {provider} isn’t responding, although the internet works — try again later',
      linkDisabledLabel: 'Needs an internet connection',
      linkDisabledDetail: 'Link an account when you’re back online',
      reassuranceShort: 'Your books still open as usual',
    },
  },
  translate: {
    needsDownload:
      'The {pair} translation needs a one-time download — that needs an internet connection — try again when you’re back online',
    downloadStopped:
      'The {pair} download stopped — the internet connection was lost — try again when you’re back online',
    tryAgainOfflineShort: 'Available again when you’re back online',
  },
  speech: {
    needsDownload:
      'The speech model can’t be downloaded right now — it needs an internet connection — download it when you’re back online',
    downloadDisabledLabel: 'Needs an internet connection',
    downloadStopped:
      'The speech model download stopped — the internet connection was lost — try again when you’re back online',
  },
  queue: {
    waitingLabel: 'Waiting for connection',
    waitingDetail: 'It starts by itself when you’re back online',
    offlineAll:
      'Downloads are paused — they need an internet connection — they continue by themselves when you’re back online',
    connectionDropped:
      '{name} couldn’t be added — the internet connection kept dropping — try again or remove it',
    relinkProvider:
      'This book can’t be downloaded from {provider} — the account is no longer linked — link your {provider} account again',
    serverUnreachable:
      '{name} can’t be downloaded — the server isn’t responding, although the internet works — try again later',
    reassuranceShort: 'Your books still open as usual',
  },
  notice: {
    lost: {
      one: '{count} book can’t be added right now — the internet connection was lost — it will be added when you’re back online',
      other:
        '{count} books can’t be added right now — the internet connection was lost — they will be added when you’re back online',
    },
    backShort: { one: 'Back online — adding {count} book', other: 'Back online — adding {count} books' },
    closeLabel: 'Close notice',
  },
  opening: {
    backOnlineNoteShort: 'It can be opened once you’re back online',
  },
} as const
