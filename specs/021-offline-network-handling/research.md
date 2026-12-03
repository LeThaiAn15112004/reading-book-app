# Research: 021 — Working without a network connection

Every Technical Context unknown is resolved here. The inventory of the code was read on 2026-12-03:
`adapters/http-url-fetcher.ts`, `ipc/import.ipc.ts`, `ipc/cloud.ipc.ts`, `host-adapters/services/*`,
`host-adapters/external-libraries/composite-connector.ts`, `hooks/app/useLinkedLibraries.ts`,
`screens/Library/logic/useCloudSources.ts`, `translation/*`, `host-adapters/translation/*`,
`transcription/model-manager.ts`, core `app-models/import-queue.ts`, `hooks/library/importQueueStore.ts`,
`background/quit-guard.ts`, `files/import-sweep.ts`, core `app-models/book-opening.ts`. All paths below are relative to
`source/app/platforms/electron/` unless they start with `source/` or `core/`.

## What the code does today (gaps against the spec)

| Area | Today | Gap |
|---|---|---|
| Connectivity | Nothing. No `net.isOnline`, no `navigator.onLine` anywhere | FR-002 needs one state per host |
| URL fetch | ONE idle timer of 30 s covers both "no response" and "no data"; a failure is `network` / `timeout` with the raw `err.message` | FR-004 needs 15 s for no response; FR-005 bans technical text; offline is not told apart from a dead server |
| URL job in the queue | `runOne` → `import:fromUrl`; a network failure ends the job as `failed` (retryable) | FR-006: wait, retry by itself (3 attempts), never block local jobs |
| Cloud download | NOT in the import queue: `useCloudSources.download` calls `cloud:downloadAndImport` and shows a toast. `raceDownload` has the 30 s idle timer only; provider download services call the global `fetch` | Story 2 wants cloud jobs in the queue, waiting while offline; 15 s no-response limit |
| Cloud account | "Sync now" calls `link()` again, which runs `testConnection` and saves status `error` when it fails — offline, a linked account turns into an error (and `pullCatalog` saves `lastError`) | FR-009, Story 1 sc. 3 |
| Cloud tokens | `getValidAccessToken` returns the old token when the refresh fails; tokens are cleared only by `logout` / `revoke` | Already meets FR-009 on the Main side |
| Translation model | Downloaded implicitly by transformers.js on the first `translate` of a pair; offline it tries and fails with `NETWORK_UNAVAILABLE` after the fetch gives up | FR-008: never start offline; FR-004 limits; FR-007 cleanup |
| Speech model | `model-manager.ts` downloads file by file into `.partial-*` and deletes it on any failure; a network failure is reported as `MODEL_MISSING`; no timeout | FR-004 limits; offline refusal; FR-005 kind |
| Quit | `import:cancelAll` cancels every job, waiting ones included | FR-013: network jobs are kept |
| Desktop queue persistence | Only the phone has `api.importQueue` (`import-queue.json`) | FR-013 on Desktop |
| Startup sweep | `{tmp}/reading-book-*` folders older than 1 h; URL temp files are `{temp}/rb-import-*` FILES (not swept) | FR-007 / SC-002 after a quit or crash |
| Placeholder book | `not_available_offline` opening error offers Try again | FR-010: Try again only while online |

## R1 — Who owns the connectivity state

**Decision**: Main owns ONE state per Desktop app: `network/connectivity-monitor.ts` runs the pure reducer of core
`app-models/connectivity.ts`. It broadcasts the shown state to every renderer window on `connectivity:changed`. Its inputs:

- the **OS signal**: Electron `net.isOnline()`, polled every 2 s (a local call, no traffic). `false` means offline for
  certain; `true` is only a hint (Electron documents it like that, which matches FR-002);
- **real failures** from network operations: Main's own (URL fetch, cloud download, model downloads) and, through
  `connectivity:reportFailure`, the renderer's (the cloud file list is fetched in the renderer);
- **re-checks** (R2).

The renderer mirrors the state in `hooks/app/connectivityStore.ts`. It never decides by itself.

**Rationale**: every network operation except the cloud file list already runs in Main, and the tray and the quit
dialog are Main's too. A renderer-owned state would need a round trip for each Main download. `navigator.onLine` exists
only in the renderer and has the same "true is a hint" limit.

