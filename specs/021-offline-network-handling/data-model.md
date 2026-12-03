# Data model: 021 — Working without a network connection

No SQLite migration. New state is in memory (connectivity), in the import queue (two fields) and in one Main-owned JSON
file on Desktop (`{userData}/import-queue.json`).

## Connectivity state (core `app-models/connectivity.ts`, run by Main)

| Field | Type | Meaning |
|---|---|---|
| `raw` | `'online' \| 'offline'` | Latest verdict from the inputs |
| `rawSince` | number (ms) | When `raw` last changed |
| `shown` | `'online' \| 'offline'` | What the app shows and acts on: `raw` once it has held for 2 s |
| `shownSince` | number (ms) | When `shown` last changed |
| `reason` | `'os-signal' \| 'network-failure' \| null` | Why offline (`null` while online) |
| `os` | `'online' \| 'offline'` | Last OS signal (`net.isOnline()`) |
| `nextCheckAt` | number \| null | When the next reachability check is due; set only while `reason = 'network-failure'` and `os = 'online'` |

Events (pure: `reduceConnectivity(state, event, now) → { state, effects }`):

| Event | Effect |
|---|---|
| `os-changed(offline)` | `raw = offline`, `reason = os-signal`, `nextCheckAt = null` |
| `os-changed(online)` | if `reason = os-signal`: `raw = online`, `reason = null`. If `reason = network-failure`: an immediate check (effect `check`) |
| `operation-failed` (after a failed check, R2) | `raw = offline`, `reason = network-failure`, `nextCheckAt = now + 30 s` (when `os = online`) |
| `check-succeeded` | `raw = online`, `reason = null`, `nextCheckAt = null` |
| `check-failed` | `nextCheckAt = now + 30 s` |
| `tick` | promotes `raw` to `shown` once `now − rawSince ≥ 2 s` (effect `broadcast`), and emits `check` when `nextCheckAt ≤ now` |

Invariants: `shown` never changes twice within 2 s. `nextCheckAt` is null while `os = offline`. A check never runs
while `os = offline`.

DTO across IPC: `ConnectivityDto = { state: 'online' | 'offline'; reason: 'os-signal' | 'network-failure' | null; since: number }`
(see [contracts/connectivity-ipc.md](./contracts/connectivity-ipc.md)).

## Network failure (core `app-models/network-failure.ts`)

```ts
type NetworkFailureKind = 'no-response' | 'connection-lost' | 'unreachable' | 'refused' | 'cancelled'
type NetworkFailure = { kind: NetworkFailureKind; httpStatus?: number; started: boolean }
// After the reachability check (R2), the caller sees the final verdict:
type NetworkVerdict = 'offline' | 'refused' | 'cancelled'
```

- `class NetworkFailureError extends Error { failure: NetworkFailure }` lives here too: a plain class in core, used by
  Main, the cloud connector and the shared UI (never defined under `platforms/electron/`).
- `started` is true once response headers arrived. An attempt counts only if it started (clarification 3).
- `classifyFetchError(error)` (pure, string and code based) gives the kind of a raw `fetch` error. Main and the renderer
  (cloud catalog) use the same rule.
