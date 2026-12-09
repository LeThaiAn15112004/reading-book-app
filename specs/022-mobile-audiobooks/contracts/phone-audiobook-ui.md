# Contract: the phone audiobook UI

Extends `specs/008-shared-core-architecture/contracts/phone-ui.md` (Mobile host only, rules under `[data-mobile-host]`,
Back closes the innermost layer first through `useBackClose`). Desktop's `AudioBookScreen`, `MiniPlayerBar`, floating
window, tray entry, `navigator.mediaSession` bridge and player shortcuts are unchanged and never mounted on the phone.

## Player screen — `screens/AudioBook/phone/MobileAudioBookScreen.tsx`

Lazy-loaded by `ReaderRoute` on the Mobile host when the book's format is audio (the format is looked up before the host
branch); waiting and errors through `ReaderOpeningScreen` (spec 017; audiobook preflight = `library.openBookContent`).

One column, top to bottom:

1. Top bar: Back (leaves the screen; the session keeps playing) and the book title.
2. Cover (`BookCover`, square, at most 60 % of the width).
3. Title, author (user data, never translated), current chapter name (none → nothing).
4. Timeline: the shared `AudioTimeline` (draggable, elapsed + remaining, Note marks from `audioPlayerStore.notes`) and the
   Book / Chapter scope switch (only when the book has chapters).
5. Large controls: skip back (seconds from `skipLengths.ts`), play / pause, skip forward — each ≥ 48 dp, play / pause ≥ 64 dp.
6. A row of buttons, each ≥ 48 dp with an icon and a text label: Speed (shows the rate), Sleep (shows the countdown when
   set), Chapters, Notes, Add Note, Listening options.
7. A one-line hint when `notificationsEnabled` is false while a session exists (research R7), with where to turn the
   controls on; it never blocks playback.

The screen drives only `audioPlayerStore` and NEVER disposes the session on unmount (`endAudioSession()` ends it).

## Bottom sheets — `screens/AudioBook/phone/components/`

Chapters, Speed and Listening options are in `PhoneAudioSheets.tsx`; each is a `MobileSheet` (one `useBackClose` layer).

| Sheet | Content | Back layer |
|---|---|---|
| `PhoneChaptersSheet` | chapter list, current marked, tap → chapter start; none → "No chapters" (never guessed) | `audioChapters` |
| `PhoneSpeedSheet` | core `PLAYBACK_RATES`, current marked | `audioSpeed` |
| `PhoneSleepSheet` | Off, Desktop's minute choices, End of chapter (disabled without chapters), countdown | `audioSleep` |
| `PhoneListeningOptionsSheet` | skip lengths, rewind on resume, mute (`listeningPrefsStore`) | `audioOptions` |
| `PhoneNotesSheet` | search + chapter filter (`audioNoteFilterStore`), shared `NoteCard`s, tap → jump, edit / delete through `AudioNoteMenu` | `audioNotes` (the Note menu above it: `audioNoteMenu`) |

Only one sheet is open at a time; Back closes the Note menu first, then the sheet, then leaves the screen.

## "Now playing" bar — `components/audio/PhoneNowPlayingBar.tsx` (FR-017)

- Mounted once in `App.tsx`, on the Mobile host only, directly above `PhoneNav`.
- Shown only while `audioPlayerStore` holds a session (`audioSessionBookId() !== null`) AND the route is the Library,
  Collections or More (`/`, `/library*`, `/collections*`, `/settings*`); never on `/reader/*` (text reader or player).
- Content: cover, title (one line), play / pause (≥ 48 dp, accessible name with the title as a param). Tapping outside
  the button opens `/reader/{bookId}` at the current position.
- Height reserved: the bar sets `--phone-now-playing-h` on the document root (0 when hidden); the phone screens add it to
  their bottom padding so no content is covered. **As built (T069)**: the bar is rendered in the layout flow between the
  content area and `PhoneNav`, so the content area itself shrinks by the bar's height — no variable and no per-screen
  padding are needed.
- `AdSlot` (dev-only) stays above the bar with its own spacing and a border between them; there is never an ad in the bar.

## Feature gates (`platforms/host.*`)

| Feature | Desktop | Phone |
|---|---|---|
| `audiobooks` | available | available (from T044) |
| `audiobookZipImport` | available | unavailable |
| `audiobookTranscription` | available | unavailable |
| `miniPlayer` | available | unavailable |

## Mobile-only state

| Store | Holds | Why not elsewhere |
|---|---|---|
| `screens/AudioBook/phone/logic/phoneAudioSheetStore.ts` | which player sheet is open (`null` or one sheet id) | UI state only. The player store holds the listening session, which must not know about phone sheets; component state would be lost when the player re-renders from the lazy route, and the Note menu (a shared store) must be able to tell that the Notes sheet is the layer under it |

The Now playing bar keeps no state of its own: it reads `audioPlayerStore` and the route.