**Alternatives considered**: a renderer-owned state from `navigator.onLine` plus `online` / `offline` events (rejected:
Main's downloads would have to ask the renderer, and the mini-player window would be a second owner). Polling a server
all the time (rejected: FR-002 checks only while offline-by-failure, and the app never phones home while it is merely
online).

## R2 — Telling "offline" apart from "this server is down", and the re-check

**Decision**: a failure of kind `no-response` / `connection-lost` / `unreachable` does NOT flip the app at once. Main
runs a **reachability check** (`network/reachability-check.ts`). For `no-response`, the check starts 10 s into the wait
so its answer is ready when the 15 s limit expires.

- The check is a `HEAD` request to the fixed endpoints in core `config/network.ts` (`CONNECTIVITY_CHECK_URLS`:
  `https://huggingface.co/` and `https://graph.microsoft.com/`, hosts the app already contacts for models and OneDrive).
  It uses `credentials: 'omit'`, `cache: 'no-store'`, no custom headers, no query and no body, so it carries no user,
  book or account data. Any HTTP response within 5 s counts as success.
- Check fails → the state becomes `offline` with reason `network-failure`, and the operation ends as `offline` (it
  waits, FR-006).
- Check succeeds → only that server is unreachable. The operation ends as `refused` with the reason "couldn't reach
  this server" (FR-005). It never waits and is never retried by itself, and the app stays online.
- While the reason is `network-failure` and the OS says online, Main re-checks every 30 s and at every change of the
  OS signal. The first success returns the state to online. An OS `offline` stops the re-checks until the OS reports
  online again (FR-002).

**Rationale**: a mistyped domain (`ENOTFOUND`) or one dead site must not switch the whole app offline and leave a job
waiting forever. With the check, "one real network failure switches the app" (clarification 4) applies only when
nothing is reachable, which is what the spec means by a dead connection.

**Alternatives considered**: flip on any failure (rejected: false offline, plus a URL job that waits forever for a
dead site). Captive-portal detection over plain HTTP (rejected: the app allows only HTTPS; a portal breaks TLS, so the
HTTPS check fails, which is the right answer). A Google `generate_204` endpoint (rejected: it adds a third party the app
does not otherwise contact).

## R3 — One guarded fetch for every download (15 s / 30 s, failure kinds)

**Decision**: `network/guarded-fetch.ts` (no `electron` import, so the translation worker can use it too) wraps the
global `fetch`:

- an abort after **15 s without response headers** → `no-response`;
- the body re-arms a **30 s no-data** timer on each chunk; expiry or a stream error after the headers →
  `connection-lost` (FR-004);
- connect-level errors (`ENOTFOUND`, `ECONNREFUSED`, `ECONNRESET`, `ENETUNREACH`, `EAI_AGAIN`, `UND_ERR_*`) →
  `unreachable`;
- HTTP status ≥ 400 → `refused` with the status; caller cancel → `cancelled`.

Every failure is a `NetworkFailure { kind, httpStatus?, started }`, where `started` = response headers were received.
It is thrown as `NetworkFailureError`, a plain class defined in core `app-models/network-failure.ts` (not in
`platforms/electron/`), so the shared UI (`useCloudSources`) and the cloud connector can recognise it without importing
Desktop host code (dependency rules R7 / R11).
It goes through R2 before the caller sees its final kind. The four spec kinds of FR-005 map as `offline` (`no-response`
/ `connection-lost` / `unreachable` confirmed by R2), `timeout` (reported to the reader as offline, since that is what
it means for them), `refused`, and `not-a-book` (the import pipeline's own checks).

Used by `HttpUrlFetcher` (replaces its single idle timer), the three provider download services (new optional
`fetchImpl`, default guarded), `model-manager.ts` (its existing `fetchFile` seam) and transformers.js
(`env.fetch = guardedFetch` in the worker, R7). `raceDownload` keeps its cancel and abandon logic; its own idle timer is
removed because the guarded fetch now owns both limits.

**Rationale**: one implementation of the two limits and one classification, testable with a local HTTP server in a
spike.

## R4 — The import queue while offline (FR-006, clarifications 1 and 3)

**Decision** (core `app-models/import-queue.ts`, pure):

- `nextToRun(queue, { online })`: the oldest `waiting` job that can run now. While offline a `url` / `cloud` job is
  skipped, so a local file (`pick`, `zip`) behind it runs at once. Online, the order is the plain queue order. There is
  still one job at a time overall.
- "Waiting for connection" is a **view** of a `waiting` network job while offline (`jobView`), not a separate stored
  state. A network job interrupted by a lost connection goes back to `waiting`. Nothing else changes, so the queue
  logic, Cancel and placeholders of spec 016 stay as they are.
- `ImportJob.attempts` counts download attempts that actually started (`NetworkFailure.started`, or a `done` /
  refused outcome). A new outcome `{ kind: 'connection-lost'; started }` returns the job to `waiting`, adding 1 to
  `attempts` when `started` is true. When `attempts` reaches 3 the job ends `failed` with code `connection_dropped`
  (retryable; "couldn't be added because the connection kept dropping", Try again + Remove). Waiting does not count.
  `retryJob` creates the new job with `attempts: 0` (clarification 3).
- The store's `pump()` re-runs on every connectivity change. A connection that returns starts the first waiting job
  within 5 s: the change is pushed, and the 2 s steadiness rule (R10) delays it by 2 s.

**Rationale**: a derived view keeps the snapshot format and every existing transition intact; only `nextToRun`,
`finishJob` and `retryJob` learn one more thing each.

## R5 — Cloud imports join the queue

**Decision**: a cloud file chosen in the Cloud Sources panel becomes a queue job. The source carries everything Main
needs to download it without the renderer's catalog entry, and nothing secret:
`{ kind: 'cloud'; provider; externalId; title; formatHint; remoteRef?; sizeBytes? }`. `remoteRef` is Dropbox's file
path, the only provider whose download address is not derived from `externalId`; it is not a token. `runOne` calls
`cloud:downloadAndImport` with an entry rebuilt from those fields, Cancel calls `cloud:cancelDownload`, and the
`cloud:downloadProgress` events update the running job. The panel's per-row spinner and toasts go away in favour of
the queue card, exactly like URL imports in spec 016. A job restored after relaunch whose provider is no longer linked
ends `failed` with `cloud_account_unlinked` ("Link your <provider> account again", Remove; never retried by itself;
FR-013). The queue store does NOT import the cloud connector (`host-adapters`, R11) to know which providers are linked:
it exposes `registerLinkedProviderCheck(fn: (provider) => Promise<boolean>)`, the same pattern as
`registerZipJobRunner`. The cloud code that already reads link status (`useLinkedLibraries`, the R11 exception) registers
it at app start. With no check registered, a restored cloud job waits (treated as linked) until one is.

**Rationale**: Story 2 needs cloud jobs to wait and to survive a relaunch, which only the queue does. Keeping the
panel's own download path next to it would be a second import UI with different rules.

## R6 — Keeping network jobs across launches on Desktop (FR-013, clarification 3)

**Decision**:

- New Desktop channels `importQueue:load` / `importQueue:save` back the same `api.importQueue` group the phone has. The
  file is `{userData}/import-queue.json`, written atomically through `prefs/json-prefs-file.ts`. Main validates every
  job (`url` must be `https:`; `cloud` must have a known provider and bounded strings), keeps at most 200 jobs, and
  **drops `pick` / `zip` jobs**: a Desktop pick id does not survive a restart, and spec 016 never kept them.
- The snapshot gets an optional `attempts` per job, so the format stays `version: 1` (older files read as
  `attempts: 0`).
- `fromQueueSnapshot`: a network job that was `running` comes back as `waiting` (its partial download was removed by
  the startup sweep, R8), with its attempts. A running `pick` keeps spec 016's `interrupted` (phone).
- Quit: the quit guard still counts every waiting or running job. Its message names the network jobs separately: they
  "will continue the next time Readmate is opened". On Quit, `import:cancelAll` becomes **suspend for quit** in the
  renderer: local jobs are cancelled as in spec 016. The running network job is cancelled in Main (its temp is removed
  by the fetcher) and set back to `waiting` without counting an attempt. Waiting network jobs stay. The snapshot is
  saved before the renderer reports `running: 0`, inside spec 016's 3 s wait. A system shutdown still quits without
  asking; the last saved snapshot already holds the jobs, because it is saved after every change.

## R7 — Translation model: refuse offline, limits, cleanup

**Decision**:

- `translate` requests carry `allowDownload` (Main sets it from the connectivity state). In the worker, before loading,
  `ModelRegistry.is_pipeline_cached('translation', modelId, { dtype: 'q8' })` (transformers.js 4.3.2) answers from the
  cache folder without network once `config.json` is cached. If the model is not cached and `allowDownload` is false,
  the worker answers the new code `MODEL_DOWNLOAD_OFFLINE` without touching the network (Story 1 sc. 2, FR-008). If it
  is cached, the load runs with `local_files_only: true` whatever the state, so a downloaded pair never touches the
  network (Story 3 sc. 2).
- `env.fetch = guardedFetch` gives the download the 15 s / 30 s limits. A guarded failure surfaces as
  `NETWORK_UNAVAILABLE`, and Main reports it to the monitor (R2).
- Cleanup: transformers.js writes each file through `*.tmp.<pid>.<rand>` and a rename, so files are never half
  written, but an interrupted download leaves the model folder with only some of its files. When a load that was
  downloading ends with `NETWORK_UNAVAILABLE` / `ABORTED`, Main removes `{userData}/models/<org>/<name>` (the folder
  Settings → Storage removes). That happens after the worker is idle, through the existing `releaseTranslationWorker()`
  path. The startup sweep also removes stray `*.tmp.*` files under `{userData}/models` (FR-007, SC-002).
- The popover shows `MODEL_DOWNLOAD_OFFLINE` and `NETWORK_UNAVAILABLE` with the three-part wording (FR-016). Its "Try
  again" is disabled while offline and enables by itself (clarification 2).

**Alternatives considered**: a "complete" marker file per model (rejected: `is_pipeline_cached` already answers from
the library's own file list). Terminating the worker on a stalled download (rejected: the guarded fetch aborts the
request itself, and terminating a thread inside ONNX Runtime crashes the app, as spec 004 found).

## R8 — Speech model and the startup sweep

**Decision**: `transcription:downloadModel` keeps its order (`FEATURE_DISABLED`, then the decoder probe), then refuses
while offline with `NETWORK_UNAVAILABLE` (a new member of core `TranscriptionErrorCode`; it no longer reports a network
failure as `MODEL_MISSING`). The manager's `fetchFile` becomes `guardedFetch`. The manager already deletes its
`.partial-*` folder on any failure. The startup sweep (`files/import-sweep.ts`) additionally removes `{temp}/rb-import-*`
files, `{userData}/transcription-models/.partial-*` folders and `{userData}/models/**/*.tmp.*` files left by a crash or
quit. The 1 h age guard still applies to `{tmp}` entries only, since other app instances could share the OS temp
folder; userData leftovers are removed at once because only this app writes there.

## R9 — Cloud panel offline (FR-003, FR-009, Story 1 sc. 3)

**Decision**:

- `CloudSourcesHub` and the provider entries of the Cloud Sources menu (`AppMenubar`) read the connectivity store.
  Offline, each provider entry stays visible, disabled, with "Needs an internet connection to see your files on
  <provider>". A linked account stays "linked" with "You're offline — files can't be listed". "Link an account" and
  "Sync now" are disabled with the reason. A list already on screen stays, marked "You're offline — this list may be
  out of date", and its rows can still be queued (Story 2 sc. 1). Lists live in React state only and are never
  persisted, so no list from an earlier session can appear (FR-003).
- `sync` no longer calls `link()` (it re-ran `testConnection` and saved `error`). It refreshes the token and pulls the
  catalog. A pull that fails with a network kind reports the failure to Main and does NOT write `lastError` or change
  the status. Only a provider refusal (401 / 403 after a refresh) marks the account as needing to be linked again.
- Renderer catalog requests get a 15 s abort (`AbortSignal.timeout`) and are classified with the same core rule
  (`classifyFetchError`) as Main's.

- **Import dropdown** (FR-003, analysis decision 2026-12-03): `components/import/ImportMenu.tsx` becomes ONE "Import"
  button with a dropdown on every width; today the wide layout shows separate buttons and only the narrow one has a
  dropdown. The dropdown lists Add file, From URL, Audiobook ZIP (when `features.audiobookZipImportEnabled`) and
  Google Drive / Dropbox / OneDrive. A cloud entry calls a new `onFromCloud(provider)` prop, which `LibraryTopBar` /
  `LibraryEmptyState` wire to the Library's `onStubNav('cloud-<provider>')` (the same path the Cloud Sources menu
  uses). A provider this build does not offer shows `cloudProviderUnavailableLabel`. The dropdown is a `menu` with
  `menuitem`s: arrow keys, Esc closes, focus returns to the button. The Mobile host keeps its single "Add file" button
  (no URL or cloud there). The Cloud Sources menu (`AppMenubar`) keeps its own provider entries with the same offline
  marks.

## R10 — Steadiness, the notice and announcements (FR-011, FR-015)

**Decision**:

- Core reducer: a raw change becomes the **shown** state only after it has held for 2 s (edge case "flaps"). Main
  broadcasts only shown changes, so waiting jobs start at most once per return and the marks never flicker.
- `hooks/app/connectivityNoticeStore.ts` turns each shown change into at most one notice, and only when the queue has
  URL / cloud jobs running or waiting (model downloads are never counted, FR-015). The text comes from core
  `app-models/connectivity-notice.ts` (counts → catalogue key + params). `components/chrome/ConnectivityNotice.tsx` is
  mounted once in `App.tsx`: a `role="status"` / `aria-live="polite"` region that never takes focus, closes itself
  after 6 s and has a close button (44 × 44 on the phone, FR-011). A model download that stopped shows its reason in
  its own panel and is not counted in the notice (FR-015).

## R11 — Online-only book files (FR-010)

**Decision**: `ReaderOpeningScreen` disables "Try again" for `not_available_offline` while the shown state is offline,
with the note "It can be opened once you're back online". It enables it by itself on the change. The book never opens
without the reader's tap. Core `book-opening.ts` gets `isActionEnabled(action, cause, { online })` so both hosts share
the rule. `actionsFor` is unchanged.

## R12 — Wording (FR-012, FR-016, SC-007)

**Decision**: a new catalogue area `source/core/src/i18n/catalogue/{en,vi}/network.ts` holds every offline text. Each
message is one string with the three parts in order. A short label (parts 1–2) is paired with a `detail` key that
holds part 3. A core test `tests/i18n/offline-wording.test.ts` checks that every `network.*` value in both languages
has no `error` / `failed` / `lỗi` / `thất bại` and that every non-label message has three sentences or clauses (the
test splits on the separators used). It also checks the reassurance "books still open as usual" appears only in
`network.queue.*` and `network.cloud.panel.*`. Vietnamese follows the spec 012 glossary (no "bạn"), which
`tests/i18n/glossary-anchors.test.ts` already enforces.

## R13 — The phone

**Decision**: `api.connectivity` is an **optional** group (like `importQueue`). The Mobile bridge does not provide it,
and the shared UI treats a missing group as "online, nothing to show". The phone has no N1–N5 (`NOT_AVAILABLE_ON_PLATFORM`),
so nothing changes there. FR-014 applies when one ships, and the core rules are already shared for that.

## R14 — How it is checked

**Decision**:

- **core vitest**: connectivity reducer (steadiness, re-check schedule, OS offline stops checks), failure
  classification, queue (`nextToRun` offline, attempts, `connection-lost`, retry reset, snapshot `attempts`, restored
  running network job), notice text, `isActionEnabled`, wording test.
- **Spikes** (Desktop Main has no test runner):
  - `spike:network:main`: guarded fetch against a local HTTP server that never answers, stalls mid-body, resets, or
    answers 404 or HTML. It also covers the monitor with a fake `net.isOnline` and a fake check, the URL fetcher and
    speech-model cleanup, the startup sweep, and `importQueue:save` validation.
  - `spike:network:queue`: the real `importQueueStore` with a fake host and a fake connectivity source. It covers local
    jobs passing waiting ones, 3 attempts, retry reset, quit suspend, and restore.
- **Manual** device runs in [quickstart.md](./quickstart.md): real Wi-Fi off, a captive portal (a hosts-file black
  hole), a OneDrive online-only file.

## R15 — Desktop baseline

Every Main file this feature touches is listed with its reason in `source/scripts/desktop-main-changes.json`, so
`npm run check:desktop-baseline` stays green. No SQLite migration is needed: the queue file is JSON and no table changes.
