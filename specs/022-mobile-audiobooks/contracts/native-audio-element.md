# Contract: the media element the shared player store drives (`@app/platforms/audioElement`)

The shared store `source/app/screens/AudioBook/logic/audioPlayerStore.ts` is THE player on both hosts (research R9). It
gets its element from the platform adapter `@app/platforms/audioElement` (`createAudioElement()`, `audioSource(bookId,
trackId?)`): Desktop returns `new Audio()` and the `rb-audio://` URL (unchanged); the phone returns a
`NativeAudioElement` (`platforms/native/bridge/native-audio-element.ts`) that forwards to the native player over the host
`audio` service (`host-audio-service.md`). The type both satisfy is `AudioElementLike`
(`source/app/platforms/audioElement-types.ts`).

## The subset the store uses (read from the store, 2026-12-03)

| Member | Use |
|---|---|
| `src` (set) | opens the media; on the phone: `readmate-audio:{bookId}` opens (or attaches to) the native session of that book |
| `preload` (set) | `'metadata'`; the phone ignores it |
| `currentTime` (get / set) | the canonical position; a set is a seek (`seeking` → `seeked`) |
| `duration` (get) | `NaN` until known, then seconds |
| `ended` (get) | true after the end of the file until the next seek / play |
| `paused` (get) | true unless playing (used by the phone bar and media session) |
| `playbackRate`, `defaultPlaybackRate` (get / set) | speed; a change dispatches `ratechange`; pitch is kept |
| `volume` (get / set), `muted` (get / set) | forwarded |
| `play()` | `Promise<void>`: resolves on `playing`, rejects on `error`; a `pause()` / new `src` before that rejects with a `DOMException` named `AbortError` (ignored by the store) |
| `pause()` | dispatches `pause` |
| `removeAttribute('src')` + `load()` | releases the media; on the phone: closes the native session (`audio.close`) |
| `addEventListener` / `removeEventListener` | the events below |

## Events and their order

`loadedmetadata` (duration known, position restorable) → `durationchange` → (`canplay`) — then, during use:
`playing` · `pause` · `timeupdate` (~4 / s while playing) · `seeking` → `seeked` · `waiting` / `canplay` · `ratechange`
· `ended` · `error`.

Rules the store relies on:
- `loadedmetadata` comes once per `src`, before any `timeupdate` of that source; a `currentTime` set in its handler is
  honoured (the restore position).
- `seeked` follows every `currentTime` set, once.
- `pause` is dispatched for every pause, including one caused by the system (focus loss, headphones unplugged, sleep
  timer, the notification's button) — the store saves the position on it.
- `ended` is dispatched once at the end of the file; `paused` and `ended` are then true.
- `error` puts the element in a failed state; nothing else follows for that source.

## Phone-only rules

- Every native event carries a `sessionId`; the element keeps the id `audio.open` returned and drops events of any other
  id (as the store drops events of a retired element).
- On every host `lifecycle` foreground event the element asks `audio.state` and re-dispatches what changed
  (`timeupdate` for the position, `pause` / `playing` for the play state, `ended`).
- `src` of the book the native player already holds (after a WebView reload) ATTACHES: `audio.open` returns the running
  `sessionId`, nothing restarts, the current position is reported by `loadedmetadata` + `timeupdate`.

## Optional phone extensions (feature-detected; Desktop's element has none)

| Member | Use |
|---|---|
| `setSleep(option)` | `{ kind: 'off' } \| { kind: 'at', atEpochMs } \| { kind: 'position', seconds }` — the native sleep timer (R4) |
| `setSessionInfo(info)` | skip lengths, metadata (title, author, `hasCover`), chapters, translated button labels (R5) |
| `onSleepFired` | callback: the native timer paused playback (a `pause` event has been dispatched too) |
| `onSessionEnded` | callback `(reason)`: the native session ended without the store asking (`dismissed`, `replaced`, `removed`) |
