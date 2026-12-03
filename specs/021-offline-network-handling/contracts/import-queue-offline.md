# Contract: the import queue with and without a connection

Extends spec 016's queue (`source/core/src/app-models/import-queue.ts`, `source/app/hooks/library/importQueueStore.ts`).
Everything below holds on both hosts. The phone has no network jobs until FR-014 applies.

## Order and waiting (FR-006, clarification 1)

1. One job runs at a time, as before.
2. `pump()` asks `nextToRun(queue, { online: connectivityStore.state === 'online' })`:
   - online: the oldest `waiting` job;
   - offline: the oldest `waiting` job whose source is `pick` or `zip`. `url` / `cloud` jobs are skipped and keep their
     order among themselves.
3. `pump()` also runs on every `connectivity:changed`. Back online, the first waiting network job starts within 5 s of
   the connection's return (2 s steadiness + immediate pump).
4. A waiting network job shown while offline reads "Waiting for connection" (`jobView`). It has Cancel and no Try again.

## Running a network job

| Host result | Outcome | Queue effect |
|---|---|---|
| `ok` | `done` | as spec 016 |
| `duplicate` | `duplicate` | as spec 016 ("Already in your library") |
| `cancelled` | `cancelled` | as spec 016 |
| `offline` (+ `downloadStarted`) | `connection-lost` | back to `waiting`; `attempts += downloadStarted ? 1 : 0`; at 3 → `failed connection_dropped` (Try again + Remove) |
| `server_unreachable`, `http_status`, `too_large`, `not_direct_file`, `scheme`, `unsupported_format` | `failed` | at once, never retried by itself (Story 2 sc. 5) |
| `cloud_account_unlinked` (restored cloud job, provider not linked) | `failed` | "Link your <provider> account again" + Remove |

Main guarantees with every `offline` result: the temp file / folder of that attempt is gone and no `books` row was
written (FR-007).

## Try again / Cancel / Remove

- Try again on a retryable failed job: spec 016's `retryJob`, the new job has `attempts: 0` (clarification 3).
- Cancel on a waiting network job: removed at once, nothing was downloaded.
- Remove = spec 016's dismiss of a finished job.

## Keeping jobs (FR-013)

- After every queue change the store calls `api.importQueue.save(toQueueSnapshot(queue))` (now on Desktop too).
  Desktop Main keeps only network jobs (data-model "Queue snapshot").
- At start, `startImportQueue()` loads the snapshot (Desktop too), restores the jobs in order (a running network job →
  `waiting`), and pumps once connectivity is known.
- A restored cloud job is checked against the linked providers before it runs, through the check registered with
  `registerLinkedProviderCheck` (the store never imports `host-adapters`, R11). Not linked → `failed
  cloud_account_unlinked`.

## Quit (spec 016 quit guard, FR-013)

- `import:reportActivity { running, waiting, network }`.
- The confirmation (Main, `tMain`) names local and network jobs separately. Its network part follows FR-016: "<n>
  books waiting for the connection will continue the next time Readmate is opened."
- On Quit, Main sends `import:cancelAll`. The renderer runs `suspendForQuit()`:
  1. it cancels waiting and running `pick` / `zip` jobs as in spec 016;
  2. it cancels the running network job in Main (`import:cancel` / `cloud:cancelDownload`) and puts it back to
     `waiting` WITHOUT counting an attempt;
  3. it saves the snapshot, then reports `running: 0`. Main waits for that for up to 3 s (spec 016).
- A system shutdown quits without asking. The snapshot saved after the last change is used.

## Startup sweep additions (`files/import-sweep.ts`)

- `{temp}/rb-import-*` files (URL downloads), older than 1 h.
- `{userData}/transcription-models/.partial-*` folders, at once.
- `{userData}/models/**/*.tmp.*` files (transformers.js writes in progress), at once.
- These come in addition to spec 016's sweep, and it still runs before the IPC handlers.
