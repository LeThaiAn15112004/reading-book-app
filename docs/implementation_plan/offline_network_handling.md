# Working without a network connection (spec 021)

Map of the feature in `specs/021-offline-network-handling/` (spec, plan, research R1–R15, data-model, contracts). Four
stories: every entry point that needs the internet says so before anything starts, and a dead connection fails fast
(US1); URL and cloud imports wait for the connection instead of failing (US2); model downloads that lose the
connection leave nothing behind (US3); a book file that is only online can be tried again once the app is online
(US4). Desktop only: the phone has no connectivity group and is always "online" (research R13). No migration, no new
package.

Rule FR-001: nothing outside the import queue, the cloud panel, translation / speech model downloads and the opening
screen of an online-only file changes or shows a network message. Reading, marking, notes, collections, settings,
reminders, read aloud and annotation import / export behave exactly as before.

## Connectivity: one owner, in Main

- Pure rules: core `app-models/connectivity.ts` (`reduceConnectivity(state, event, now) → { state, effects }`; events
  `os-changed`, `operation-failed`, `check-succeeded`, `check-failed`, `tick`; effects `broadcast`, `check`). Limits in
  core `config/network.ts`.
- `raw` is the latest verdict, `shown` is what the app acts on: `raw` once it has held for 2 s (`STEADY_MS`), so a flap
  never shows. `reason` is `os-signal` (the OS says offline) or `network-failure` (the OS says online but a request
  failed and the reachability check could reach nothing).
- `platforms/electron/network/connectivity-monitor.ts` runs it: polls `net.isOnline()` every 2 s, ticks every second
  only while something is pending, runs at most one reachability check at a time, re-checks every 30 s while the
  reason is `network-failure` and the OS says online (never while the OS says offline), and broadcasts
  `connectivity:changed` to every live window. Started in `main.ts` after the startup sweep; nothing waits for the
  network at launch.
- `resolveFailure(failure)` gives the final verdict of a failed request: for `no-response` / `connection-lost` /
  `unreachable` it runs (or joins) a check — nothing reachable → `offline` (and the app goes offline), something
  reachable → `refused` `server_unreachable` (only this server; the app stays online). `startEarlyCheck()` starts the
  check 10 s into a request with no headers, so the answer is there when the 15 s limit expires.
- IPC (`ConnectivityChannels`): `connectivity:get`, `connectivity:changed`, `connectivity:reportFailure` (the renderer's
  cloud catalogue reports a failure; kind validated, at most one per 5 s). The `DesktopApi.connectivity` group is
  OPTIONAL: the main window has it, the mini-player window and the phone do not. Renderer mirror:
  `hooks/app/connectivityStore.ts` (`useIsOnline()`, `getIsOnline()`; without the group it stays online).

### The reachability check (what it sends)

`network/reachability-check.ts`: a bare `HEAD` to `https://huggingface.co/` and `https://graph.microsoft.com/`
(`CONNECTIVITY_CHECK_URLS`) in parallel, `credentials: 'omit'`, `cache: 'no-store'`, `redirect: 'manual'`, no headers,
no query, no body, 5 s timeout. ANY HTTP response (any status) means reachable. No user, book or account data is ever
sent.

## The guarded fetch

`network/guarded-fetch.ts` (no `electron` import; the translation worker uses it): the one fetch every download goes
through — URL imports, cloud downloads (`host-adapters/services/download-fetch.ts`), speech models and translation
models (`env.fetch`).

- No response headers after 15 s (`NO_RESPONSE_LIMIT_MS`) → `no-response`.
- Headers received, then no body data for 30 s (`NO_DATA_LIMIT_MS`) while a read is pending → `connection-lost`. The
  timer runs only while the caller waits for data, so a slow consumer is never taken for a dead connection.
- Failures are thrown as core's `NetworkFailureError` (`failure.kind`, `failure.started` = headers received),
  classified by core `classifyFetchError`. An HTTP error status is NOT a failure here; a caller abort is `cancelled`.
