# Contract: host `audio` service (WebView ↔ RN host ↔ native player)

Extends `specs/008-shared-core-architecture/contracts/host-services.md` (same envelope). No path and no audio bytes ever
cross it; every `bookId` is validated as a UUID and resolved natively to `books/{bookId}/file`.

## Requests

| Method | Input | Result | Rule |
|---|---|---|---|
| `audio.probe` | `bookId` | `{ ok: true, durationSeconds, container, codec }` or error `NOT_PLAYABLE` | Throw-away player: prepare, read, release. Used by import before the row is written |
| `audio.open` | `bookId`, `startSeconds`, `playbackRate`, `volume`, `muted`, `skipBackSeconds`, `skipForwardSeconds`, `metadata { title, author?, hasCover }`, `chapters [{ startSeconds, title }]` | `{ sessionId, durationSeconds \| null }` | Ends any other session first (checkpoint written). Same `bookId` as the running session → **attach** (returns its `sessionId`, nothing restarts) |
| `audio.play` / `audio.pause` | `sessionId` | done | |
| `audio.seek` | `sessionId`, `seconds` | done | clamped to the duration |
| `audio.setRate` | `sessionId`, `rate` | done | pitch kept |
| `audio.setVolume` | `sessionId`, `volume`, `muted` | done | |
| `audio.setSessionInfo` | `sessionId`, any of `skipBackSeconds`, `skipForwardSeconds`, `metadata`, `chapters` | done | updates notification / headset mapping |
| `audio.setSleep` | `sessionId`, `{ kind: 'off' } \| { kind: 'at', atEpochMs } \| { kind: 'position', seconds }` | done | runs natively (research R4) |
| `audio.close` | `sessionId` | done | checkpoint, stop service, remove notification |
| `audio.state` | none | `null` or a session snapshot (all fields of the session, `state`, `positionSeconds`) | used on boot / foreground / attach |
| `audio.takeCheckpoints` | none | `{ entries: [...] }` (data-model.md) | read only |
| `audio.ackCheckpoint` | `bookId`, `updatedAt` | done | removes the entry only if `updatedAt` matches |

Errors: `INVALID_ARGUMENT`, `NOT_FOUND` (no such book file), `NOT_PLAYABLE`, `NO_SESSION` (stale `sessionId`),
`NOT_AVAILABLE_ON_PLATFORM` (iOS stub).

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
