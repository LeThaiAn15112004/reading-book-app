# Implementation Plan: 021 — Working without a network connection

**Branch**: `021-offline-network-handling` (work stays on `anle-dev`) | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/021-offline-network-handling/spec.md`

## Summary

Give Desktop ONE connectivity state, owned by Main. It comes from `net.isOnline()` plus real failures of network
operations, and each failure is confirmed by a short reachability check, so a dead site is not mistaken for a dead
connection. While offline-by-failure the app re-checks every 30 s. A change is shown only after it holds for 2 s
(research R1, R2, R10). Every download (URL, cloud, translation model, speech model) goes through one guarded fetch with
the spec's limits: 15 s without response, 30 s without data. Each failure is classified as offline / refused /
cancelled, never shown as technical text (R3).

URL and cloud imports become network jobs of spec 016's queue:

- offline they wait without blocking local files;
- a lost connection puts them back to waiting with at most 3 download attempts in total, and Try again resets the
  count;
- they survive a quit on Desktop through a Main-owned `import-queue.json` (R4–R6).

Cloud downloads move into that queue; the cloud panel stops turning a linked account into an error when offline (R5,
R9). Model downloads are refused offline without starting, clean up after a lost connection, and offer a "Try again"
that is enabled only online (R7, R8). The online-only book's Try again follows the same rule (R11). One polite notice
appears only when network imports are affected (R10). All texts live in a new `network` catalogue area with the
three-part wording, checked by a test (R12). The phone is unchanged: no `connectivity` group, so the shared UI treats it
as online (R13). There is no SQLite migration.

## Technical Context

**Language/Version**: TypeScript ~6.0 (core, shared UI, Electron Main + Preload, translation worker).

**Primary Dependencies**: Electron (`net.isOnline`, `ipcMain`, `webContents.send`); Node global `fetch` (undici),
wrapped by the new guarded fetch; `@huggingface/transformers` 4.3.2 (`env.fetch`, `ModelRegistry.is_pipeline_cached`,
`local_files_only`); zustand (renderer stores); existing `prefs/json-prefs-file.ts`. No new package.

**Storage**: in-memory connectivity state (Main); `{userData}/import-queue.json` (Desktop, new, Main-owned, atomic);
the phone's `import-queue.json` gains an optional `attempts` per job; no SQLite change.

**Testing**: vitest in `source/core/tests` (connectivity, network failure, import queue, notice, opening action rule,
offline wording); new spikes `spike:network:main` and `spike:network:queue`; the existing spec 016 / 017 spikes must
stay green; manual runs in [quickstart.md](./quickstart.md).

**Target Platform**: Desktop (Windows first; macOS / Linux get the same code). The phone gets no behaviour change
(FR-014 deferred until an N1–N5 operation ships there).

**Project Type**: desktop app (Electron Main + shared React renderer) with a shared core.

**Performance Goals**: SC-001 (offline explanation ≤ 1 s, no spinner > 15 s); SC-003 (waiting imports start ≤ 5 s
after the connection returns); OS poll every 2 s and checks only while offline-by-failure. Nothing on the reading path
and no check at launch.

**Constraints**: FR-001 (nothing outside N1–N5 changes or shows a message); the reachability check carries no user,
book or account data; the renderer never gets a path and never holds a refresh token; core stays pure (R1–R3: the
reducer takes `now`, no timers); dependency rules R7 / R11 / R12; Main changes approved in
`source/scripts/desktop-main-changes.json`.

**Scale/Scope**: up to 200 kept network jobs; downloads up to 100 MB (URL limit) and models up to ~1.5 GB; three cloud
providers; two interface languages.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it sets no gates. The binding rules are the
repository's (CLAUDE.md, spec 008 / 009 contracts):

| Gate | Before | After design |
|---|---|---|
| R1–R3 core stays pure | ✅ reducer, classifier, queue rules, notice text are pure functions with `now` passed in | ✅ data-model.md |
| R7 / R11 / R12 platform boundaries | ✅ guarded fetch + monitor in `platforms/electron/network/`; the renderer reaches them only through `bridge/connectivity.ts` → `api` | ✅ contracts/connectivity-ipc.md |
| R9 only `api.electron.ts` reads `window.api` | ✅ new group exposed through the adapter like the others | ✅ |
| IPC rule: four places in sync, DTOs clone-safe, untrusted input validated | ✅ `connectivity:*`, `importQueue:*` validated in Main | ✅ |
| Renderer never gets paths or refresh tokens | ✅ cloud job carries ids + Dropbox remote path only; the token stays in Main | ✅ |
| Book files never modified; app-owned copies only for downloads | ✅ unchanged; interrupted downloads leave nothing (FR-007) | ✅ contracts/import-queue-offline.md |
| i18n: every text in `en` + `vi`, no UI literals, glossary | ✅ new `network` area + wording test | ✅ contracts/offline-ui.md |
| Phone unchanged | ✅ optional `connectivity` group absent on Mobile; queue snapshot change is backward compatible | ✅ |
| Desktop baseline | ✅ Main file changes recorded with reasons | ✅ |

No violation.

## Project Structure

### Documentation (this feature)

```text
specs/021-offline-network-handling/
├── plan.md              # This file
├── research.md          # Phase 0: R1–R15
├── data-model.md        # Phase 1: connectivity, failures, queue changes, snapshot, codes
├── quickstart.md        # Phase 1: automated + manual validation
├── contracts/
│   ├── connectivity-ipc.md       # connectivity:* + changed import / cloud / translation / transcription channels
│   ├── import-queue-offline.md   # queue order, attempts, persistence, quit, sweep
│   └── offline-ui.md             # every surface offline, notice, wording, accessibility
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
source/core/src/
├── app-models/
│   ├── connectivity.ts           # NEW: reducer (raw / shown / reason / checks), 2 s steadiness, 30 s re-check
│   ├── network-failure.ts        # NEW: NetworkFailure kinds, NetworkFailureError class, classifyFetchError, verdicts
│   ├── connectivity-notice.ts    # NEW: FR-015 notice text from counts
│   ├── import-queue.ts           # attempts, cloud source fields, connection-lost outcome, nextToRun({online}),
│   │                             #   jobView, needsNetwork, activityOf.network, snapshot attempts, restore rules
│   └── book-opening.ts           # + isActionEnabled(action, cause, { online })
├── config/network.ts             # NEW: CONNECTIVITY_CHECK_URLS, limits (15 s / 30 s / 30 s / 2 s / 3 attempts)
├── transcription/…types          # TranscriptionErrorCode + NETWORK_UNAVAILABLE
└── i18n/catalogue/{en,vi}/network.ts (+ index)   # NEW area; main-messages.ts quit text

