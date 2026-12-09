---

description: "Task list for 021 — Working without a network connection"
---

# Tasks: 021 — Working without a network connection

**Input**: Design documents from `specs/021-offline-network-handling/` (spec.md, plan.md, research.md R1–R15,
data-model.md, contracts/connectivity-ipc.md, contracts/import-queue-offline.md, contracts/offline-ui.md, quickstart.md)

**Prerequisites**: plan.md, spec.md (US1–US4), research.md, data-model.md, contracts/

**Tests**: requested by the plan ("Testing": core vitest, the new spikes `spike:network:main` / `spike:network:queue`,
the spec 016 / 017 spikes unchanged, manual runs M1–M14). Within each phase the test tasks come before the code they
cover and must fail first.

**Organization**: by user story. US1 and US2 are both P1. US1 (labels, refusals, fast failure that flips the app
offline) is the MVP. US2 builds on US1's verdicts from the URL fetcher. US3 and US4 depend only on the Foundational
phase plus the US1 tasks named in "Dependencies".

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1 … US4 (spec.md); Setup, Foundational and Polish tasks carry none
- Paths are from the repository root. Abbreviations:
  - `CORE` = `source/core/src`
  - `CORE_TESTS` = `source/core/tests`
  - `MAIN` = `source/app/platforms/electron`
  - `APP` = `source/app`
  - `I18N` = `source/core/src/i18n/catalogue/{en,vi}`

## Rules that hold for every task

- FR-001: nothing outside N1–N5 changes or shows a network message. After a task touching the import queue or the
  opening screen, `npm run spike:import:queue`, `spike:import:cleanup` and `spike:open:limits` stay green.
- Every Main-process file change is recorded, with its reason ("spec 021 …"), in
  `source/scripts/desktop-main-changes.json` in the SAME task (`npm run check:desktop-baseline`).
- Core stays pure (R1–R3): no timers, no `fetch`, no DOM in `CORE`; time comes in as `now`.
- New IPC touches the four places together (`MAIN/ipc/channels.ts`, `MAIN/ipc/<feature>.ipc.ts`, `MAIN/preload.ts`
  typed by `MAIN/ipc/api-types.ts`, `APP/bridge/<feature>.ts`); Main validates every input; DTOs are plain objects.
- Every offline text is in `I18N/network.ts` (or `main-messages.ts` for Main), English + Vietnamese, FR-016 three-part
  pattern, no "error" / "failed" / "lỗi" / "thất bại" for a missing connection, spec 012 glossary (no "bạn"). Use
  `useT()` / `getT()` / `tMain()`. User data (titles, URLs, provider names) is passed as params.
- No raw `Error.message` reaches the reader (FR-005).
- The reachability check sends no user, book or account data: `HEAD`, `credentials: 'omit'`, `cache: 'no-store'`, no
  custom header, no query, no body.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: constants, the empty catalogue area and the spike entry points everything else plugs into.

- [X] T001 [P] Create `CORE/config/network.ts` exporting the limits of the spec as named constants:
  - `NO_RESPONSE_LIMIT_MS = 15_000`, `NO_DATA_LIMIT_MS = 30_000`
  - `RECHECK_INTERVAL_MS = 30_000`, `STEADY_MS = 2_000`
  - `REACHABILITY_TIMEOUT_MS = 5_000`, `REACHABILITY_START_AFTER_MS = 10_000`
  - `MAX_DOWNLOAD_ATTEMPTS = 3`, `OS_POLL_MS = 2_000`
  - `NOTICE_DISMISS_MS = 6_000`, `MAX_KEPT_NETWORK_JOBS = 200`
  - `CONNECTIVITY_CHECK_URLS = ['https://huggingface.co/', 'https://graph.microsoft.com/'] as const`

  Re-export it from `CORE/config/index.ts`.
- [X] T002 [P] Create the catalogue area `network`:
  - add `I18N/network.ts` (en is the reference, vi the same shape) with the empty groups `label`, `queue`, `cloud`,
    `translate`, `speech`, `opening`, `notice`;
  - register it as `network` in `source/core/src/i18n/catalogue/en/index.ts` and `.../vi/index.ts`;
  - `npm run sdk:typecheck` must pass.
- [X] T003 [P] Add the scripts to the root `package.json`, following the pattern of `spike:import:queue` (`cd
  source/app/platforms/electron && node --experimental-transform-types --import
  ./spikes/pdf-annotations/register-alias.mjs …`):
  - `"spike:network:main"` → `spikes/network/run-network-main.mjs`;
  - `"spike:network:queue"` → `spikes/network/run-network-queue.mjs`.

  Create both files as runnable stubs that print "no scenario yet" and exit 0. Create
  `MAIN/spikes/network/README.md` listing the scenarios each will hold (from quickstart.md "Automated").

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the one connectivity state (Main), the guarded fetch and the renderer mirror. No user story can start
before this phase is done.

### Tests for the foundation ⚠️ (write first, they must fail)

- [X] T004 [P] Write `CORE_TESTS/app-models/connectivity.test.ts` for the reducer of data-model "Connectivity state".
  Each case:
  - starts online, `shown = online`;
  - `os-changed(offline)` → `raw = offline`, `reason = 'os-signal'`, `nextCheckAt = null`, and `shown` changes only at
    `tick` ≥ 2 s later (effect `broadcast` once);
  - a change that reverts within 2 s never changes `shown` and never broadcasts;
  - `operation-failed` while `os = online` → `reason = 'network-failure'`, `nextCheckAt = now + 30 s`;
  - `tick` at `nextCheckAt` emits `check`, `check-failed` re-arms +30 s, `check-succeeded` → online, `reason = null`,
    `nextCheckAt = null`;
  - `os-changed(offline)` during network-failure clears `nextCheckAt` (no check while the OS says offline);
  - `os-changed(online)` with `reason = 'network-failure'` emits an immediate `check`;
  - `os-changed(online)` with `reason = 'os-signal'` → `raw = online`.
- [X] T005 [P] Write `CORE_TESTS/app-models/network-failure.test.ts` for `classifyFetchError`:
  - errors whose `code` / `cause.code` is `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED`, `ECONNRESET`, `ENETUNREACH`,
    `EHOSTUNREACH`, `ETIMEDOUT`, `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_SOCKET` → `unreachable`;
  - `AbortError` with reason `no-response` → `no-response`, with reason `no-data` → `connection-lost`;
  - `TypeError('fetch failed')` with no cause → `unreachable`;
  - anything else → `unreachable`.

  Also test `verdictOf(failure, reachable: boolean)`: `refused` / `cancelled` pass through; `no-response` /
  `connection-lost` / `unreachable` → `offline` when `reachable = false`, else `refused` with reason
  `server_unreachable`.

### Core

- [X] T006 [P] Implement `CORE/app-models/connectivity.ts` exactly as data-model "Connectivity state": the types
  `ConnectivityState`, `ConnectivityEvent` (`os-changed`, `operation-failed`, `check-succeeded`, `check-failed`,
  `tick`), `ConnectivityEffect` (`broadcast`, `check`), `initialConnectivity(now, os)` and
  `reduceConnectivity(state, event, now) → { state, effects }`, using the constants of T001. Make T004 pass.
