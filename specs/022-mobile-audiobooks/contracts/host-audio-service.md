# Contract: host `audio` service (WebView ↔ RN host ↔ native player)

Extends `specs/008-shared-core-architecture/contracts/host-services.md` (same envelope). No path and no audio bytes ever
cross it; every `bookId` is validated as a UUID and resolved natively to `books/{bookId}/file`.

## Requests

| Method | Input | Result | Rule |
|---|---|---|---|
| `audio.probe` | `bookId` | `{ durationSeconds }`, or error `NOT_PLAYABLE` / `NOT_FOUND` | Throw-away player: prepare, play at volume 0 without audio focus until the position advanced ≥ 0.2 s (3 s timeout → `NOT_PLAYABLE`), release. Used by import before the row is written. It does NOT decide the format (research R2): acceptance is the parser's `{ container, codec }` through the core table |
| `audio.open` | `bookId`, `startSeconds` (≥ 0), `playbackRate` (0.25–4), `volume` (0–1), `muted` | `{ sessionId, attached, state, positionSeconds, durationSeconds \| null }` | Ends any other session first (checkpoint written). Same `bookId` as the running session → **attach**: `attached: true`, its `sessionId`, live `state` / `positionSeconds`, nothing restarts and `startSeconds` is ignored. Skip lengths, metadata, chapters and labels follow in `audio.setSessionInfo` (the element only knows them once the store has the book). `durationSeconds` is `null` while the file is still being prepared (`state: 'opening'`); a `state` event brings it |
| `audio.play` / `audio.pause` | `sessionId` | done | |
| `audio.seek` | `sessionId`, `seconds` | done | clamped to the duration |
| `audio.setRate` | `sessionId`, `rate` | done | pitch kept |
| `audio.setVolume` | `sessionId`, `volume`, `muted` | done | |
| `audio.setSessionInfo` | `sessionId`, `info`: any of `skipBackSeconds`, `skipForwardSeconds` (1–600), `metadata { title, author?, hasCover }`, `chapters [{ startSeconds, title }]` (≤ 2 000), `labels { play, pause, skipBack, skipForward }` | done | updates notification / headset mapping; `labels` are already translated by the WebView (FR-021) and sent again when the app language changes; each label is a non-empty string ≤ 80 chars |
| `audio.setSleep` | `sessionId`, `sleep`: `{ kind: 'off' } \| { kind: 'at', atEpochMs } \| { kind: 'position', seconds }` | done | runs natively (research R4); `atEpochMs` must be from now to 24 h ahead |
| `audio.close` | `sessionId` | done | checkpoint, stop service, remove notification |
| `audio.state` | none | `{ session, notificationsEnabled }`: `session` is `null` or `{ sessionId, bookId, state, positionSeconds, durationSeconds, playbackRate, volume, muted, buffering, sleep }` | used on boot / foreground / attach; `notificationsEnabled` drives the R7 hint only |
| `audio.takeCheckpoints` | none | `{ entries: [...] }` (data-model.md) | read only |
| `audio.ackCheckpoint` | `bookId`, `updatedAt` | done | removes the entry only if `updatedAt` matches |

`state` is one of `opening | ready | playing | paused | ended | error`.

Errors: `INVALID_ARGUMENT`, `NOT_FOUND` (no such book file), `NOT_PLAYABLE`, `NO_SESSION` (stale `sessionId`),
`NOT_AVAILABLE_ON_PLATFORM` (iOS stub, Expo Go, a native build without the module). Implemented by
`source/app/platforms/native/host/audio-service.ts` (validation) over an `AudioPlayerPort` (`audio-player-port.ts` = the
`ReadmateAudioPlayer` module; tests use `tests/fake-audio-player.ts`); types in `host/protocol.ts`.

## Host-internal (no request)

- Removing a book (`files.removeBook { bookId }`) first closes the native session if it holds that `bookId`
  (`sessionEnded { reason: 'removed' }`, checkpoint written) and then drops that book's checkpoint entry; the host does
  it through its audio port (`closeIfBook(bookId)`), so the WebView never has to.

## Host event `audio`

`{ v: 1, event: 'audio', payload: { sessionId, type, ... } }`

| `type` | Payload | When |
|---|---|---|
| `state` | `state`, `positionSeconds`, `durationSeconds`, `playbackRate`, `buffering` | every state change |
| `time` | `positionSeconds` | ~4 / s while playing, foreground only |
| `ended` | `positionSeconds` | end of file |
| `error` | `code` | playback failure |
| `sleepFired` | `positionSeconds` | the native sleep timer paused playback |
| `sessionEnded` | `reason: 'closed' \| 'replaced' \| 'dismissed' \| 'removed'` | session gone (checkpoint already written) |

Events of another `sessionId` are ignored by the WebView. Events sent while the WebView is suspended may be lost; the
WebView resyncs with `audio.state` on every `lifecycle` foreground event.

## Native guarantees

- Checkpoint written every 5 s while playing (if moved ≥ 1 s) and at once on pause, seek, rate, end, sleep, close,
  `onTaskRemoved`, service destroy.
- Audio focus handled (pause on loss, resume after a transient loss), pause on becoming noisy, speech attributes.
- Headset next / previous = skip forward / back by the session's lengths.
- `time` events only while the app is in the foreground (`ProcessLifecycleOwner`); nothing is sent while paused in the
  background.
