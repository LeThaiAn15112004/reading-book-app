# Contract: Host Services (WebView ↔ React Native)

The only channel between the WebView and the host. Small JSON messages over `postMessage` and injected JavaScript. **File bytes never use this channel**, except for the development-only `files.readChunk` below.

## Envelope

```ts
type Request  = { v: 1; id: string; service: string; method: string; args: unknown }
type Response = { v: 1; id: string; ok: true; result: unknown } | { v: 1; id: string; ok: false; error: { code: string; message: string } }
type HostEvent = { v: 1; event: 'lifecycle' | 'back' | 'importProgress'; payload: unknown }
```

The host accepts messages only from the bundled origin, and rejects unknown services or methods with `UNKNOWN_METHOD`. Boot values (`token`, `baseUrl`, platform) are provided before the UI starts. `injectedJavaScriptBeforeContentLoaded` is ["not 100% reliable" on Android](https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/docs/Reference.md), so Android uses `injectedJavaScriptObject` or a boot request made before the UI import.

## Services

| Service.method | Input | Result | Rule |
|---|---|---|---|
| `sql.query` | `sql`, `params` | Rows | Read only; rows capped in size |
| `sql.run` | `sql`, `params` | `changes`, `lastInsertRowId` | One statement |
| `sql.transaction` | `statements[]` | Per-statement result | All or nothing, in `withExclusiveTransactionAsync` |
| `files.pick` | `extensions[]` (subset of `epub`, `pdf`, `txt`, `md`; spec 022 adds the phone's audio formats — `pending` ones in development builds only) | `{ status: 'picked', pickId, name, size, extension }`, `{ status: 'cancelled' }` or `{ status: 'unsupported', name }` | Picker only; no path returned. iOS reads a cache copy; Android reads the picker's `content://` document once, in `files.stage` (in Expo Go the cache copy is outside the scoped folders and cannot be opened, 2026-11-05); a `content://` URI is never deleted |
| `files.stage` | `pickId`, `stagingId` (UUID) | Staged size + `fallback` | Spec 016: native `File.copy()` by path (no byte through JS), `importProgress` from polling the staged size every 250 ms; a provider that refuses the native copy (`InvalidPermission…`) is copied in 1 MiB chunks instead (`fallback: true`). `NO_SPACE` (checked before copying, and on a write failure), `CANCELLED` (honoured once the native copy resolves), `READ_FAILED` |
| `files.hashStaged` | `stagingId` | SHA-256 hex and size | Spec 016: native `File.digest('SHA-256')` (lowercase hex, one read of the copy by path), one `importProgress` with `totalBytes: null`; without it, chunked and incremental (`src/host/sha256.ts`, same digest as Desktop) |
| `files.cancel` | `stagingId` | Whether a job was running | Stops `stage` / `hashStaged` between chunks; the job then fails with `CANCELLED` and removes its staging folder (added at M4) |
| `files.commitStaged` | `stagingId`, `bookId` | Relative path | Moves staging to `books/{bookId}/file`; `ALREADY_EXISTS` when that folder exists |
| `files.discardStaged` | `stagingId` | Done | Idempotent |
| `files.removeBook` | `bookId` | Done | Validates `bookId` as a UUID (synchronously, before anything else); removes exactly `books/{id}/` and `covers/{id}.png`. Spec 022: first ends the native listening session if it holds that book (`sessionEnded { reason: 'removed' }`, checkpoint written) and drops the book's checkpoint entry, through the audio port's `closeIfBook`; a failure there never stops the removal |
| `files.writeCover` | `bookId`, PNG as base64 | Relative path | At most 4 MB, PNG signature checked; covers only |
| `files.sweep` | Known book ids | Removed count | Clears staging (except running jobs) and orphan book folders and covers |
| `txtCopies.write` | `bookId` (UUID), `revision` (whole ≥ 1), `text` | `{ sha256, bytes }` | Spec 020-9: the edited copy `books/{bookId}/edits/r{revision}.txt` (UTF-8, no BOM), written as `r{n}.txt.tmp` then moved, so a revision file is complete or absent; any failure removes the temp file and never touches another revision. `NOT_FOUND` (no `books/{bookId}/file`), `TOO_LARGE` (> 4 MiB of UTF-8), `NO_SPACE`, `WRITE_FAILED` |
| `txtCopies.read` | `bookId`, `revision` | `{ text, sha256 }` or `null` (no such file) | Spec 020-9: strict UTF-8; the SHA-256 is over the bytes read. `READ_FAILED` |
| `txtCopies.prune` | `bookId`, `keep` (revision or `null`) | `{ removed }` | Spec 020-9: removes every `r*.txt` / `*.tmp` in `books/{bookId}/edits/` except `r{keep}.txt`; nothing else in the folder, nothing of another book |
| `audio.*` | see [spec 022 `host-audio-service.md`](../../022-mobile-audiobooks/contracts/host-audio-service.md) | | Spec 022: the native audiobook player (Media3 `ExoPlayer` in a `MediaSessionService`, module `modules/audio-player`): `probe`, `open` (same book = attach), `play` / `pause` / `seek` / `setRate` / `setVolume`, `setSessionInfo` (notification metadata, chapters, skip lengths, translated labels), `setSleep` (native timer), `close`, `state` (+ `notificationsEnabled`), `takeCheckpoints` / `ackCheckpoint`. It reads only `books/{bookId}/file` (the id is a UUID); no path and no audio byte crosses `postMessage`. Events: host event `audio` (`state`, `time`, `ended`, `error`, `sleepFired`, `sessionEnded`) |
| `app.info` | None | Version, platform, OS version | |
| `app.setSystemBars` | `top`, `bottom` as `#rrggbb` | Done | The bars are transparent (edge-to-edge): the host paints the areas behind the status bar and the navigation bar with these colours, and picks light or dark status bar icons by luminance. The bridge reads them from the page's top and bottom edge (`web/src/bridge/system-bars.ts`) on theme change, navigation, resize and once a second; only changes are sent (added 2026-11-05) |
| `app.uiReady` | none | Done | The UI drew its first real screen (after the boot splash): the host hides the system splash screen, which it keeps up from launch (`preventAutoHideAsync`, 12 s fallback). Sent once by the bridge on the shared UI's `readmate:ui-ready` window event (`source/app/platforms/ui-ready.ts`) (added 2026-11-25) |
| `app.boot` | None | Boot values | Fallback when the injected boot object did not arrive (added at M4) |
| `app.openExternal` | `url` | Done | `https` only, public host name (no IP, `localhost`, `.local` or credentials) |

Implementation (M4): `src/host/rpc.ts` (dispatcher), `sql-service.ts`, `file-service.ts`, `app-service.ts`, plain TypeScript over ports, run by the vitest suite (`web/tests/host-services.test.ts`, and the bridge suites through `web/tests/fake-host.ts`); the device adapters are `expo-sqlite-engine.ts` and `expo-host-fs.ts`, wired in `host-runtime.ts`.

**Audio checkpoint (spec 022)**: while a session runs, the native player writes the listening position to
`{documents}/audio-checkpoint.json` (one entry per book: position, rate, duration, `updatedAt`) on pause, seek, rate change, end, sleep,
session end and every 5 s while playing (position moved ≥ 1 s) — the WebView may be suspended for hours. The WebView reconciles it into SQLite
(`bridge/audio-checkpoint.ts`): at start-up, on every `lifecycle` foreground and before `overlay.getAudioProgress`; an
entry is saved only when newer than the stored `audioProgress.updatedAt` and is then acknowledged with its own
`updatedAt` (`audio.ackCheckpoint`), one run at a time.

No service writes to an imported book file, and none accepts an arbitrary path. (`txtCopies.*` writes only the app's
own edited copies beside the book file, spec 020-9; the book file itself stays read-only.)

## Local server (`baseUrl`, loopback only)

| Route | Auth | Response |
|---|---|---|
| `GET /` and UI assets | None | Bundled UI |
| `GET /books/{bookId}?t={token}` | Token | File with `Range` support (`206`, `416`), `application/octet-stream`, `Cache-Control: no-store` |
| `GET /covers/{bookId}?t={token}` | Token | `image/png`, `Cache-Control: no-store` |

The token is per launch, made by the native module (`SecureRandom` / `SecRandomCopyBytes`) and returned by `start()`, and kept across a restart after the app returns to the foreground. It travels as a query parameter so an `<img>` can use the cover URL. The id must match a UUID on the raw path (no decoding); a missing or wrong token answers `403`.

Requirements: GET only, no directory listing, ids validated, no path traversal, `Cache-Control: no-store` on book routes. Binary uploads such as covers use a method chosen at M2, since a read-only static server cannot accept them. Base64 over `postMessage` is acceptable for covers because they are small and capped.

## Expo Go development mode

Applies only when `__DEV__` is true and the app runs in Expo Go. A release build has none of this.

| Item | Rule |
|---|---|
| UI origin | `http://{hostUri}`; the page is `/readmate-ui/index.html`, served by Metro. It is accepted as the origin by the RPC check, `originWhitelist` and navigation checks |
| Local server | Not loaded. `baseUrl`, `token` and the routes above do not exist |
| `files.readChunk` | Input `bookId`, `offset`, `length`. Result base64, `eof` and `size`. `length` at most 1 MiB, `bookId` validated as a UUID, app-private books only, read only. `BOOK_TOO_LARGE_FOR_DEV` above 20 MB. Every other build answers `UNKNOWN_METHOD` (the method is not registered) |
| Covers | `coverUrl` uses a `data:` URL from the development-only `files.readCover` (`bookId` → base64 or null), since there are no cover routes |

## Lifecycle

| Event | Behaviour |
|---|---|
| Background | Host sends `lifecycle`, and the bridge triggers `onRequestFlushSession`. A native audiobook session (spec 022) keeps playing in its foreground service |
| Foreground | Host checks the server and restarts it if needed; the bridge reconciles the native audio checkpoint into SQLite (spec 022) and the player store resyncs with `audio.state` |
| WebView process gone (`onRenderProcessGone`, `onContentProcessDidTerminate`) | Host reloads the WebView; UI re-reads from SQLite. A native audiobook session survives: at boot the UI asks `audio.state` and re-attaches to it (`attachNativeSession`, spec 022 research R11) without restarting playback |
| Android back | Host sends `back`; bridge calls `history.back()`; at the root, the app exits normally |
| Finger on / off the WebView (spec 020-7 FR-018d) | Host sends `touch { down }` on each change (`onTouchStart` / `onTouchEnd` / `onTouchCancel` of its root view); the bridge dispatches the DOM event `readmate:touch`. The phone reader counts a selection as finished only after the lift: Android's long-press selection cancels the page's own pointer events |

## WebView settings

`originWhitelist` limited to the local origin; navigation elsewhere blocked and sent through `app.openExternal` after a check; file-access flags stay off if the HTTP route is selected; EPUB scripts stay off, as on Desktop; a strict CSP in `web/index.html`.