- [X] T007 [P] Implement `CORE/app-models/network-failure.ts`: the types `NetworkFailureKind` (`'no-response' |
  'connection-lost' | 'unreachable' | 'refused' | 'cancelled'`), `NetworkFailure = { kind; httpStatus?: number;
  started: boolean }` and `NetworkVerdict`, the plain class `NetworkFailureError extends Error { readonly failure:
  NetworkFailure }` (with `isNetworkFailureError(e)`), plus `classifyFetchError(error, abortReason?)` and
  `verdictOf(failure, reachable)`. The error class lives HERE, in core, so the shared UI and the cloud connector can
  catch it without importing `platforms/electron/` (dependency rules R7 / R11). Make T005 pass.
- [X] T008 Export T006 / T007 from `CORE/app-models/index.ts` (and `CORE/index.ts` if app-models is re-exported there);
  `npm run sdk:typecheck`.

### Main: guarded fetch, reachability check, monitor

- [X] T009 [P] Create `MAIN/network/guarded-fetch.ts` with NO `electron` import (the translation worker imports it).
  `guardedFetch(input, init?, opts?: { noResponseMs?; noDataMs?; signal? }) → Promise<Response>` wraps
  `globalThis.fetch`:
  - it aborts with reason `no-response` when the headers have not arrived after `noResponseMs` (default
    `NO_RESPONSE_LIMIT_MS`);
  - it returns a `Response` whose body is a re-wrapped stream that aborts with reason `no-data` when no chunk arrives
    for `noDataMs` (default `NO_DATA_LIMIT_MS`), re-armed per chunk;
  - every failure is thrown as core's `NetworkFailureError` (import from `@core`; do NOT define an error class in this
    file), classified by `classifyFetchError`, with `started` = headers received;
  - HTTP status ≥ 400 is NOT thrown here (callers decide);
  - a caller abort (`opts.signal` or `init.signal`) → kind `cancelled`.

  Also export `onFailureObserved(listener)` so the monitor can hear failures without a dependency cycle.
- [X] T010 [P] Create `MAIN/network/reachability-check.ts`: `checkReachable(fetchImpl = globalThis.fetch) →
  Promise<boolean>`. It sends `HEAD` in parallel to every `CONNECTIVITY_CHECK_URLS` entry with `credentials: 'omit'`,
  `cache: 'no-store'`, `redirect: 'manual'`, no headers and a 5 s abort (`REACHABILITY_TIMEOUT_MS`), and resolves
  `true` at the first ANY HTTP response (any status), `false` when all fail. No `electron` import.
- [X] T011 Create `MAIN/network/connectivity-monitor.ts`, which owns the timers and runs `reduceConnectivity`:
  - polls `net.isOnline()` every `OS_POLL_MS`, dispatching `os-changed` only on change;
  - ticks every 1 s while `raw !== shown` or `nextCheckAt` is set (no timer otherwise);
  - runs `checkReachable()` for the effect `check`, at most one in flight;
  - broadcasts `ConnectivityChannels.changed` to every `BrowserWindow` whose `webContents` is not destroyed, on the
    effect `broadcast`.

  Exports:
  - `startConnectivityMonitor()`, `stopConnectivityMonitor()`, `getConnectivity(): ConnectivityDto`,
    `isOnline(): boolean` (shown state);
  - `resolveFailure(failure: NetworkFailure) → Promise<NetworkVerdict>`: for `no-response` / `connection-lost` /
    `unreachable` it runs a check (or joins the one in flight). Unreachable → dispatch `operation-failed`, verdict
    `offline`; reachable → verdict `refused` (`server_unreachable`). `cancelled` / `refused` pass through.
  - `startEarlyCheck()`, for callers that have waited `REACHABILITY_START_AFTER_MS` without a response (research R2).

  Inject `now`, `isOnlineFn`, `checkFn` and a timer factory for the spike. Record the file in
  `desktop-main-changes.json`.
- [X] T012 Add to `MAIN/ipc/channels.ts` a `ConnectivityChannels` group (`get: 'connectivity:get'`, `changed:
  'connectivity:changed'`, `reportFailure: 'connectivity:reportFailure'`) and to `MAIN/ipc/api-types.ts`:
  - `ConnectivityDto = { state: 'online' | 'offline'; reason: 'os-signal' | 'network-failure' | null; since: number }`;
  - the OPTIONAL group `connectivity?: { get(): Promise<ConnectivityDto>; onChanged(cb): () => void;
    reportFailure(kind: 'no-response' | 'connection-lost' | 'unreachable'): Promise<{ ok: boolean }> }` on
    `DesktopApi` (optional because the phone has none, research R13).

  Record both files in `desktop-main-changes.json`.
- [X] T013 Create `MAIN/ipc/connectivity.ipc.ts`:
  - `registerConnectivityIpc()` handles `get` → `getConnectivity()`;
  - `reportFailure` validates `kind` against the three allowed values (else `{ ok: false }`), calls
    `resolveFailure({ kind, started: false })` without awaiting, and returns `{ ok: true }`. At most one report is
    accepted per 5 s.

  Register it in `MAIN/ipc/index.ts` (`registerAllIpcHandlers`) and record both files.
- [X] T014 Expose `connectivity` in `MAIN/preload.ts` for the MAIN window only: `get`, `onChanged` (subscribes to
  `connectivity:changed`, returns unsubscribe) and `reportFailure`. Do NOT add it to the mini-player preload branch
  (`--readmate-window=mini-player`). Record the file.