source/core/tests/
├── app-models/connectivity.test.ts, network-failure.test.ts, connectivity-notice.test.ts,
│   import-queue-offline.test.ts, book-opening.test.ts (+ rule)
└── i18n/offline-wording.test.ts

source/app/platforms/electron/
├── network/                      # NEW: connectivity-monitor.ts, reachability-check.ts, guarded-fetch.ts
├── ipc/channels.ts, api-types.ts # ConnectivityChannels, importQueue channels, DTO / code additions
├── ipc/connectivity.ipc.ts       # NEW
├── ipc/import-queue.ipc.ts       # NEW: load / save {userData}/import-queue.json (validate, network jobs only)
├── ipc/import.ipc.ts             # URL import: guarded fetch verdicts → offline / server_unreachable, monitor reports
├── ipc/cloud.ipc.ts              # guarded download, verdicts, raceDownload without its own idle timer
├── ipc/index.ts, preload.ts      # register / expose
├── adapters/http-url-fetcher.ts  # guarded fetch (15 s / 30 s), NetworkFailure, no raw messages
├── host-adapters/services/*/…download-service.ts   # optional fetchImpl (guarded by default)
├── host-adapters/translation/transformers-translation-engine.ts   # env.fetch, per-load local_files_only
├── translation/translation-service.ts, translation.worker.ts, translation-job.ts
│                                 # allowDownload, is_pipeline_cached pre-check, MODEL_DOWNLOAD_OFFLINE, folder cleanup
├── transcription/model-manager.ts, transcription-service.ts   # guarded fetchFile, NETWORK_UNAVAILABLE, offline refusal
├── background/quit-guard.ts      # network count + wording
├── files/import-sweep.ts         # rb-import-* files, .partial-* speech folders, models *.tmp.*
├── main.ts                       # start the monitor before windows; sweep order unchanged
└── spikes/network/               # NEW: spike:network:main, spike:network:queue

source/app/
├── bridge/connectivity.ts (+ index), bridge/import.ts (importQueue on Desktop)
├── platforms/api.electron.ts     # expose connectivity + importQueue
├── hooks/app/connectivityStore.ts, connectivityNoticeStore.ts   # NEW
├── hooks/library/importQueueStore.ts   # online-aware pump, cloud jobs, connection-lost, suspendForQuit, Desktop restore
├── components/chrome/ConnectivityNotice.tsx (NEW), AppMenubar.tsx
├── components/import/ImportMenu.tsx (one Import button + dropdown incl. cloud providers), ImportUrlDialog.tsx, ImportQueueCard.tsx, ImportQueueList.tsx,
│   importQueueText.ts, ImportPlaceholder*.tsx
├── components/reader/ReaderOpeningScreen.tsx
├── screens/Library/components/layout/LibraryTopBar.tsx, LibraryEmptyState.tsx   # wire onFromCloud → onStubNav
├── screens/Library/components/cloud/CloudSourcesHub.tsx, screens/Library/logic/useCloudSources.ts,
│   hooks/app/useLinkedLibraries.ts, platforms/electron/host-adapters/external-libraries/composite-connector.ts
├── screens/Reader/components/translation/TranslationPopover.tsx (+ its store)
├── screens/AudioBook/components/TranscribeDialog.tsx, screens/AudioBook/logic/transcriptStore.ts,
│   screens/Settings/… Storage speech-model rows
└── App.tsx                       # mount ConnectivityNotice once

source/scripts/desktop-main-changes.json   # approve the Main changes
package.json                               # spike:network:main, spike:network:queue scripts
```

**Structure Decision**: the existing single project (spec 009). Pure rules go to `source/core`, Main-side mechanics to
a new `platforms/electron/network/` folder, renderer state to `hooks/app/` beside the other app-wide stores. The phone
gets nothing new.

## Phases (outline for /speckit-tasks)

1. **Foundations**:
   - core `config/network.ts`, `connectivity.ts`, `network-failure.ts` + tests;
   - guarded fetch, reachability check, monitor, `connectivity:*` IPC, bridge, renderer store;
   - `network` catalogue area (en + vi) and the wording test.
2. **US1, know before trying (P1)**: the Import button's dropdown (Add file / URL / ZIP / cloud providers) and the
   offline marks on it, the URL dialog, Cloud menu and panel,
   translation popover and speech-model entries; cloud panel `sync` without `link()` and no error status offline;
   the 15 s dead-connection path that flips the app offline.
3. **US2, imports wait (P1)**:
   - queue core changes + tests;
   - URL fetcher verdicts; cloud jobs in the queue;
   - Desktop `importQueue:*` + restore; quit suspend + wording; startup sweep;
   - notice store + `ConnectivityNotice`; `spike:network:queue`.
4. **US3, model downloads (P2)**: translation `allowDownload` / pre-check / `env.fetch` / folder cleanup; speech model
   guarded fetch + offline refusal + `NETWORK_UNAVAILABLE`; Try again online-only.
5. **US4, online-only files (P3)**: `isActionEnabled` + opening screen.
6. **Polish**:
   - `spike:network:main`; Desktop baseline approvals;
   - docs: CLAUDE.md section "Working offline (spec 021)" and `docs/implementation_plan/offline_network_handling.md`;
   - `npm run check`; manual quickstart M1–M14.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Reachability check (two fixed HTTPS endpoints) | FR-002 "nothing reachable" must be told apart from "this server is down" (a mistyped domain must not make a job wait forever) | Flipping on any failure: false offline and jobs waiting on a dead site (R2) |
| Desktop `import-queue.json` + two IPC channels | FR-013 keeps waiting network jobs across launches | Keeping jobs in renderer `localStorage`: Main's quit guard and startup sweep must agree with it, and Main validates untrusted input (R6) |
