# Contract: the audio element the player store drives (`@app/platforms/audioElement`)

The shared player store (`source/app/screens/AudioBook/logic/audioPlayerStore.ts`) never builds a media element itself:
it calls `createAudioElement()` and `audioSource(bookId, trackId?)` of the platform adapter (research R9).

| Host | `createAudioElement()` | `audioSource(bookId, trackId?)` |
|---|---|---|
| Desktop (`audioElement.electron.ts`) | `new Audio()` | `rb-audio://local/{bookId}` or `…/{bookId}/{trackId}` (the URL builder the store had) |
| Phone (`audioElement.native.ts`) | `new NativeAudioElement()` (`platforms/native/bridge/native-audio-element.ts`) | `readmate-audio:{bookId}` — an opaque token the element parses; never a URL that loads bytes. A `trackId` throws: the phone has no multi-track books |

Both files export the same names (`check:platform-adapters`). The type is `AudioElementLike`
(`source/app/platforms/audioElement-types.ts`).

## The subset the store uses (read from the store, 2026-12-04)

| Member | Use in the store |
|---|---|
| `src` (set) | starts loading a book / track; set ONCE per element, after the listeners are attached |
| `preload` (set) | `'metadata'`; the phone element ignores it |
| `currentTime` (get / set) | the canonical position; read synchronously by `persist`, `addNote`, `skipBy`, rewind on resume; set by seek, restore, rewind |
| `duration` (get) | `NaN` until known, then seconds (`knownDuration`, `normalizeChapters`, `clampSeekPosition`, `timelineView`) |
| `ended` (get) | `true` after the end of the file; read in `play()` (restart from 0), in the `pause` handler (no rewind after the end) and in `seeked` |
| `playbackRate` (get / set), `defaultPlaybackRate` (set) | speed; a changed rate fires `ratechange` asynchronously |
| `volume`, `muted` (set) | volume 0–1 and mute |
| `play()` | returns a promise; a rejection with a `DOMException` named `AbortError` is not a failure, any other rejection is |
| `pause()` | fires `pause` only when it was playing |
| `removeAttribute('src')` + `load()` | release: on the phone this closes the native session |
| `addEventListener` / `removeEventListener` | listeners are removed BEFORE the element is released |

Not used by the store (and so not required): `paused`, `readyState`, `error`, `preservesPitch` (the phone keeps the
pitch natively, Desktop's Chromium does by default).

Events: `loadedmetadata`, `durationchange`, `timeupdate`, `seeking`, `seeked`, `waiting`, `canplay`, `playing`, `pause`,
`ratechange`, `ended`, `error`.

## Order the store relies on

1. After `src`: `durationchange` then `loadedmetadata` once the duration is known (the store restores the saved position
   in `loadedmetadata` and only then sets `status: 'ready'`). `durationchange` may come again later.
2. Setting `currentTime`: the getter returns the new value AT ONCE (the store reads it back synchronously), then
   `seeking`, then `seeked` once the player is there (the store saves on `seeked`).
3. `play()`: `playing` once audio runs (`waiting` / `canplay` around buffering).
4. `pause()` while playing: `pause` (synchronously or soon after); `ended` is still `false` then.
5. End of the file: `ended` becomes `true` FIRST, then `pause`, then `ended` (the `pause` handler checks `el.ended`).
6. Rate change: `ratechange` after the setter returns.
7. A failure: `error` (the store shows its media error; on the phone the native error code is kept on the element as
   `nativeErrorCode` for diagnostics only).

## Phone element (`NativeAudioElement`) rules

- Setting `src` to `readmate-audio:{bookId}` sends `audio.open` with the element's current rate / volume / mute and the
  last session info it was given. When the native player already holds that book (WebView reload, research R11) the
  host **attaches**: same `sessionId`, nothing restarts, and the element takes the native state (position, playing).
- **Session id drop rule**: every host `audio` event carries a `sessionId`; the element handles only events of ITS
  session (the one `audio.open` returned) and drops every other one, like the store drops events of a retired element.
  Events that arrive before `audio.open` answered are dropped too (the open result carries the state).
- **Position mirror**: `currentTime` returns the last native position, advanced by the wall clock × rate while
  playing, so a synchronous read between two `time` events is close to the truth (±0.25 s).
- **Foreground resync**: on every host `lifecycle` foreground event the element asks `audio.state`; a snapshot of its
  session updates position / playing / rate and dispatches the matching events (`timeupdate`, and `playing` / `pause`
  when that changed while the WebView was suspended); no snapshot (the session ended natively) → `sessionEnded`.
- `removeAttribute('src')` + `load()` sends `audio.close` for its session (once), and the element ignores every later
  event.

## Optional phone extensions (feature-detected; Desktop's element has none)

| Member | Meaning |
|---|---|
| `setSleep(option)` | `{ kind: 'off' } \| { kind: 'at', atEpochMs } \| { kind: 'position', seconds }` — the native sleep timer (research R4). The store uses it instead of its `setTimeout` / end-of-chapter path when present |
| `setSessionInfo(info)` | skip lengths, metadata `{ title, author?, hasCover }`, chapters `[{ startSeconds, title }]`, translated `labels` — pushed by `phoneMediaSession.ts` |
| `onSleepFired` | callback `(positionSeconds) => void`: the native timer paused playback; the store clears its sleep state and saves |
| `onSessionEnded` | callback `(reason) => void` with `'closed' \| 'replaced' \| 'dismissed' \| 'removed'`: the native session ended without the store asking (notification swiped away, book removed, another book took over); the store ends its session WITHOUT closing natively again |
