# Contract: phone audiobook UI

Extends `specs/008-shared-core-architecture/contracts/phone-ui.md`. Every rule there holds (no copy of Desktop logic,
Back closes the innermost layer, no Mobile-only store without a written reason).

## Player screen (`screens/AudioBook/phone/MobileAudioBookScreen.tsx`)

Lazy-loaded by `ReaderRoute` on the Mobile host for audio formats, inside `ReaderOpeningScreen` (spec 017). One column:

1. Top bar: Back (leaves the screen, the session keeps playing), book title.
2. Cover (`BookCover`), title, author, current chapter name (when there are chapters).
3. The shared timeline (`AudioTimeline`): draggable, elapsed + remaining, Note marks, Book / Chapter scope switch.
4. Large controls: skip back · play / pause · skip forward (lengths from `skipLengths.ts`; ≥ 48 dp, play ≥ 64 dp).
5. A row of round buttons: speed, sleep, chapters, Notes, add Note, listening options.
6. A one-line hint when the system controls are hidden by the notification setting (R7).

It drives only `audioPlayerStore`. It calls `load(bookId)` only when the store does not already hold that book (opening the
player from the Now playing bar never restarts the audio). It never disposes the session on unmount.

## Sheets (bottom sheets, `screens/AudioBook/phone/components/`)

| Sheet | Content |
|---|---|
| Chapters | chapter list, current one marked, tap → chapter start; none → "No chapters" |
| Speed | `PLAYBACK_RATES` |
| Sleep | off, minutes (Desktop's choices), end of chapter (only with chapters); countdown |
| Notes | search, chapter filter, Note cards, tap → jump, menu → edit / delete |
| Listening options | skip back / forward lengths, rewind on resume, mute |
| Note text | the text of a new or existing Note |

Each sheet registers `useBackClose`; Back closes the top sheet first, then leaves the screen.

## Now playing bar (`components/audio/PhoneNowPlayingBar.tsx`, FR-017)

Shown on the Mobile host only, while the store holds a book, on the Library, Collections and More routes — never on
`/reader/*`. Just above `PhoneNav`; the screens reserve its height through the CSS variable
`--phone-now-playing-height` (0 when hidden), so nothing is covered. Cover, title, play / pause (≥ 48 dp). Tap outside the
button → `/reader/{bookId}`. It is a separate block from the development-only `AdSlot` (which sits above it) and never
holds an ad.

## Feature gates on the phone

`audiobooks` available. `audiobookZipImport`, `audiobookTranscription`, `miniPlayer`, `keyboardShortcuts` unavailable:
no ZIP entry, no Transcribe entry, no Transcript tab, no floating window, no shortcuts.

## Phone-only stores and their reasons

| Store | Reason |
|---|---|
| `screens/AudioBook/phone/logic/phoneAudioSheetStore.ts` | which sheet is open; pure UI state of the phone layout (Desktop has a sidebar instead). No player data. |

Player state stays in the shared `audioPlayerStore`; Note search / filter in the shared `audioNoteFilterStore`; the Note
menu in the shared `audioNoteMenuStore`.