- [X] T015 Start the monitor in `MAIN/main.ts` after the startup sweep and before the windows are created
  (`startConnectivityMonitor()`), and stop it on quit. Nothing may wait for the network at launch (edge case "offline at
  launch"). Record the file.
- [X] T016 [P] Create `APP/bridge/connectivity.ts` (`connectivityApi.get/onChanged/reportFailure`; when `api.connectivity` is
  absent: `get` → `{ state: 'online', reason: null, since: 0 }`, `onChanged` → no-op unsubscribe, `reportFailure` →
  `{ ok: false }`) and re-export from `APP/bridge/index.ts`. Make sure `APP/platforms/api.electron.ts` passes the group
  through (it is the only reader of `window.api`, R9).
- [X] T017 Create `APP/hooks/app/connectivityStore.ts` (zustand, module-level), the renderer mirror:
  - state `{ state: 'online' | 'offline'; reason; since; known: boolean }`;
  - `startConnectivity()` seeds it from `connectivityApi.get()` once and subscribes to `onChanged`;
  - selectors `useIsOnline()` and `getIsOnline()`.

  Call `startConnectivity()` once from `APP/App.tsx` (only for the main window; the mini-player root does not mount
  `App`).
- [X] T018 Fill `MAIN/spikes/network/run-network-main.mjs` with its first scenarios, against a local `http.createServer`
  on `127.0.0.1` (random port), using shortened limits via `opts` plus ONE real-time run with the defaults:
  - (a) the server never sends headers → `NetworkFailureError` kind `no-response` at 15 s ± 1 s, `started: false`;
  - (b) headers then silence → `connection-lost`, `started: true`;
  - (c) socket destroyed mid-body → `connection-lost`;
  - (d) port closed → `unreachable`;
  - (e) a 404 passes through as a `Response`;
  - (f) a caller abort → `cancelled`;
  - (g) `checkReachable` with a fake fetch: all fail → false, one 500 → true;
  - (h) the monitor with fake `isOnlineFn` / `checkFn` / clock follows the T004 table end to end, including "OS
    offline → no check".

  The spike exits 1 on any failed scenario.

**Checkpoint**: `npm run sdk:test`, `npm run typecheck`, `npm run spike:network:main` green. The renderer knows the
shown state; nothing is visible yet.

---

## Phase 3: User Story 1 — Know before trying, never wait for nothing (Priority: P1) 🎯 MVP

**Goal**: every N1–N4 entry point says it needs a connection before anything starts. A dead connection fails within
15 s with the offline explanation and flips the whole app offline. Everything comes back by itself within 5 s.

**Independent Test**: Wi-Fi off → the Import button's dropdown (From URL marked, cloud entries disabled), URL dialog, Cloud Sources menu and panel, Translate on a never-used
pair, Transcribe / Settings → Storage speech models each show the offline explanation without starting anything; Wi-Fi
on → all available again within 5 s without restart (quickstart M1, M5, M6, M9).

### Tests for User Story 1 ⚠️ (write first, they must fail)

- [X] T019 [P] [US1] Write `CORE_TESTS/i18n/offline-wording.test.ts` (SC-007, research R12):
  - for `en` and `vi`, walk every string under `network.*`, plus the keys `main.messages.import.quitConfirm.network*`
    added in US2;
  - assert none matches `/\berror\b|\bfailed\b|lỗi|thất bại/i`;
  - assert every key NOT ending in `Label` or `Short` has three parts separated by the catalogue's separator ` — `;
  - assert the reassurance phrase key appears only under `network.queue.*` and `network.cloud.panel.*`;
  - assert `en` and `vi` have the same key set.
- [X] T020 [P] [US1] Extend `MAIN/spikes/network/run-network-main.mjs` with the URL fetcher scenarios, using a
  monitor whose `checkFn` is scripted:
  - (i) a server that never answers + check fails → `fetch` throws `UrlFetchError` code `offline`, `downloadStarted:
    false`, after ≈ 15 s, and the monitor's raw state is offline (`reason = 'network-failure'`);
  - (j) the same with check succeeding → code `server_unreachable`, state stays online;
  - (k) an HTML page → `not_direct_file` (unchanged);
  - (l) a 404 → `http_status` with a message from `tMain` (no raw text).

### Implementation for User Story 1

- [X] T021 [P] [US1] Fill `I18N/network.ts` (en + vi) with the US1 texts of contracts/offline-ui.md, each a
  three-part sentence (part 1 — part 2 — part 3) or a `…Label` / `…Short` label (parts 1–2) with its `…Detail`
  (part 3):
  - `label.needsConnection`;
  - `url.dialogOffline` ("The book can't be downloaded right now — it needs an internet connection — it will be added
    when you're back online");
  - `cloud.entryLabel` / `cloud.entryDetail` (param `provider`);
  - `cloud.panel.offlineList`, `cloud.panel.staleList`, `cloud.panel.linkDisabled`, `cloud.panel.reassurance`;
  - `translate.needsDownload` (params `pair`) and `translate.tryAgainOffline`;
  - `speech.needsDownload` and `speech.downloadDisabled`.

  vi follows the glossary (no "bạn"). T019 must pass for these keys.
- [X] T022 [US1] Switch `MAIN/adapters/http-url-fetcher.ts` to `guardedFetch`:
  - remove the single `DOWNLOAD_IDLE_TIMEOUT_MS` timer (keep the export only if other modules still import it,
    otherwise move the cloud caller to `NO_DATA_LIMIT_MS`);
  - call `startEarlyCheck()` 10 s into a request that has no headers yet;
  - map every `NetworkFailureError` through `resolveFailure()`: verdict `offline` → new `UrlFetchErrorCode 'offline'`
    carrying `downloadStarted = failure.started`; `refused` → `'server_unreachable'`; `cancelled` → `'cancelled'`;
  - replace the raw `err.message` fallbacks and the English literals (`Download failed (HTTP …)`, `Redirect without
    Location`, `URL does not point to a direct file`, `File exceeds the maximum download size`) with `tMain` keys in
    `I18N/main-messages.ts` (en + vi);
  - keep the temp-file removal on every failure path (FR-007).

  Record the file.
- [X] T023 [US1] In `MAIN/ipc/import.ipc.ts` `importFromUrl`: return `importFailure('offline', tMain(…))` with
  `downloadStarted` for code `offline`, and `importFailure('server_unreachable', tMain(…))` for that code. Add
  `downloadStarted?: boolean` to `ImportResult` and `'offline' | 'server_unreachable' | 'connection_dropped' |
  'cloud_account_unlinked'` to `ImportErrorCode` in `MAIN/ipc/api-types.ts`. Mirror the two new codes in
  `CORE/app-models/import-client.ts` if it lists codes. Record the files.
- [X] T024 [US1] Turn the Import control into ONE "Import" button with a dropdown (FR-003, research R9 "Import
  dropdown"):
  - in `APP/components/import/ImportMenu.tsx`, remove the separate wide-viewport buttons and use the dropdown (today's
    `ImportDropdown`, generalised) on every width, for both sizes `md` (top bar) and `lg` (empty state);
  - the button label is a new `import.menu.importButton` ("Import" / vi per glossary);
  - entries, in order: Add file, From URL, Audiobook ZIP (only when `features.audiobookZipImportEnabled`; keep its
    spinner / progress label), then a separator, then Google Drive / Dropbox / OneDrive. Product names are not
    translated (`// i18n-ignore: product name`). A provider this build does not offer is disabled with
    `cloudProviderUnavailableLabel` from `APP/hooks/app/cloudProviderAvailabilityStore.ts`;
  - add a prop `onFromCloud: (provider: 'google_drive' | 'dropbox' | 'onedrive') => void`. In
    `APP/screens/Library/components/layout/LibraryTopBar.tsx` and `LibraryEmptyState.tsx`, wire it to the Library's
    `onStubNav('cloud-google-drive' | 'cloud-dropbox' | 'cloud-onedrive')` (the same path `AppMenubar` uses), passed
    down from `useLibraryScreen`;
  - keyboard and ARIA: `aria-haspopup="menu"` + `aria-expanded` on the button; `role="menu"` / `menuitem`; Up / Down
    move; Enter / Space choose; Esc and an outside click close; focus returns to the button; `focus-ring` utility;
  - offline (`useIsOnline()`): From URL stays enabled with the `network.label.needsConnection` mark (visible text +
    icon, not colour only, detail in `aria-describedby`). Each cloud entry stays visible, `aria-disabled="true"`, not
    activatable, with `network.cloud.entryLabel` / `entryDetail` (param = provider display name). Add file / ZIP are
    unchanged;
  - the Mobile host branch (single "Add file" button) is unchanged.

  Also, in `APP/components/import/ImportUrlDialog.tsx`, offline, show `network.url.dialogOffline` above the Add button;
  Add still queues the job (Story 1 sc. 1). Add `import.menu.importButton` (+ an aria label) to
  `I18N/import.ts` (en + vi).
- [X] T025 [P] [US1] In `APP/components/chrome/AppMenubar.tsx`, the Cloud Sources provider entries
  (`cloud-google-drive` / `cloud-dropbox` / `cloud-onedrive`) offline stay in the menu with `aria-disabled="true"`,
  cannot be activated, and show `network.cloud.entryLabel` with `entryDetail` (param = the provider's display name).
  They are never hidden (FR-003).
- [X] T026 [US1] Make the cloud account survive offline (FR-009, research R9):
  - in `APP/screens/Library/logic/useCloudSources.ts`, `sync()` no longer calls `link()`. It gets the token
    (`cloudApi.getAccessToken`) and calls `pullCatalog`. When offline it does nothing and returns.
  - In `MAIN/host-adapters/external-libraries/composite-connector.ts` `pullCatalog`, a failure classified (core
    `classifyFetchError`) as `no-response` / `connection-lost` / `unreachable` does NOT call
    `repository.updateSyncMetadata(…, errorMsg)` and is rethrown as core's `NetworkFailureError` (from `@core`). Only an HTTP 401 / 403
    after a refresh records the error (provider refusal).
  - In the three `*-sync-service.ts` / `*-file-service.ts` catalogue `fetch` calls under
    `MAIN/host-adapters/services/{onedrive,dropbox,google-drive}/`, add `signal: AbortSignal.timeout(NO_RESPONSE_LIMIT_MS)`
    (combined with any existing signal).
  - `useCloudSources.sync` recognises it with `isNetworkFailureError` from `@core` (never an import from
    `platforms/electron/`), calls `connectivityApi.reportFailure(kind)`, keeps the
    list on screen and shows no error toast.

  Record the Main files.
- [X] T027 [US1] In `APP/screens/Library/components/cloud/CloudSourcesHub.tsx`, offline (`useIsOnline()`):
  - linked accounts stay "linked" with `network.cloud.panel.offlineList`;
  - "Link an account" and "Sync now" are disabled (`aria-disabled`) with `network.cloud.panel.linkDisabled`;
  - a list already loaded in this session stays, under `network.cloud.panel.staleList`;
  - the reassurance line is shown;
  - no list is ever restored from storage (lists stay React state only, FR-003).

  Online again: the marks go away by themselves.
- [X] T028 [US1] Refuse translation model downloads offline (Story 1 sc. 2, research R7):
  - `MAIN/translation/translation-job.ts`: add `allowDownload: boolean` to the `translate` request.
  - `MAIN/translation/translation-service.ts`: set it from `isOnline()`.
  - `MAIN/translation/translation.worker.ts`: before `serviceFor(...)`, call `ModelRegistry.is_pipeline_cached(
    'translation', route.modelId, { dtype: 'q8', cache_dir: cacheDir })` (import from `@huggingface/transformers`).
    Not cached and `!allowDownload` → post `{ type: 'error', code: 'MODEL_DOWNLOAD_OFFLINE' }` without loading. Cached
    → load with `local_files_only: true`.
  - Pass the flag through `createTransformersTranslationEngineLoader` per load in
    `MAIN/host-adapters/translation/transformers-translation-engine.ts` (a per-call `offlineOnly`; `env` stays
    process-global).
  - Add `MODEL_DOWNLOAD_OFFLINE` to `TranslationErrorCode` in `MAIN/ipc/api-types.ts` and to the worker's
    `KNOWN_CODES`.

  Record the Main files.
- [X] T029 [US1] In `APP/screens/Reader/components/translation/TranslationPopover.tsx` and
  `APP/screens/Reader/logic/translation/translationStore.ts`:
  - `MODEL_DOWNLOAD_OFFLINE` shows `network.translate.needsDownload` (param `pair` = the two language names, from the
    existing language-name helper);
  - its "Try again", and the one of `NETWORK_UNAVAILABLE`, is disabled while `useIsOnline()` is false, with the note
    `network.translate.tryAgainOffline`, and enables by itself when online (clarification 2). The translation never
    starts without the tap.
- [X] T030 [US1] Refuse the speech-model download offline:
  - in the transcription service's `downloadModel` path (`MAIN/transcription/transcription-service.ts` /
    `transcription-runtime.ts`), keep the order `FEATURE_DISABLED` → decoder probe → then `!isOnline()` →
    `NETWORK_UNAVAILABLE` with a `tMain` message, before any byte;
  - add `NETWORK_UNAVAILABLE` to `TranscriptionErrorCode` in `CORE/transcription/transcript-model.ts`;
  - in `APP/screens/AudioBook/components/TranscribeDialog.tsx` and the speech-model rows of
    `APP/screens/Settings/components/storage/StorageSettings.tsx`, the Download button is disabled offline with
    `network.speech.downloadDisabled`, visible and never hidden.

  Record the Main files.

  Note (2026-12-08): Settings → Storage lists only downloaded speech models (with Remove); it has no Download button,
  so nothing changed there. The dialog uses `network.speech.downloadDisabledLabel` as the button title and
  `network.speech.needsDownload` as its described-by note. The code of T026 – T030 landed in commit 3cabe5b (swept into
  a 020-6 commit by a parallel session); the Main reasons were completed in `desktop-main-changes.json` with T031.
- [X] T031 [US1] Verify Story 1 sc. 4 / 5 end to end with T020, then run `npm run sdk:test`, `npm run typecheck`,
  `npm run lint`, `npm run spike:network:main`. Fix until green.

  Result (2026-12-08): `spike:network:main` 30/30 (incl. (i) – (m0) for sc. 4 / 5), `sdk:test` 1753/1753, `typecheck`
  and `lint` clean, `spike:import:queue` 11/11, `spike:open:limits` 7/7. `check:desktop-baseline` 24/25 — the one
  failure is the migration count (031 of spec 020-5), not this feature. `spike:import:cleanup` stops at its database
  stub (`node:sqlite` has no `fts5`), before any 021 code — unchanged by US1.

**Checkpoint**: US1 is shippable alone. Offline, every entry point explains itself; a dead connection fails within 15 s
and flips the app; nothing else changed (spec 016 / 017 spikes green).

---

## Phase 4: User Story 2 — Imports wait for the connection instead of failing (Priority: P1)

**Goal**: URL and cloud imports wait as "Waiting for connection" without blocking local files. A lost connection puts
them back to waiting with at most 3 download attempts in total. They are kept across a quit (Desktop) and start by
themselves within 5 s of the connection's return. One notice appears when they are affected.

**Independent Test**: quickstart M2, M3, M4, M7. Offline: URL job waits while a local EPUB is added at once; connect →
the URL job runs within 5 s and the book appears once; cut a large download half-way → no leftover, job waits, restarts
from 0; quit with waiting jobs, relaunch → they are back in order and run once online.

### Tests for User Story 2 ⚠️ (write first, they must fail)

- [X] T032 [P] [US2] Write `CORE_TESTS/app-models/import-queue-offline.test.ts` (contracts/import-queue-offline.md):
  - `nextToRun(queue, { online: false })` skips `url` / `cloud` waiting jobs and returns the first `pick` / `zip` behind
    them; `{ online: true }` returns the oldest waiting job;
  - `jobView` → `'waiting-for-connection'` for a waiting network job offline only;
  - outcome `{ kind: 'connection-lost', started: true }` → `waiting`, `attempts + 1`; with `started: false` →
    `attempts` unchanged; the third started attempt → `failed` `connection_dropped`, `retryable: true`;
  - `retryJob` → `attempts: 0`;
  - `activityOf` returns `network`;
  - `toQueueSnapshot` carries `attempts`;
  - `fromQueueSnapshot`: a missing `attempts` → 0, a `running` url / cloud job → `waiting` with its attempts, a
    `running` pick → `interrupted` (unchanged);
  - `isRetryableImportError('connection_dropped') === true`, `('cloud_account_unlinked') === false`,
    `('server_unreachable') === false`.
- [X] T033 [P] [US2] Write `CORE_TESTS/app-models/connectivity-notice.test.ts`: `noticeFor('lost', { books: 0 })` →
  `null`; `('lost', { books: 2 })` → `{ key: 'network.notice.lost', params: { count: 2 } }`; `('back', { books: 1 })` →
  `network.notice.back` with `count: 1`.
- [X] T034 [P] [US2] Fill `MAIN/spikes/network/run-network-queue.mjs` with the real `APP/hooks/library/importQueueStore.ts`,
  a fake host (`importApi` / `cloudApi` / `api.importQueue` scripted per call) and a fake connectivity source driving
  `connectivityStore`. Scenarios:
  - (a) offline: add URL then a pick → the pick runs first, the URL job stays waiting;
  - (b) online → the URL job starts on the next pump (≤ 1 tick);
  - (c) three `offline` results with `downloadStarted: true` → the job fails `connection_dropped`; Try again → runs
    with `attempts 0`;
  - (d) `downloadStarted: false` results never fail the job;
  - (e) `suspendForQuit()` cancels the pick jobs, puts the running URL job back to `waiting` without an attempt, then
    saves the snapshot, then reports `running: 0`;
  - (f) restore from a saved snapshot keeps the order;
  - (g) a restored cloud job whose provider is not linked (fake check registered through `registerLinkedProviderCheck`)
    → `failed cloud_account_unlinked`; with no check registered → it stays waiting;
  - (h) the notice store emits one notice per shown change only when network jobs exist.

  Exit 1 on failure.

### Implementation for User Story 2

- [X] T035 [US2] Implement the queue changes in `CORE/app-models/import-queue.ts`, exactly as data-model "Import job":
  - `ImportJob.attempts: number` (new jobs 0);
  - the `cloud` source becomes `{ kind: 'cloud'; provider: 'google_drive' | 'dropbox' | 'onedrive'; externalId: string;
    title: string; formatHint: string; remoteRef?: string; sizeBytes?: number | null }`;
  - outcome `connection-lost`, using `MAX_DOWNLOAD_ATTEMPTS`;
  - `nextToRun(queue, { online })` (keep a default of `{ online: true }` so other callers compile), plus `jobView`,
    `needsNetwork`, `activityOf().network`;
  - snapshot `attempts?` (format stays `version: 1`) and the `fromQueueSnapshot` restore rules;
  - add `connection_dropped` to `RETRYABLE`.

  Make T032 pass.
- [X] T036 [P] [US2] Implement `CORE/app-models/connectivity-notice.ts` (`noticeFor`), export it, and make T033 pass.
- [X] T037 [US2] Guard the cloud downloads (research R3, R5):
  - add an optional `fetchImpl` (default `guardedFetch`) to the three download services
    `MAIN/host-adapters/services/{dropbox,google-drive,onedrive}/*-download-service.ts` and use it instead of the
    global `fetch`.
  - In `MAIN/ipc/cloud.ipc.ts`, remove `raceDownload`'s own idle timer (the guarded fetch owns both limits) but keep its
    cancel / abandon handling. Map a `NetworkFailureError` through `resolveFailure()`: `offline` →
    `importFailure('offline', tMain(…))` with `downloadStarted`; `refused` → `server_unreachable`.
  - Replace the raw `err.message` and the English literals (`Could not download "…"`, `Could not import "…"`) with
    `tMain` keys (title as a param).
  - The temp dir is removed on every path, as today.

  Record the files.
- [X] T038 [US2] Add the cloud job runner to `APP/hooks/library/importQueueStore.ts`:
  - `addCloud(entry)` builds the `cloud` source from a catalog entry: `remoteRef` = Dropbox `downloadUrl` only, and
    never an access token.
  - `runOne` for `cloud` calls `cloudApi.downloadAndImport(provider, entryFromSource(source))`. Cancel of a running
    cloud job calls `cloudApi.cancelDownload(externalId)`.
  - A `cloudApi.onDownloadProgress` subscription in `startImportQueue()` maps progress onto the running cloud job by
    `externalId` (step `downloading`).
- [X] T039 [US2] Make the queue connection-aware in `APP/hooks/library/importQueueStore.ts`:
  - `pump()` uses `nextToRun(queue, { online: getIsOnline() })` and runs again on every `connectivityStore` change
    (subscribe in `startImportQueue()`);
  - `outcomeOf` maps `errorCode 'offline'` → `{ kind: 'connection-lost', started: result.downloadStarted === true }`;
  - expose `suspendForQuit(): Promise<void>` (contract import-queue-offline "Quit"), and change the
    `importApi.onCancelAll` handler to call it;
  - in `startImportQueue()`, load the snapshot on Desktop too (`api.importQueue` now exists there);
  - add `registerLinkedProviderCheck(fn: (provider: 'google_drive' | 'dropbox' | 'onedrive') => Promise<boolean>)`,
    the same pattern as `registerZipJobRunner`. This file MUST NOT import anything from
    `platforms/electron/host-adapters` (R11). Before running a restored cloud job, call the registered check. `false` →
    finish it `failed` `{ code: 'cloud_account_unlinked', message: { key: 'network.queue.relinkProvider', params: {
    provider } } }`. No check registered yet → leave the job waiting and pump again when one is registered;
  - `afterChange` reports `network` in `importApi.reportActivity(running, waiting, network)`.
- [X] T040 [US2] Add the Desktop queue persistence (research R6):
  - add `ImportQueueChannels` (`load: 'importQueue:load'`, `save: 'importQueue:save'`) to `MAIN/ipc/channels.ts`;
  - create `MAIN/ipc/import-queue.ipc.ts`. `load` reads `import-queue.json` through `readJsonPrefsFile` and returns
    `QueueSnapshot | null` (invalid → null). `save` validates each job exactly as data-model "Validation on save":
    > `url` parses as `https:`, ≤ 2 048 chars; `cloud.provider` is one of the three; `externalId` / `title` /
    > `formatHint` / `remoteRef` are strings ≤ 1 024 chars; `sizeBytes` a non-negative integer or null; `attempts` an
    > integer 0–3. An invalid job is dropped, never the whole file.

    It keeps only `url` / `cloud` jobs in `waiting` / `running` / `failed`, at most `MAX_KEPT_NETWORK_JOBS`, and
    writes with `writeJsonPrefsFile` (atomic);
  - register it in `MAIN/ipc/index.ts`, expose `importQueue.load/save` in `MAIN/preload.ts`, and type it in
    `api-types.ts` (the existing optional `importQueue` group);
  - make sure `APP/platforms/api.electron.ts` passes it through.

  Record the Main files.
- [X] T041 [US2] Update the quit guard (FR-013, contract "Quit"):
  - in `MAIN/background/quit-guard.ts`, `setImportActivity` accepts an optional `network` integer (missing → 0, same
    validation);
  - the confirmation message names local and network jobs separately with new `tMain` keys
    `main.messages.import.quitConfirm.networkOnly` / `.mixed` (params `count`, `network`) in `I18N/main-messages.ts`
    (en + vi, three-part pattern: "<n> books waiting for the connection — they need an internet connection — they will
    continue the next time Readmate is opened");
  - `MAIN/ipc/import.ipc.ts` `reportActivity` passes `network` through.

  Record the files.
- [X] T042 [US2] Extend the startup sweep in `MAIN/files/import-sweep.ts` (FR-007, SC-002, research R8). Add to
  `SweepSources` and `SweepReport`:
  - `{temp}/rb-import-*` FILES older than `TEMP_MAX_AGE_MS` (1 h);
  - `{userData}/transcription-models/.partial-*` folders, removed at once;
  - `{userData}/models/**/*.tmp.*` files (transformers.js writes in progress), removed at once.

  Nothing else under `models/` is touched. Keep it running before the IPC handlers. Record the file.
- [X] T043 [P] [US2] Add the queue texts to `I18N/network.ts`:
  - `queue.waitingForConnection` (label);
  - `queue.waitingDetail`;
  - `queue.connectionDropped` ("<name> couldn't be added — the connection kept dropping — Try again or remove it");
  - `queue.relinkProvider` (param `provider`);
  - `queue.serverUnreachable`;
  - `queue.reassurance` ("Your books still open as usual");
  - `notice.lost` / `notice.back` (plural `{ one, other }` with `count`).

  vi per glossary; T019 passes.
- [X] T044 [US2] Show the waiting state in the queue UI:
  - `APP/components/import/importQueueText.ts`, `ImportQueueList.tsx`, `ImportQueueCard.tsx`,
    `ImportPlaceholderRow.tsx` and `ImportPlaceholderTile.tsx` use `jobView(job, { online })`;
  - "Waiting for connection" (text + icon) with Cancel and no Try again;
  - `connection_dropped` with Try again + Remove; `cloud_account_unlinked` with Remove only;
  - the card shows `queue.reassurance` while any network job waits offline;
  - the elapsed-seconds counter of spec 016 does not run for a waiting job;
  - status changes are announced by the card's existing polite live region, with no focus move (FR-011).
- [X] T045 [US2] Move cloud downloads into the queue:
  - in `APP/hooks/app/useLinkedLibraries.ts` (already the R11 exception that reads the cloud connector), export
    `registerCloudLinkCheck()`, which calls `registerLinkedProviderCheck(async (p) =>
    (await getSharedConnector().getProviderInfo(p)).status === 'linked')`. Call it once from `APP/App.tsx` before
    `startImportQueue()` on the Desktop host only (`isFeatureAvailable('urlImport')`). Run `npm run check:boundaries`:
    no new exception may be needed;
  - in `APP/screens/Library/logic/useCloudSources.ts`, `download(provider, entry)` calls
    `useImportQueueStore.getState().addCloud(provider, entry)` instead of `cloudApi.downloadAndImport`. Remove
    `downloadingId` / per-entry progress / the result toasts (the queue card shows them). The duplicate case is shown
    by the queue as in spec 016.
  - In `APP/screens/Library/components/cloud/CloudSourcesHub.tsx`, the row action queues the file online and offline
    (Story 2 sc. 1) and shows "Added to the import queue" (existing `import` area key if one exists, else a new
    `network.cloud.queued`).
- [X] T046 [US2] Create `APP/hooks/app/connectivityNoticeStore.ts`:
  - it subscribes to `connectivityStore`; on each shown change it reads `activityOf(queue).network` from
    `useImportQueueStore` and sets `current` to `noticeFor(change, { books })` (or nothing when null);
  - one notice per change, replaced by the next one, cleared after `NOTICE_DISMISS_MS`;
  - model downloads are not counted (FR-015).

  Create `APP/components/chrome/ConnectivityNotice.tsx`:
  - a `role="status"` + `aria-live="polite"` region that never takes focus;
  - a text + close button (44 × 44 on the phone via the existing phone hit-size utility);
  - it uses `focus-ring`.

  Mount it once in `APP/App.tsx`.
- [X] T047 [US2] Run `npm run sdk:test`, `npm run typecheck`, `npm run lint`, `npm run spike:network:queue`, `npm run
  spike:network:main`, `npm run spike:import:queue`, `npm run spike:import:cleanup`. Fix until green.

  Result (2026-12-09): the code of T032 – T046 landed in commit 1fc38c4. Verified against the tasks; one fix —
  `importQueue:save` refused a cloud job without a format hint (the queue keeps `''`), now any string ≤ 1 024 chars.
  `spike:network:queue` 9/9, `spike:network:main` 30/30, `spike:import:queue` 11/11, `spike:import:cleanup` 3/3 (the
  spikes' SQLite stub now applies 021 / 031 with their FTS5 tables as plain tables — it stopped at `no such module:
  fts5` since migration 031), `sdk:test` 1772/1772, `typecheck` and `lint` clean.

**Checkpoint**: US1 + US2 together are the first release candidate (both P1).

---

## Phase 5: User Story 3 — Downloads of models survive a lost connection (Priority: P2)

**Goal**: a translation or speech-model download that loses the connection stops, leaves nothing, and offers a "Try
again" that is enabled only online. A model on the device works offline.

**Independent Test**: quickstart M9, M10. Start a pair download, cut the connection → "download stopped" + Try again
(disabled offline); Settings → Storage shows no partial model; reconnect → Try again downloads; offline again → the pair
translates.

### Tests for User Story 3 ⚠️ (write first, they must fail)

- [X] T048 [P] [US3] Extend `MAIN/spikes/network/run-network-main.mjs`:
  - (m) `createModelManager({ fetchFile: guardedFetch, modelsDir: tmp, catalog: <2-file tiny catalog>, urlFor: <local
    server> })`, with the server stalling on the second file → the download rejects with code `NETWORK_UNAVAILABLE`
    and no `.partial-*` folder and no model folder remain;
  - (n) the translation cleanup helper (T050) removes `{tmp}/models/<org>/<name>` and leaves other model folders
    untouched;
  - (o) the sweep (T042) removes a planted `.partial-x` folder, a `models/org/name/onnx/x.onnx.tmp.1.abc` file and an
    old `rb-import-*` file, and leaves a fresh `rb-import-*` file and a complete model file.

### Implementation for User Story 3

- [X] T049 [US3] Speech model, in `MAIN/transcription/model-manager.ts`:
  - the default `fetchFile` becomes `guardedFetch`;
  - in `downloadFile`, a `NetworkFailureError` (or a stream error after the headers) passes through the monitor's
    `resolveFailure()`. `offline` → `ModelError('NETWORK_UNAVAILABLE', …)` (widen `ModelErrorCode`); `refused` → the
    existing `MODEL_MISSING` with an HTTP reason;
  - the `.partial-*` removal stays on every path.

  Since `model-manager.ts` must not import `electron`, inject `resolveFailure` through `ModelManagerOptions`
  (`onNetworkFailure?: (f) => Promise<NetworkVerdict>`, default: treat as offline) and wire the real one in
  `MAIN/transcription/transcription-runtime.ts`. Record the files.
- [X] T050 [US3] Translation download, in `MAIN/host-adapters/translation/transformers-translation-engine.ts`: set
  `env.fetch = guardedFetch` when the loader is created; a guarded failure surfaces through
  `LocalTranslationService`'s classification as `NETWORK_UNAVAILABLE`.

  In `MAIN/translation/translation-service.ts`:
  - when a result is `NETWORK_UNAVAILABLE` or `ABORTED` for a request whose model was NOT cached (the worker adds
    `wasDownloading: true` to its error message, in `MAIN/translation/translation-job.ts`), call
    `removePartialTranslationModel(modelId)`. It waits for `releaseTranslationWorker()` to return true (no pending
    request) and then removes `getTranslationModelsDir()/<org>/<name>` with `fs.rm(…, { recursive: true, force: true })`,
    refusing any `modelId` that does not match `/^[\w.-]+\/[\w.-]+$/`;
  - report the failure to the monitor (`resolveFailure({ kind: 'connection-lost', started: true })`).

  Record the files.
- [X] T051 [P] [US3] Add `translate.downloadStopped` (param `pair`: "The <pair> download stopped — the connection was
  lost — Try again") and `speech.downloadStopped` to `I18N/network.ts` (en + vi).
- [X] T052 [US3] Show the stopped download:
  - in `TranslationPopover.tsx` / `translationStore.ts`, `NETWORK_UNAVAILABLE` shows `network.translate.downloadStopped`
    with the T029 Try again rule (disabled offline, enabled by itself, starts only on the tap);
  - in `APP/screens/AudioBook/logic/transcriptStore.ts` (`downloadModel`) and `TranscribeDialog.tsx`, the speech
    model's `NETWORK_UNAVAILABLE` shows `network.speech.downloadStopped` with the same Try-again rule, and no
    transcription job is created (Story 3 sc. 3);
  - `APP/screens/Settings/logic/storageStore.ts` reloads the model list after a stopped download, so no partial model
    is listed.
- [X] T053 [US3] Run `npm run sdk:test`, `npm run typecheck`, `npm run lint`, `npm run spike:network:main`, `npm run
  spike:transcription:main`. Fix until green.

  Result (2026-12-09): `spike:network:main` 37/37 (new (m) × 4, (n), (o), plus (p) for the `importQueue:save`
  validation the README promised), `spike:transcription:main` 83/83 — its spec 004 check "network failure →
  MODEL_MISSING" now expects `NETWORK_UNAVAILABLE` offline and `MODEL_MISSING` when only the server fails, and its
  "030 is the last migration" check (broken by 031 of spec 020-5) now checks 030 follows 029. `sdk:test` 132 files
  green, `typecheck` and `lint` clean. Notes: the translation popover's `NETWORK_UNAVAILABLE` now reads
  `network.translate.downloadStopped` (the phone sheet keeps its own text); a stopped translation model is hidden from
  Settings → Storage until its folder is removed (`isPartialTranslationModel`), and the renderer reloads the list
  (`reloadStorageAfterStoppedDownload`). The speech dialog tells "stopped" from "refused offline" by whether a model
  progress event arrived (Main refuses before any).

**Checkpoint**: US3 works with US1 alone (it does not need US2).

---

## Phase 6: User Story 4 — Online-only book files (Priority: P3)

**Goal**: the `not_available_offline` opening error enables "Try again" only online, by itself; the book opens only on
the tap.

**Independent Test**: quickstart M11.

### Tests for User Story 4 ⚠️

- [X] T054 [P] [US4] Extend `CORE_TESTS/app-models/book-opening.test.ts`: `isActionEnabled('tryAgain',
  'not_available_offline', { online: false }) === false`, `{ online: true }` → true; every other action / cause pair →
  true in both states; `actionsFor` output unchanged for every cause.

### Implementation for User Story 4

- [X] T055 [US4] Add `isActionEnabled(action, cause, { online })` to `CORE/app-models/book-opening.ts` and export it.
  Make T054 pass.
- [X] T056 [US4] In `APP/components/reader/ReaderOpeningScreen.tsx`, render each action with `disabled` /
  `aria-disabled` from `isActionEnabled(…, { online: useIsOnline() })`. For `not_available_offline` while offline, show
  `network.opening.backOnlineNote` ("It can be opened once you're back online"; add it to `I18N/network.ts`, en + vi),
  announced politely. Online again, the button enables by itself within 5 s and the book is NOT opened automatically
  (FR-010). This works on both hosts (the phone is always "online", R13).
- [X] T057 [US4] Run `npm run sdk:test`, `npm run typecheck`, `npm run spike:open:limits`, `npm run spike:open:content`.

  Result (2026-12-09): `book-opening.test.ts` 38/38 (3 new), `typecheck` and `lint` clean, `spike:open:limits` 7/7,
  `spike:open:content` 6/6. The opening screen keeps Try again in place with `aria-disabled` + the polite note
  `network.opening.backOnlineNoteShort` (the catalogue key carries the `Short` suffix: one plain line, not three parts).

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T058 Check `source/scripts/desktop-main-changes.json` lists every Main file changed by this feature (compare with
  `git diff --name-only <base> -- source/app/platforms/electron`) and run `npm run check:desktop-baseline`.

  Result (2026-12-09): every Main file of this feature has a reason in `desktop-main-changes.json` (208 approved, none missing); `check:desktop-baseline` 24/25 — the one failure is the migration count (031 of spec 020-5), already failing before 021.
- [X] T059 [P] Run `npm run i18n:inventory` and the release gate `CORE_TESTS/i18n/i18n-release-gate.test.ts`: no literal
  UI text, no `i18n-pending` left in the files touched; `tests/i18n/glossary-anchors.test.ts` green for the new vi texts.

  Result (2026-12-09): `i18n:inventory` 0 candidates; `tests/i18n/` 7 files green (release gate, glossary anchors,
  offline wording).
- [X] T060 [P] Phone unchanged (R13): confirm `source/app/platforms/native/bridge/index.ts` builds the Mobile `api`
  without `connectivity` and still typechecks (`npm run mobile:typecheck:web`); `npm run mobile:test` green (the
  snapshot `attempts` field is optional); `npm run check:build-split` green (no `platforms/electron/network` module in
  the WebView bundle).

  Result (2026-12-09): `mobile:typecheck:web` has one error, in the untracked `native/tests/audio-session.test.ts` of spec 022 work in progress (`m4b` not a `DocumentFormat`), not in 021 code; `check:build-split` green; `check:boundaries` green after `download-fetch.ts` defaults to the plain `fetch` (it imported `electron/network/guarded-fetch`, which the shared UI graph reached — R8; Main always passes the guarded fetch). `mobile:test`: 37/41 files green; the 4 failures are outside 021 — `ads-config` / `app-config` (`ads.config.json` has `enabled: true` committed, spec 023 gate wants `false`), `file-service` "only app-private paths" and `audio-session` (spec 022 work in progress).
- [X] T061 [P] Write `docs/implementation_plan/offline_network_handling.md`: a map of the feature covering
  - the connectivity owner and the reachability check (with exactly what it sends);
  - the guarded fetch limits;
  - the queue rules (order, attempts, persistence, quit);
  - the model download rules and cleanup;
  - the online-only Try again;
  - the notice, the wording pattern, and the checks (core tests, spikes, manual M1–M14).
- [X] T062 Add a "Working offline (spec 021)" paragraph to `CLAUDE.md` (Architecture), in the style of the other spec
  paragraphs. Cover the Main-owned connectivity state and channels, guarded fetch, network jobs in the queue, the
  Desktop `import-queue.json`, model refusal / cleanup, the optional `connectivity` group (absent on the phone), and the
  spikes `spike:network:main|queue`. Add the two spikes to the Commands list.
- [X] T063 Run the whole gate `npm run check` and fix until green.

  Result (2026-12-09): green — typecheck (core, core tests, Desktop, e2e, Mobile host), lint, `sdk:test` 132/132 files, boundaries, sqlite-fts, store-config, store-secrets, external-paths, platform-adapters, build, build:web, build-split. Not green, outside 021: `check:single-install` (a leftover `.claude/worktrees/022-mobile-audiobooks` install), `mobile:typecheck:web` and 4 `mobile:test` files (see T060).
- [ ] T064 Ask the user to run the manual checks M0–M14 of `specs/021-offline-network-handling/quickstart.md` (real
  Wi-Fi off, a hosts-file black hole, a OneDrive online-only file, NVDA, Tiếng Việt) and record their results in
  `quickstart.md`. The agent does not toggle the machine's network itself.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none. T001–T003 are all [P].
- **Foundational (Phase 2)**: needs T001. It blocks every story.
- **US1 (Phase 3)**: needs Phase 2. T021 needs T002.
- **US2 (Phase 4)**: needs Phase 2, plus T022 / T023 from US1 (the URL fetcher's `offline` verdict and the new
  `ImportErrorCode`s) and T026 (cloud `NetworkFailureError`).
- **US3 (Phase 5)**: needs Phase 2, plus T028 / T029 (translation `allowDownload`, Try-again rule) and T030 (speech
  refusal) from US1. T048 (o) needs T042 from US2; if US2 is not done, skip scenario (o) until it is.
- **US4 (Phase 6)**: needs Phase 2 only (T017).
- **Polish (Phase 7)**: after the stories that are shipped.

### User story dependencies

- US1 → no other story.
- US2 → US1 (T022, T023, T026).
- US3 → US1 (T028–T030).
- US4 → none.

### Within each story

- Test tasks first (they must fail), then core, then Main (with its `desktop-main-changes.json` line), then renderer,
  then the story's verify task.
- Tasks on the same file run in order: `importQueueStore.ts` (T038 → T039), `useCloudSources.ts` (T026 → T045),
  `run-network-main.mjs` (T018 → T020 → T048), `TranslationPopover.tsx` (T029 → T052), `I18N/network.ts` (T021 → T043 →
  T051 → T056), `MAIN/ipc/api-types.ts` (T012 → T023 → T028 → T040), `MAIN/preload.ts` (T014 → T040),
  `MAIN/ipc/index.ts` (T013 → T040).

## Parallel Examples

### Foundational

```text
T004 connectivity.test.ts   ∥ T005 network-failure.test.ts
T006 connectivity.ts        ∥ T007 network-failure.ts
T009 guarded-fetch.ts       ∥ T010 reachability-check.ts   ∥ T016 bridge/connectivity.ts
```

### User Story 1

```text
T019 offline-wording.test.ts ∥ T020 spike URL scenarios ∥ T021 network.ts texts
then T024 ImportMenu dropdown + ImportUrlDialog ∥ T025 AppMenubar   (after T021)
```

### User Story 2

```text
T032 import-queue-offline.test.ts ∥ T033 connectivity-notice.test.ts ∥ T034 spike queue
T035 import-queue.ts ∥ T036 connectivity-notice.ts ∥ T043 network.ts queue texts
```

### User Stories 3 / 4 (alongside US2 once US1 is done)

```text
T048 spike model scenarios ∥ T051 texts ∥ T054 book-opening.test.ts
```

## Implementation Strategy

### MVP first (US1)

1. Phase 1 + Phase 2 (connectivity state end to end, invisible).
2. Phase 3: every entry point explains itself offline, a dead connection fails fast and flips the app.
3. Stop and validate with quickstart M1, M5, M6, M9. Already shippable: nothing hangs, nothing signs out.

### Incremental delivery

1. US1 → MVP.
2. US2 → the release candidate (both P1 stories): imports wait, survive a quit, and the notice appears.
3. US3 → model downloads clean up.
4. US4 → the online-only Try again.
5. Polish → docs, gate, manual checks.

### Parallel team strategy

After Phase 2 and US1's T022 / T023 / T026 / T028–T030: one developer on US2 (queue + cloud + persistence), one on US3
(models), one on US4 (opening screen). They meet only in `I18N/network.ts` (append-only groups).

## Notes

- [P] = different files, no dependency on an unfinished task.
- Commit after each task or each logical group (the auto-commit rule of this repository).
- E2E stays manual-only (CLAUDE.md): no task runs `npm run e2e`.
- No SQLite migration and no new package in this feature. If a task seems to need one, stop and revisit research.md.