- Mapping to FR-005 reader-facing kinds: `offline` → "no connection / connection lost"; `refused` → the server's reason
  (not found, forbidden, too large, couldn't reach this server); the import pipeline's own `not_direct_file` /
  `unsupported_format` → "not a supported book".

## Import job (core `app-models/import-queue.ts`, spec 016) — changes

| Change | Detail |
|---|---|
| `ImportJob.attempts: number` | Download attempts that started (0–3). New jobs 0; `retryJob` → 0 |
| `ImportJobSource` cloud | `{ kind: 'cloud'; provider: 'google_drive' \| 'dropbox' \| 'onedrive'; externalId; title; formatHint; remoteRef?; sizeBytes? }`. No token, no local path |
| `ImportJobOutcome` | `+ { kind: 'connection-lost'; started: boolean }` |
| `nextToRun(queue, { online })` | Offline: skips `url` / `cloud` waiting jobs; online: unchanged |
| `jobView(job, { online })` | `'waiting-for-connection'` for a waiting network job while offline, else `job.state` |
| `needsNetwork(source)` | `url` and `cloud` |
| `activityOf(queue)` | `+ network: number` (running + waiting network jobs) for the quit dialog and the notice |

State transitions of a network job:

```text
waiting ──start──▶ running ──done / duplicate──▶ done / duplicate
   ▲                  │ ──refused / not a book──▶ failed (not retried by itself)
   │                  │ ──cancel──▶ cancelled
   │                  │ ──connection-lost (attempts' = attempts + started)──┐
   └──────────────────┴──────────── attempts' < 3 ◀─────────────────────────┘
                                    attempts' = 3 ──▶ failed { code: 'connection_dropped', retryable: true }
failed (retryable) ──Try again──▶ NEW waiting job, attempts 0, end of queue
waiting (offline) ──shown "Waiting for connection"; skipped by nextToRun until online
quit (suspend) ──running network job──▶ waiting (no attempt counted); waiting stays
restored cloud job, provider not linked ──▶ failed { code: 'cloud_account_unlinked', retryable: false }
```

New error codes (`ImportErrorCode` + core `RETRYABLE`): `offline` (internal, becomes the `connection-lost` outcome),
`connection_dropped` (retryable), `cloud_account_unlinked` (not retryable), `server_unreachable` (refused by R2; not
retryable by itself, Try again allowed). The existing `network` / `timeout` codes are no longer produced by URL or cloud
imports.

## Queue snapshot (both hosts)

`QueueSnapshot { version: 1; jobs: QueueSnapshotJob[] }`. `QueueSnapshotJob` gains the optional `attempts` (missing → 0).

| Host | Where | Kept jobs |
|---|---|---|
| Phone (spec 016) | `import-queue.json` in app storage | unchanged (`waiting`, `running`, `failed`, `interrupted`) |
| Desktop (new) | `{userData}/import-queue.json`, atomic write, Main-owned | `url` / `cloud` jobs in `waiting` / `running` / `failed`, at most 200; `pick` / `zip` dropped by Main |

Restore (`fromQueueSnapshot`): a `running` network job → `waiting` with its attempts; a `running` `pick` → `interrupted`
(spec 016); `batchId` → null.

Validation on save (Main): `url` parses as `https:`, ≤ 2 048 chars; `cloud.provider` is one of the three;
`externalId` / `title` / `formatHint` / `remoteRef` are strings ≤ 1 024 chars; `sizeBytes` a non-negative integer or
null; `attempts` an integer 0–3. An invalid job is dropped, never the whole file.

## Translation request (Main ↔ worker) — changes

- `TranslationWorkerRequest.translate` gains `allowDownload: boolean`.
- `TranslationErrorCode` gains `MODEL_DOWNLOAD_OFFLINE` (pair not on the device, offline; nothing started).
- Model presence: `ModelRegistry.is_pipeline_cached('translation', modelId, { dtype: 'q8' })` in the worker; a cached
  pair loads with `local_files_only: true`.

## Speech model — changes

- `TranscriptionErrorCode` gains `NETWORK_UNAVAILABLE` (offline refusal, or the download stopped because the
  connection was lost). `MODEL_MISSING` keeps its other meanings.

## Connectivity notice (core `app-models/connectivity-notice.ts`)

`noticeFor(change: 'lost' | 'back', affected: { books: number }) → MessageRef | null`. Returns `null` when
`books = 0` (FR-015: nothing to announce). Otherwise it returns `network.notice.lost` / `network.notice.back` with
`count`.
Renderer state (`connectivityNoticeStore`): `{ current: { id; message; at } | null }`, one at a time, replaced by the
next change, cleared after 6 s or on close.

## Opening action rule (core `app-models/book-opening.ts`)

`isActionEnabled(action, cause, { online }) → boolean`: `tryAgain` for `not_available_offline` is enabled only when
`online`; every other action is enabled as before.
