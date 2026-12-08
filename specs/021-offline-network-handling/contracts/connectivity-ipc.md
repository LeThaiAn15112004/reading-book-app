# Contract: connectivity and changed IPC (Desktop)

Desktop only. The phone's `api` has no `connectivity` group (R13), so the shared UI treats a missing group as online.
All four places of CLAUDE.md "IPC" are updated together: `ipc/channels.ts`, `ipc/<feature>.ipc.ts`, `preload.ts`
(typed by `DesktopApi` in `ipc/api-types.ts`), `source/app/bridge/<feature>.ts`.

## New: `ConnectivityChannels` (`ipc/connectivity.ipc.ts`)

| Channel | Direction | Input | Output |
|---|---|---|---|
| `connectivity:get` | invoke | — | `ConnectivityDto` |
| `connectivity:changed` | Main → every window | `ConnectivityDto` | — (sent only when the SHOWN state changes) |
| `connectivity:reportFailure` | invoke | `{ kind: 'no-response' \| 'connection-lost' \| 'unreachable' }` | `{ ok: boolean; verdict?: 'offline' \| 'server_unreachable' }` |

```ts
type ConnectivityDto = { state: 'online' | 'offline'; reason: 'os-signal' | 'network-failure' | null; since: number }
```

- `reportFailure` is untrusted input: an unknown `kind` → `{ ok: false }`. A valid report starts the reachability check
  (research R2). It never flips the state by itself, and it is rate-limited to one check in flight: a report within 5 s
  of the last accepted one gets that check's verdict. The answer waits for the check (≤ 5 s) and carries its `verdict`:
  `offline` (the app now shows itself offline — the caller adds nothing) or `server_unreachable` (the internet works,
  only that server did not answer — the caller says so, FR-005); no `verdict` when the check could not finish.
- Bridge: `bridge/connectivity.ts` → `connectivityApi.get()`, `.onChanged(cb) → unsubscribe`, `.reportFailure(kind)`.
- Renderer store: `hooks/app/connectivityStore.ts` (`{ state, reason, since }`), seeded by `get()` at start and
  updated by `onChanged`. It is a mirror only.
- The mini-player window's preload exposes no `connectivity` group; it needs none.

## Changed: `ImportChannels`

| Channel | Change |
|---|---|
| `import:fromUrl` | Result `errorCode` adds `offline` (with `downloadStarted: boolean`) and `server_unreachable`. It no longer produces `network` / `timeout`. `errorMessage` is never a raw `Error.message` (FR-005) |
| `import:cancel` | unchanged (the URL job's cancel) |
| `import:cancelAll` (Main → renderer) | Renderer meaning becomes "suspend for quit" (contracts/import-queue-offline.md) |
| `import:reportActivity` | Input adds `network: number` (optional; old callers = 0) |
| **new** `importQueue:load` | → `QueueSnapshot \| null` from `{userData}/import-queue.json` (missing / unreadable → `null`) |
| **new** `importQueue:save` | `{ snapshot }` → `{ ok: boolean }`. Validated and filtered by Main (data-model "Queue snapshot") |

`ImportResult` gains the optional `downloadStarted?: boolean` (set with `errorCode: 'offline'`).

## Changed: `CloudChannels`

| Channel | Change |
|---|---|
| `cloud:downloadAndImport` | Same input. Result `errorCode` adds `offline` (+ `downloadStarted`) and `server_unreachable`; it no longer returns `network` / `timeout` for a dead connection. `not_connected` stays for "no token at all" |
| `cloud:downloadProgress` | unchanged; the queue maps it onto the running cloud job by `externalId` |
| `cloud:getAccessToken` | unchanged; offline, a token that is still valid is returned, and a failed refresh returns the old token (FR-009) |

## Changed: `TranslationChannels`

| Channel | Change |
|---|---|
| `translation:translate` | Main adds `allowDownload` from the connectivity state before posting to the worker. Result `code` adds `MODEL_DOWNLOAD_OFFLINE`. A `NETWORK_UNAVAILABLE` result also means the partial model folder was removed |

## Changed: transcription

| Channel | Change |
|---|---|
| `transcription:downloadModel` | Order: `FEATURE_DISABLED` → decoder probe (`DECODE_FAILED`) → offline → `NETWORK_UNAVAILABLE` (nothing started) → download. A lost connection mid-download → `NETWORK_UNAVAILABLE` (the `.partial-*` folder is already removed) |

## Main-internal modules (no IPC)

| Module | Role |
|---|---|
| `network/connectivity-monitor.ts` | Runs the core reducer, owns the timers (2 s OS poll, 1 s tick while a change is settling, 30 s checks), broadcasts `connectivity:changed`; `getConnectivity()`, `reportNetworkFailure(failure)`, `waitForVerdict(failure) → NetworkVerdict` |
| `network/reachability-check.ts` | `HEAD` to `CONNECTIVITY_CHECK_URLS`, no credentials or headers, 5 s; any HTTP response = reachable |
| `network/guarded-fetch.ts` | 15 s no response / 30 s no data, `NetworkFailure` errors; no `electron` import (used by the translation worker) |
