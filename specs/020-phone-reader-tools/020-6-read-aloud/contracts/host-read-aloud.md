# Contract: host service `readAloud` and host event `readAloud` (020-6)

The WebView drives the native speech queue (`modules/audio-player`, Expo module `ReadmateReadAloud`, research R1)
through the host's RPC channel (spec 008 `contracts/host-services.md`). This works the same way as spec 022's `audio.*`:
- `host/read-aloud-service.ts` validates every argument before the native port sees it;
- the native module sits behind a `ReadAloudPort` interface, so vitest runs the service on a fake port;
- the host imports none of the core (OD-1), so its few bounds are literal copies that each name their core source.

No path and no book bytes cross the channel; only sentence text, which the WebView already has, goes to native.

## Requests

| Method | Args | Result | Errors |
|---|---|---|---|
| `readAloud.engine` | — | `{ available: boolean }`: a TTS engine is installed and initialised | `NOT_AVAILABLE_ON_PLATFORM` (no module / iOS) |
| `readAloud.checkVoice` | `{ lang }` | `{ status: 'available' \| 'missingData' \| 'notSupported' }` | `INVALID_ARGUMENT`, `NOT_AVAILABLE_ON_PLATFORM` |
| `readAloud.openVoiceSettings` | — | `{ opened: boolean }` | `NOT_AVAILABLE_ON_PLATFORM` |
| `readAloud.start` | `StartArgs` | `{ sessionId }` | `INVALID_ARGUMENT`, `ENGINE_UNAVAILABLE`, `NOT_AVAILABLE_ON_PLATFORM` |
| `readAloud.append` | `{ sessionId, items, lang, chapterTitle?, endOfBook }` | `{ queuedChars }` | `NO_SESSION`, `INVALID_ARGUMENT` (incl. over 200 000 queued) |
| `readAloud.restart` | `{ sessionId, items, lang, chapterTitle?, endOfBook, play }` | `{ queuedChars }`: flushes the queue and speaks the new items (`play: false` keeps it paused) | `NO_SESSION`, `INVALID_ARGUMENT` |
| `readAloud.pause` / `readAloud.resume` | `{ sessionId }` | — | `NO_SESSION` |
| `readAloud.setRate` | `{ sessionId, rate }` | — | `NO_SESSION`, `INVALID_ARGUMENT` |
| `readAloud.stop` | `{ sessionId }` | — (ends the session, `ended { reason: 'stopped' }`) | `NO_SESSION` |
| `readAloud.state` | — | `ReadAloudSnapshot \| null` | — |

```ts
type StartArgs = {
  bookId: string                      // UUID
  lang: string                        // BCP-47, ≤ 35 chars, /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/
  voice: 'language' | 'default'
  rate: 0.75 | 1 | 1.25 | 1.5 | 2
  items: { key: string; text: string }[] // 1–2 000 items; key /^\d{1,5}:\d{1,6}$/; text 1–1 000 chars
  chapterTitle?: string               // ≤ 200 chars
  endOfBook: boolean
  metadata: { title: string; author?: string; hasCover: boolean } // title 1–500, author ≤ 500
  labels: { play: string; pause: string; stop: string; speed: string[] } // each 1–80 chars, app language;
                                      // speed: exactly one per rate step, in the order of the steps
}

type ReadAloudSnapshot = {
  sessionId: string
  bookId: string
  status: 'starting' | 'playing' | 'paused'
  pauseReason: 'user' | 'focusLost' | 'ducked' | 'noisy' | 'waitingForText' | 'engine' | null
  currentKey: string | null
  rate: number
  queuedChars: number
  endOfBook: boolean
}
```

The validation rules are:
- Every array is checked whole: one bad item refuses the call, and nothing is queued.
- A `rate` that is not a step is `INVALID_ARGUMENT`.
- `start` while another session exists ends the other one (`ended { reason: 'replaced' }`) before starting.
- `start` pauses nothing by itself. The WebView pauses a playing audiobook first (research R8).

## Event `readAloud` (native → host → WebView)

```ts
type ReadAloudEvent =
  | { sessionId: string; type: 'itemStarted'; key: string }
  | { sessionId: string; type: 'state'; status: 'starting' | 'playing' | 'paused'; pauseReason: string | null }
  | { sessionId: string; type: 'needText'; queuedChars: number }      // fewer than 10 000 left, not endOfBook
  | { sessionId: string; type: 'voiceFallback'; lang: string }         // a batch's language has no voice; default used
  | { sessionId: string; type: 'rate'; rate: number }                 // the notification's speed button: already applied
  | { sessionId: string; type: 'ended'; reason: 'endOfBook' | 'stopped' | 'dismissed' | 'replaced' | 'error'; code?: string }
```

Event rules:
- `itemStarted` is sent for every item in the foreground. In the background it is still sent; the WebView may not
  receive it, and resyncs with `readAloud.state` on `lifecycle { state: 'active' }` (research R9).
- Events of another `sessionId` are ignored by the WebView.
- After `ended`, no other event of that session is sent.

## Native behaviour the WebView relies on

- **Queue**: the current item is spoken with `QUEUE_FLUSH` and the next one with `QUEUE_ADD`. There is no gap between
  items and no item is skipped.
- **Pause / resume**: resume continues from the last word reached in the current item (research R5).
- **Speed**: `setRate` applies at once, re-speaking the current item from its last word.
- **Focus**: loss of audio focus (call, another app's music / video) and becoming noisy → `paused` with a reason, never
  resumed by itself. A short sound that only asks for lower volume (`LOSS_TRANSIENT_CAN_DUCK`) → `paused` / `ducked`,
  resumed by native itself when focus returns, if the reason is still `ducked` (research R7).
- **Media session**: the session is published by `AudioPlayerService` with title, author, chapter title and cover, and
  three buttons: speed (slot back, custom command `readmate.readAloud.speed`: the next step, applied at once, then the
  event `rate`; the icon shows the current step), play / pause (central) and ■ stop (slot forward, custom command
  `readmate.readAloud.stop`). The player offers the timeline / current-item commands so the notification is posted —
  without them Media3 posts nothing and the service never goes to the foreground. Headset play / pause toggles. There
  are no next, previous or seek commands. Swiping a paused notification away → `ended { reason: 'dismissed' }`
  (research R8). The WebView keeps the speed of a `rate` event (and of `state().rate` at a resync) as its preference.
- **Audiobook session**: if one exists, it is unpublished while Read Aloud is on and republished at `ended`.
- **Missing module**: when the running binary lacks the module (Expo Go, an older build, iOS), every request answers
  `NOT_AVAILABLE_ON_PLATFORM`, and the WebView then reports the tool `unavailable` without a fix.

## WebView side

- `platforms/native/bridge/read-aloud-engine.ts` wraps the requests and the event subscription.
- It is exposed through the platform adapter `@app/platforms/readAloudEngine`: `.native.ts` re-exports it, and
  `.electron.ts` exports `null`.
- `create-api.ts` (`window.api`) is not involved; this is not a Desktop IPC group.
