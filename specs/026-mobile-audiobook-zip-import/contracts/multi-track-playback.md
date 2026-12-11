# Contract: multi-chapter playback, progress, Notes and removal on the phone

- `audioElement.native.ts` `audioSource(bookId, trackId?)` → `readmate-audio:{bookId}` or `readmate-audio:{bookId}/{trackId}` (UUID / chapter id checked).
- `NativeAudioElement` resolves `trackId` → `file_name` (bridge SQL) and sends `audio.open { bookId, trackFile, … }`;
  host validates the basename; native resolves `books/{bookId}/tracks/{trackFile}` (exists, regular file, inside the folder) else `NOT_FOUND`.
  Single-file `audio.open { bookId }` unchanged.
- `audio.setSessionInfo { trackNav: { hasPrevious, hasNext } }` → system controls; event `audio { type: 'trackCommand', command }`.
- Checkpoint entry `{ bookId, trackId?, positionSeconds, … }`; `takeCheckpoints` replays through the progress rule.
- `audio.getTracks(bookId)` → `{ ok, tracks: [{ id, title, durationSeconds|null }] }` ordered by `position` (`[]` single-file).
- `overlay.saveAudioProgress` — Desktop rule (data-model "Validation rules").
- `audio.getBookmarks` / `saveBookmarks` — Desktop `SqliteAudioStore` rules on the phone store (single-file and multi-chapter).
- `library.removeAudiobook(bookId)` → closes the native session if it plays that book (`closeIfBook`), one transaction
  deleting the book (chapters cascade), then `files.removeBook` (folder incl. `tracks/`) and cover. `removeBook` refuses a multi-chapter book, as Desktop.