- `onFailureObserved(listener)` lets the monitor hear failures without a dependency cycle.

## The import queue (US2)

Core `app-models/import-queue.ts` + renderer `hooks/library/importQueueStore.ts` (spec 016's queue), contract
`contracts/import-queue-offline.md`.

- Order: one job at a time. Offline, `nextToRun(queue, { online: false })` skips `url` / `cloud` jobs (they keep their
  order) so a local file behind them runs at once. `pump()` runs again on every shown connectivity change; back online
  the first network job starts within 5 s.
- View: a waiting network job offline shows "Waiting for connection" (`jobView`, text + icon, Cancel only, no elapsed
  counter); the card adds "It starts by itself when you're back online · Your books still open as usual".
- Attempts: Main answers `offline` with `downloadStarted`. A download that had started counts an attempt; one that
  never got headers does not. The third started attempt ends the job `failed` `connection_dropped` (Try again +
  Remove; Try again resets `attempts` to 0). `server_unreachable` and HTTP refusals fail at once and are never retried
  by themselves. After an `offline` result network jobs are held up to 5 s so the shown state can catch up.
- Cloud imports are queue jobs (`addCloud`): the source keeps provider, file id, title, format hint, Dropbox's path
  (`remoteRef`) and size — never a token or a local path. Progress comes from `cloud:downloadProgress` by file id.
- Persistence (Desktop, research R6): `importQueue:load` / `importQueue:save` (`ipc/import-queue.ipc.ts`) keep
  `{userData}/import-queue.json`, written atomically. Main validates every job field by field and keeps only `url`
  (https, ≤ 2 048 chars) / `cloud` jobs in `waiting` / `running` / `failed`, at most 200, attempts 0–3; an invalid job
  is dropped, never the whole file. Restored: a running network job comes back waiting with its attempts.
- A restored cloud job runs only after the check registered by `registerLinkedProviderCheck` (from
  `useLinkedLibraries.registerCloudLinkCheck`, so the store never imports `host-adapters`, R11) says its provider is
  still linked; otherwise it fails `cloud_account_unlinked` ("link your <provider> account again", Remove only).
- Quit (`background/quit-guard.ts`): `import:reportActivity { running, waiting, network }`; the confirmation names
  network jobs apart ("… will continue the next time Readmate is opened"). On Quit the renderer runs
  `suspendForQuit()`: local jobs are cancelled (spec 016), the running network download is cancelled in Main and put
  back to waiting WITHOUT an attempt, the snapshot is saved, THEN "nothing running" is reported.
- Main guarantees with every `offline` result: the attempt's temp file / folder is gone and no `books` row was written
  (FR-007). The startup sweep (`files/import-sweep.ts`) also removes `{temp}/rb-import-*` files older than 1 h,
  `{userData}/transcription-models/.partial-*` folders and `{userData}/models/**/*.tmp.*` files.

## The cloud panel offline (US1)

`screens/Library/components/cloud/CloudSourcesHub.tsx`, `logic/useCloudSources.ts`: a linked account stays linked
offline ("You're offline — files can't be listed"); Link and Sync now are disabled with the reason; a list already on
screen stays, marked as possibly out of date, and its rows can still be queued. Sync no longer re-links. A catalogue
failure classified as a connection failure never records a sync error on the account (only an HTTP 401 / 403 after a
refresh does) and is reported to Main (`reportFailure`) without an error toast. Lists are React state only, never
restored from storage.

## Model downloads (US1 refusal, US3 cleanup)

- Translation: the worker checks `ModelRegistry.is_pipeline_cached` before loading. Not on the device and Main offline
  (`allowDownload: false`) → `MODEL_DOWNLOAD_OFFLINE`, nothing starts. A cached pair loads with
  `local_files_only: true` and works offline with no message. Downloads go through the guarded fetch (`env.fetch`); a
  lost connection surfaces as `NETWORK_UNAVAILABLE`. When a request whose model was NOT cached ends `NETWORK_UNAVAILABLE`
  or `ABORTED` (`wasDownloading`), `translation-service.ts` removes `{models}/<org>/<name>`
  (`translation-model-cleanup.ts`, safe ids only) once `releaseTranslationWorker()` can stop the worker; a model that
  still finishes meanwhile is kept. Until then Settings → Storage does not list it (`isPartialTranslationModel`), and
  the lost connection is reported to the monitor.
- Speech: `transcription-service.downloadModel` keeps the order FEATURE_DISABLED → decoder probe → offline
  (`NETWORK_UNAVAILABLE`, before any byte). `model-manager.ts` fetches through the guarded fetch; a connection failure
  goes through `onNetworkFailure` (the monitor's `resolveFailure`): offline → `NETWORK_UNAVAILABLE`, this server only →
  `MODEL_MISSING`. The `.partial-*` folder is removed on every path.
- UI: the translation popover shows "The <pair> translation needs a one-time download …" / "The <pair> download stopped
  …"; the Transcribe dialog shows the speech texts (it tells "stopped" from "refused offline" by whether a model
  progress event arrived). Their Try again (the dialog's Download button) is disabled while offline, enables by itself
  online, and starts only on the tap. No transcription job is created after a stopped download.

## Online-only book files (US4)

Core `bookOpening.isActionEnabled(action, cause, { online })`: Try again of `not_available_offline` is enabled only
online; every other action as before (`actionsFor` is unchanged). `components/reader/ReaderOpeningScreen.tsx` keeps the
button in place with `aria-disabled` and the note "It can be opened once you're back online" (polite); online again it
enables by itself and the book opens only on the tap. On the phone the store stays online, so nothing changes there.

## The notice

Core `app-models/connectivity-notice.ts` (`noticeFor('lost' | 'back', { books })`, `null` for 0) +
`hooks/app/connectivityNoticeStore.ts` + `components/chrome/ConnectivityNotice.tsx` (mounted once in `App.tsx`). One
notice per shown change, only when URL / cloud imports run or wait (model downloads are not counted), replaced by the
next change, gone after 6 s or on Close. `role="status"`, polite, never takes focus; the close button is 44 × 44 on the
phone. The launch state is not a change.

## Wording

Every text is in `source/core/src/i18n/catalogue/{en,vi}/network.ts` (Main's in `main-messages.ts`). FR-016: three
parts separated by " — " — what can't be done now, that it needs an internet connection, what will happen / what to
do. `…Label` / `…Short` keys carry a short form, `…Detail` the third part. No "error" / "failed" / "lỗi" / "thất bại"
for a missing connection; the reassurance "Your books still open as usual" only in the queue card and the cloud panel;
Vietnamese per the spec 012 glossary. Checked by `tests/i18n/offline-wording.test.ts`. Marks use text or an icon besides
colour; disabled entries stay in the tab order with `aria-disabled` and the reason in `aria-describedby`.

## Checks

- Core vitest: `tests/app-models/connectivity.test.ts`, `network-failure.test.ts`, `import-queue-offline.test.ts`,
  `connectivity-notice.test.ts`, `book-opening.test.ts` (US4), `tests/i18n/offline-wording.test.ts`.
- `npm run spike:network:main`: guarded fetch on a local server (one real-time 15 s run; `-- --quick` skips it),
  reachability check, monitor with a fake clock, URL fetcher verdicts and temp-file cleanup, speech-model download cut
  mid-way, translation cleanup helper, startup sweep, `importQueue:save` validation.
- `npm run spike:network:queue`: the real `importQueueStore` + notice store with a fake host and fake connectivity.
- Unchanged: `spike:import:queue`, `spike:import:cleanup`, `spike:open:limits`, `spike:open:content`,
  `spike:transcription:main`.
- Manual M0–M14 in `specs/021-offline-network-handling/quickstart.md` (real Wi-Fi off, a hosts-file black hole, a
  OneDrive online-only file, NVDA, Tiếng Việt).
