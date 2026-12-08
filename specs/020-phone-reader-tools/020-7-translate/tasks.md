---

description: "Task list for 020-7 — Translate a selection on the phone (and the computer's waits)"
---

# Tasks: 020-7 — Translate a selection on the phone

**Input**: Design documents from `specs/020-phone-reader-tools/020-7-translate/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/host-translation-models.md](contracts/host-translation-models.md),
[contracts/translation-models-adapter.md](contracts/translation-models-adapter.md),
[contracts/phone-translate-ui.md](contracts/phone-translate-ui.md), [quickstart.md](quickstart.md). 020-1 (Tools, active
tool chip) and spec 011 (Translate mode in the four renderers) are shipped.

**Tests**: written first, and they must fail before their implementation:
- pure rules + manifest + gate in core (vitest);
- the host `translationModels` service, the phone `translation` group and the adapter in the Mobile suite (vitest);
- the computer's Main change in a spike with a stubbed worker.

The phone UI has no test runner. It is checked by typecheck / lint, the trials and the device pass in quickstart.md.

**Organization**: the spec has ONE story (US1, P1). Phase 2 builds the shared pieces. US1 is delivered in six
increments; each one ends at a checkpoint that can be tested on its own:
- **0**: measure the computer (D0);
- **1**: the computer's download no longer waits on the panel (FR-018i), then D1;
- **A**: the engine on the phone, then **trial T1 (FR-023)**;
- **B**: prompt + line;
- **C**: reader UI;
- **D**: More → Storage.

Trials and measurements close the story (**E**).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (different files, no dependency on an unfinished task). **[Story]**: US1.
- Paths are from the repository root:
  - Phone reader = `source/app/screens/Reader/phone/`;
  - Mobile host = `source/app/platforms/native/`;
  - Kotlin = `source/app/platforms/native/modules/local-server/android/src/main/java/expo/modules/readmate/localserver/`;
  - Desktop translation = `source/app/platforms/electron/translation/`;
  - Shared store = `source/app/screens/Reader/logic/translation/translationStore.ts`.
- Rules for every task:
  - The computer changes ONLY where a task says so (parent FR-017 exception, FR-018h / FR-018i): no IPC channel, no
    DTO in `ipc/api-types.ts`, no preload change, no prompt before the computer's downloads.
  - The RN host imports no core (OD-1): any bound copied from core is a literal with a comment naming its core source.
  - Nothing about a book (title, text, path) reaches the host or the network; only model ids and manifest entries cross
    `postMessage`.
  - New interface text in English AND Vietnamese (no "bạn").

---

## Phase 1: Setup

- [X] T001 Run `npm run sdk:test`, `npm run mobile:test`, `npm run mobile:typecheck:web`, `npm run typecheck`, `npm run lint` and `npm run check:desktop-baseline` from the repository root, and record any failure that exists before the change in this task (do not fix unrelated ones). Note: a local-only `source/app/platforms/native/ads/ads.config.json` with `enabled: true` makes `ads-config.test.ts` / `app-config.test.ts` fail. That is not caused by 020-7: run with the committed file (`git stash push -- <file>` … `git stash pop`).
  - **Baseline (2026-12-07, before 020-7 code)**: lint ✅; `sdk:test` ✅; `mobile:test` 3 failures unrelated to 020-7 (`ads-config` / `app-config` from the local-only `ads.config.json`, `import-audio` "cancel during details reading" flaky); `typecheck` fails with TS2322 in `transcription-service.ts` (166 / 208 / 582) from uncommitted spec 021 / transcription work; `check:desktop-baseline` 1 of 25 fails: "no new or removed migration" (031 of spec 020-5). On the committed 020-7 tree (with the committed `ads.config.json`): typecheck ✅, `sdk:test` 1710 ✅, `mobile:test` 459 ✅, `check:desktop-baseline` 24/25 (only the 031 check).
- [ ] T002 Build and install a development build on the FR-023 trial phone with `npm run android`. Record in this task the device model, Android version, RAM and the Android System WebView version (`chrome://version` in the WebView, or `adb shell dumpsys package com.google.android.webview | grep versionName`).
  - Not done here: needs the trial phone (device step for the person running the trials).

---

## Phase 2: Foundational (blocks every increment)

### Tests first (must fail before their implementation)

- [X] T003 [P] Create `source/core/tests/app-models/phone-translation.test.ts` for `source/core/src/app-models/phone-translation.ts` (T010):
  - `phoneTranslationRoute('en', 'vi', { multilingualAllowed: false })` → `{ kind: 'route' }` with the `Xenova/opus-mt-en-vi` manifest entry;
  - `('vi', 'ja', { multilingualAllowed: false })` → `{ kind: 'computer-only' }`; with `true` → a route on `Xenova/nllb-200-distilled-600M` with the FLORES hints of `resolveTranslationRoute`;
  - an unknown code → `{ kind: 'unsupported' }`; same source and target → `{ kind: 'unsupported' }`;
  - `downloadPrompt(model, { cellular, freeBytes })` → `{ kind: 'ask', sizeBytes, cellular }` when `freeBytes ≥ totalBytes + 200 MB` (200 × 1024 × 1024), else `{ kind: 'no-space', sizeBytes, freeBytes }`;
  - `modelDisplayName('Xenova/opus-mt-en-vi')` → the catalogue names "English → Vietnamese" (through the i18n params, not a literal); `modelDisplayName(NLLB_MODEL_ID)` → the multilingual name key;
  - `MODEL_FILE_SET` equals exactly `config.json`, `generation_config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`.
- [X] T004 [P] Create `source/core/tests/config/translation-model-manifest.test.ts`:
  - every value of `OPUS_PAIRS` (read through `resolveTranslationRoute` over every catalogue pair) and `NLLB_MODEL_ID` has an entry;
  - each entry has `revision` matching `^[0-9a-f]{40}$`, exactly the `MODEL_FILE_SET` files, `sizeBytes` integers ≥ 1, `sha256` matching `^[0-9a-f]{64}$`, and `totalBytes` = the sum of its files;
  - `multilingual` is true only for NLLB;
  - the `Xenova/opus-mt-en-vi` total is between 100 and 115 MB (measured 106.6 MB on 2026-12-06).
- [X] T005 [P] Create `source/core/tests/config/phone-multilingual-translation-gate.test.ts`: `defaultFeatures.phoneMultilingualTranslation` is `false` with the message "stays false until the FR-018c trial passes (specs/020-phone-reader-tools/020-7-translate/quickstart.md T2)". Model it on `tests/config/audiobook-transcription-gate.test.ts`.
- [X] T006 [P] Extend `source/core/tests/app-models/phone-reader-tools.test.ts` and `phone-reader-chrome.test.ts`:
  - `translate` has kind `'mode'`, `shippedOnPhone: true`, formats `['epub', 'pdf', 'txt', 'md']`, no options;
  - `isModeTool('translate')` is true; `isMarkTool` / `isDrawTool` stay false for it;
  - picking it in the chrome reducer sets `activeTool = 'translate'`, `open-book` resets it, picking another tool replaces it;
  - the new layer `'translate'` opens / closes like the other sheets and is closed first by Back.
- [X] T007 [P] Extend the step-timing test in `source/core/tests/perf/` (the file that covers `perf/step-timing.ts`): the flow `'responsiveness'` accepts the steps `'page-turn'`, `'route-change'` and `'translate'`, and a context of `{ host, label }` only.

### Implementation

- [X] T008 Write `source/scripts/translation-model-manifest.mjs` (developer script, never in CI) and add `"translation:manifest": "node source/scripts/translation-model-manifest.mjs"` to `package.json`. It:
  - collects every model id from core (`OPUS_PAIRS` through the catalogue + `NLLB_MODEL_ID`) by importing `source/core/src/services/translation/translation-languages.ts` with the repo's alias loader (as the spikes do);
  - for each, GETs `https://huggingface.co/api/models/{id}` (the `sha` = revision) and `https://huggingface.co/api/models/{id}/tree/{sha}?recursive=1`;
  - keeps the `MODEL_FILE_SET` files with `size` and `lfs.oid` (LFS files) or the SHA-256 of the downloaded small JSON files (non-LFS: fetch `resolve/{sha}/{path}` and hash);
  - fails on any missing file;
  - writes `source/core/src/config/translation-model-manifest.ts` (sorted by id, header comment "generated by … on {date}; do not edit") exporting `TRANSLATION_MODEL_MANIFEST: Readonly<Record<string, TranslationModelManifestEntry>>`.

  Sends no user data; uses a generic User-Agent.
- [X] T009 Run `npm run translation:manifest` and commit the generated `source/core/src/config/translation-model-manifest.ts`. Export it from `source/core/src/config/index.ts`. Declare `TranslationModelManifestEntry = { modelId, revision, multilingual, files: { path, sizeBytes, sha256 }[], totalBytes }` in the same file. T004 passes.
- [X] T010 Create `source/core/src/app-models/phone-translation.ts` (pure: no DOM, no timers, no fetch) with `MODEL_FILE_SET`, the `ModelStatus` type (`{ modelId, state: 'missing' | 'waiting' | 'downloading' | 'paused' | 'ready', totalBytes, doneBytes, pausedBecause?: 'background' | 'offline', failed?: { reason: 'hash_mismatch' | 'http_4xx' | 'no_space' }, linePosition?: number }`), `phoneTranslationRoute`, `downloadPrompt` and `modelDisplayName`. Export it from `source/core/src/app-models/index.ts`. T003 passes.
- [X] T011 [P] Add `phoneMultilingualTranslation: false` to `FeatureFlags` and `defaultFeatures` in `source/core/src/config/features.ts`, with the comment "020-7 FR-018c: true only after the trial passes (see tests/config/phone-multilingual-translation-gate.test.ts)". Do NOT touch the local-only `audiobookZipImportEnabled` line of the working copy. T005 passes.
- [X] T012 [P] In `source/core/src/app-models/phone-reader-tools.ts`:
  - add `'mode'` to `PhoneToolKind`;
  - change the row to `tool('translate', 'navigate', ALL, 'mode', true)`;
  - add `isModeTool(id)`;
  - make the reducer's tool-pick path in `source/core/src/app-models/phone-reader-chrome.ts` accept a `mode` tool as the active tool;
  - add the layer `'translate'`.

  T006 passes.
- [X] T013 [P] Add the flow `'responsiveness'` and steps `'page-turn' | 'route-change' | 'translate'` to `source/core/src/perf/step-timing.ts` (and its type lists). T007 passes.
- [X] T014 [P] Add every 020-7 string to `source/core/src/i18n/catalogue/en/` and `vi/`, with the same shape in both:
  - `reader-phone.ts` → `translate.*`: the sheet, Download / Not now, the prompt with `{pair}` `{size}`, mobile-data line, no-space line, offline line, Waiting / `{percent}%` / Paused (background / offline), Cancel, Retry, "Available on the computer only", the chip's "Translate mode on / off";
  - `settings.ts` → `storage.translationModels.*`: the card title, total "{count} models · {size}" as a `{ one, other }` plural, row states, Remove / Cancel / Retry, the confirmation title + body with `{name}` `{size}`, busy message, empty state;
  - `reader.ts` → `translation.modelReady` "{name} is ready" and `translation.multilingualModel`;
  - `chrome.ts` (or the toast's area) → nothing else.

  Follow `specs/012-app-ui-i18n/contracts/glossary.md` (no "bạn"); `npm run sdk:test` (glossary anchors) passes.
- [X] T015 Create `source/app/hooks/app/appToastStore.ts` (zustand: `message: { key, params } | null`, `show(key, params)` replaces the current one, auto-clear after 4 000 ms with the timer reset on each show) and `source/app/components/chrome/AppToast.tsx`:
  - `role="status"`, `aria-live="polite"`, text through `useT()`;
  - phone: bottom, above `PhoneNav` / the reader bars and the ad slot, below sheets, with `[data-mobile-host]` rules in `source/app/styles/phone.css`;
  - computer: bottom-centre, above `MiniPlayerBar`.

  Mount it once in `source/app/App.tsx` next to the spec 016 import card.

**Checkpoint**: `npm run sdk:test`, `npm run typecheck`, `npm run lint` pass. Nothing visible has changed yet.

---

## Phase 3: User Story 1 — Translate selected text (Priority: P1) 🎯 MVP

**Goal**: the reader translates a selection in any text format on the phone, offline once the pair's model is
there:
- models are downloaded after a size prompt, in the background, one at a time, paused outside the app, and resumed by
  themselves;
- they are listed and removable in More → Storage;
- nothing waits for a translation or a download, on the phone or the computer.

**Independent test**: quickstart **P1** on the trial phone, plus **D1** on the computer.

### Increment 0 — measure the computer as it is (SC-009a / SC-009b on the computer)

- [X] T016 [US1] Record the responsiveness steps with the spec 016 timer (`startStep` from `source/app/hooks/app/stepTimer.ts`; a no-op unless timing is on). In every case the context is `{ host, label }`, never a title / id / path, and the label comes from `localStorage['readmate.devTimingLabel']` (default `'baseline'`).
  - **`page-turn`**: start when the computer's Reader and the phone reader issue a turn (`source/app/screens/Reader/ReaderScreen.tsx` turn handlers; `MobileReaderScreen.tsx` / `logic/usePhonePageGestures.ts`); end on the renderer's next location change (`relocated` / page change callback).
  - **`route-change`**: in `source/app/App.tsx`, from the location change to the next animation frame after the new screen's first render.
  - **`translate`**: in the shared store, from `translationApi.translate` to its result.
- [X] T017 [US1] Write `source/app/platforms/electron/spikes/translation/run-responsiveness.mjs` and add `"spike:translation:responsiveness"` to `package.json`, with the same runner line as `spike:import:timing`. It:
  - reads `{userData}/logs/timing.jsonl` (Desktop) or a file passed with `--file` (phone lines pulled with `adb`);
  - keeps the flow `responsiveness`, groups by `label` and step, and prints median / max / count;
  - with `--compare baseline,<label>`, exits non-zero when the label's median > 120 % of the baseline median or any single step > baseline max + 500 ms;
  - exits non-zero if any line carries a field other than the allowed ones (no book can be named, as in `run-import-timing.mjs`).
- [ ] T018 [US1] Run quickstart **D0** on the computer (baseline / translate / download with an OPUS pair and with NLLB). Record the table in quickstart § Results and in this task. If `translate` or `download` fails the pass rule, open the profile (DevTools Performance) and write the cause here. T024 then applies; otherwise mark T024 "not needed".
  - Not done here: needs the computer run by a person (DevTools Performance); the tooling (T016 / T017) is in place.

### Increment 1 — the computer: a download no longer waits on the panel (FR-018i; parent FR-017 exception)

- [X] T019 [US1] Test first: write `source/app/platforms/electron/spikes/translation/run-translation-main.mjs` + `"spike:translation:main"` in `package.json`. It drives the real `translation-service.ts` with a stubbed `node:worker_threads` Worker (scriptable messages) and a fake `WebContents`, and checks:
  - (a) after `cancelTranslation(id)` of a request whose model is loading, later `progress` messages for that model still reach the window, up to `ready`;
  - (b) the window that never asked gets nothing;
  - (c) `releaseTranslationWorker()` returns `false` while a model load runs and `true` after `ready`;
  - (d) a load failure clears the watchers.

  It must fail before T020.
- [X] T020 [US1] In `source/app/platforms/electron/translation/translation-service.ts`:
  - add `modelWatchers: Map<string, Set<WebContents>>`, filled in `translate()` with the route's `modelId` and the sender;
  - in `handleWorkerMessage`, a `progress` message with no pending entry goes to the watchers of `message.modelId` (skip destroyed senders);
  - on `ready` (and on an `error` message for a load), clear that model's watchers;
  - track `loadingModels: Set<string>` from the progress statuses;
  - `releaseTranslationWorker()` returns `false` while `loadingModels.size > 0`.

  T019 (a)(b)(c)(d) pass.
- [X] T021 [US1] In `source/app/platforms/electron/translation/translation.worker.ts`, `serviceFor(modelId)` changes: when the previous `resident` is still `loading`, it is not disposed but moved to `parked: Map<string, LocalTranslationService>`; when its status leaves `loading` (`onStatusChange`), call `unload()` then `dispose()` and remove it from `parked`. A request for a parked model takes it back as `resident`. Extend T019 with a scripted pair switch: (e) the first model's load is not disposed while loading.
- [X] T022 [US1] Add approved entries for `translation-service.ts` and `translation.worker.ts` (reason: "020-7 FR-018i — a model download outlives the panel; parent FR-017 exception") to `source/scripts/desktop-main-changes.json`. `npm run check:desktop-baseline` passes.
- [X] T023 [US1] Make the shared store, `source/app/screens/Reader/logic/translation/translationStore.ts`, follow every model load:
  - add `modelLoads: Record<string, TranslationLoadProgressState>`;
  - `handleProgress` records EVERY event under `progress.modelId` before the `requestId` filter;
  - `ready` / an error removes the entry;
  - when `ready` arrives for a model that is not the current request's route model, or the popover is closed, call `useAppToastStore.getState().show('reader.translation.modelReady', { name })` (name from `modelDisplayName`);
  - `openForSelection` / language changes show `modelLoads[route.modelId]` as `loading-model` progress while it is loading, with no new download started by the store.

  In `source/app/screens/Reader/components/translation/TranslationPopover.tsx`, read the progress from `modelLoads` for the current route; the look is unchanged.
- [ ] T024 [US1] (Only if T018 found a freeze during a translation or a load.) Fix the cause named in T018 in `translation-service.ts` / `translation.worker.ts` / `translationStore.ts`, without changing what Translate does or shows. Add the files to T022's approvals. Otherwise mark this task "not needed (D0 passed)".
  - Waiting for T018 (only if D0 finds a freeze).
- [ ] T025 [US1] Run quickstart **D1** (steps 1–4) and `npm run spike:translation:main`, `npm run spike:translation:source`, `npm run spike:reader:toolbar`, `npm run check:desktop-baseline`. Record the results in quickstart § Results.
  - Automated part (2026-12-07): `spike:translation:main` 5/5 ✅; `spike:translation:responsiveness -- --self-test` ✅; `check:desktop-baseline` 24/25 (only the pre-existing migration-031 check). `spike:translation:source` stops at `no such module: fts5` (node:sqlite without FTS5 on migration 031 — spec 020-5, not 020-7); `spike:reader:toolbar` fails on the audiobook `transcript` rail (uncommitted transcription work, not 020-7). D1 steps 1–4 need a person at the computer.

**Checkpoint (computer)**: on the computer, a download goes on when the panel closes, reopening shows it, the toast
announces it, and D0's pass rule still holds.

### Increment A — the computer's model on the phone, then trial T1 (FR-023)

#### Tests first (must fail before their implementation)

- [X] T026 [P] [US1] Create `source/app/platforms/native/tests/translation-models-service.test.ts` for `host/translation-models-service.ts`, with the fake host fs of `tests/fake-host.ts` + a scriptable fake `fetch` (ranges, 200 instead of 206, 4xx, network error) + a fake lifecycle and network source. One case per row of [contracts/host-translation-models.md](contracts/host-translation-models.md) § Tests:
  - validation refusals for `modelId` (`^[A-Za-z0-9-]{1,64}/[A-Za-z0-9._-]{1,96}$`, no `..`), `revision` (`^[0-9a-f]{40}$`), `files` (1–8, only `MODEL_FILE_SET` paths, no duplicates), `sizeBytes` (integer 1 … 2 GiB per file, total ≤ 3 GiB), `sha256` (`^[0-9a-f]{64}$`);
  - the URL is `https://huggingface.co/{modelId}/resolve/{revision}/{path}`;
  - the line order; 4 MiB ranges; resume at the partial length after a re-hash; a `200` on resume restarts the file;
  - a hash mismatch → `missing` + `failed.hash_mismatch` + partial files deleted + the next model starts;
  - background pause / resume; offline pause / resume with the line not moving;
  - a restart resumes the head with no new `download`;
  - cancelling the head starts the next model;
  - `remove` returns `freedBytes` and deletes the folder; `remove` on a non-ready model → `NOT_READY`;
  - `NO_SPACE` (free < remaining + 200 MB);
  - the `changed` events: at most one per 500 ms while downloading, plus one on `ready`;
  - `translation-models.json` is written atomically and read back.
- [X] T027 [P] [US1] Create `source/app/platforms/native/tests/translation-bridge.test.ts` for `bridge/translation.ts`, with a fake worker port and a `node:sqlite` overlay store (as the other bridge tests):
  - `SAME_LANGUAGE`, `UNSUPPORTED_LANGUAGE` (incl. a `computer-only` pair while the flag is false), empty / > 20 000 chars → `INVALID_ARGUMENT`;
  - a model that is not `ready` → `MODEL_LOAD_FAILED` and no worker message;
  - a ready model → the worker's result;
  - `cancel` aborts the worker request; progress after the cancel still reaches `onProgress` with the original `requestId`;
  - `getSourceLanguage` / `setSourceLanguage` with the computer's rules (catalog code only, audiobook refused, `null` forgets, other `reading_state_json` keys untouched).
- [X] T028 [P] [US1] Create `source/app/platforms/native/tests/translation-models-adapter.test.ts` for `bridge/translation-models.ts`:
  - `download(modelId)` sends the core manifest entry unchanged;
  - `remove` is refused with `busy` while a translation with that model runs, and otherwise asks the worker to `release(modelId)` BEFORE calling the host;
  - `onChange` relays host events.

#### Implementation

- [X] T029 [US1] In Kotlin `LoopbackServer.kt`, add the route `GET /models/{token}/{org}/{name}/{file…}`. Matched on the raw path, it serves only final files under `{documents}/models/` (never `.partial`), with the existing `sendRanged` (`206` / `416`), `Cache-Control: no-store`, and `application/json` for `.json`, else `application/octet-stream`. Rules:
  - a wrong token → `403`;
  - `{org}` / `{name}` must match `[A-Za-z0-9._-]+` and not be `.` / `..`;
  - `{file…}` must be one of the six `MODEL_FILE_SET` paths (literal copy, with a comment naming core `phone-translation.ts`);
  - a missing file → `404`.
  - Kotlin unit tests (`:local-server:testDebugUnitTest`) 15/15 ✅ incl. two model-route tests; iOS answers 404 for `/models/…`.

  `LocalServerModule.kt` passes the documents root, as for books. Confirm the iOS server answers `404` for `/models/…` (it is not built).
- [X] T030 [US1] Create `source/app/platforms/native/host/translation-models-file.ts`: read / write `{documents}/translation-models.json` (version 1, shape in the contract) atomically (write a temp file, then rename), tolerate a missing / corrupt file (→ empty), and on read downgrade a `ready` entry whose files are missing or of the wrong size to `missing`.
- [X] T031 [US1] Create `source/app/platforms/native/host/translation-models-service.ts` for the requests `translationModels.list | status | download | cancel | remove`, validated exactly as T026. It:
  - keeps the line in `translation-models.json`;
  - downloads only the head: 4 MiB `Range` fetches appended to `models/.partial/{org}/{name}/{file}`, incremental `Sha256` from `host/sha256.ts`, re-hash of an existing partial file before resuming;
  - moves a verified file to `models/{org}/{name}/{file}`;
  - sets `ready` when all files are final and starts the next model;
  - on a hash mismatch / HTTP 4xx (not 416) deletes the model's partial files and sets `missing` with `failed`;
  - emits `translationModels` `changed` events (throttled to 500 ms, plus `ready`);
  - resumes the head at start-up.

  T026's non-lifecycle cases pass.
- [X] T032 [US1] Register the service and the event `translationModels` in `source/app/platforms/native/host/host-runtime.ts` and `host/protocol.ts`, following `readAloud` / `audio`. Without the local-server module (Expo Go), answer `NOT_AVAILABLE_ON_PLATFORM`.
- [X] T033 [P] [US1] Create `source/app/platforms/native/translation/web-translation-engine.ts`, a `TranslationEngineLoader` built on `@huggingface/transformers` (web build). It sets:
  - `env.allowRemoteModels = false`, `env.allowLocalModels = true`, `env.useBrowserCache = false`;
  - `env.localModelPath = {baseUrl}/models/{token}/`;
  - `env.backends.onnx.wasm.wasmPaths` = the bundled `ort-wasm-simd-threaded.mjs` / `.wasm` URLs;
  - `env.backends.onnx.wasm.numThreads = 1`;
  - and loads with `pipeline('translation', modelId, { dtype: 'q8', device: 'wasm' })`.

  The engine's `translate` / `dispose` match the computer's `TransformersTranslationEngine` (same `max_new_tokens`, `src_lang` / `tgt_lang` only for multilingual). Takes no book data at construction.
- [X] T034 [US1] Create `source/app/platforms/native/translation/translation.worker.ts` (module worker):
  - one core `LocalTranslationService` per model, `idleUnloadMs: 300_000`, one resident model, a parked load like T021;
  - messages `translate { id, text, route }`, `cancel { id }`, `release { modelId }` (dispose, then answer), `unloadIdle` (unload a model with no pending request);
  - posts progress with the first requester's id, as on the computer.

  Started lazily on the first translation from `bridge/translation.ts` with `new Worker(new URL('../translation/translation.worker.ts', import.meta.url), { type: 'module' })`, as `indexing/count-part.ts` does.
- [X] T035 [US1] In the root `vite.native.config.ts`, make the WebView build ship `node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs` and `.wasm` as hashed assets and pass their URLs to T033 (Vite `?url` imports of the two files). Keep `@huggingface/transformers` out of the initial chunk: only the worker imports it. Run `npm run build:web` and `npm run check:build-split`: no translation worker or transformers code in the Desktop bundle, no `onnxruntime-node` in the WebView bundle. Record the `web-dist` size difference in this task.
  - Done (2026-12-07): `onnxruntime-web/webgpu` is aliased to ONNX Runtime's WASM-only bundle in the WebView build (the WebGPU bundle would ship the 27 MB `asyncify` WASM); `ort-wasm-simd-threaded.mjs` (24 kB) + `.wasm` (14.3 MB, 3.7 MB gzip) are hashed assets imported with `?url` by the worker only; `transformers.web` (538 kB) and `translation.worker` (225 kB) are chunks referenced only by the worker. `web-dist`: 13 096 379 → 28 231 661 bytes (+15.1 MB, almost all the WASM binary). `check:build-split` ✅; no `onnxruntime-node` in the WebView bundle.
- [X] T036 [US1] Create `source/app/platforms/native/bridge/translation.ts`, the phone `translation` group with the `DesktopApi['translation']` shape:
  - pre-checks as Main (`SAME_LANGUAGE`, `UNSUPPORTED_LANGUAGE` through `phoneTranslationRoute` with `defaultFeatures.phoneMultilingualTranslation`, `sanitizeTranslationInput`, 20 000 chars);
  - host `status` ≠ `ready` → `MODEL_LOAD_FAILED`;
  - otherwise the worker;
  - progress relayed with the original `requestId`.
  - `bridge/stub.ts` (the Expo Go stand-in without a host channel) keeps `translation` in its feature groups: removing it would make `window.api.translation` undefined there and crash the reader; with no host there is nothing to translate anyway.

  Add `getTranslationSource` / `setTranslationSource` to `source/app/platforms/native/stores/overlay-store.ts`, using the shared `selectTranslationSource` / `patchTranslationSource` statements with the computer's rules. Replace `unavailableGroup('translation')` in `source/app/platforms/native/bridge/index.ts` (and drop `'translation'` from `bridge/stub.ts`). T027 passes.
- [X] T037 [US1] Create `source/app/platforms/native/bridge/translation-models.ts` (the `TranslationModelsAdapter` of the contract; `networkInfo` / `storageInfo` may answer fixed values until T041), `source/app/platforms/translationModels.native.ts` (re-export) and `source/app/platforms/translationModels.electron.ts` (`export const translationModels: TranslationModelsAdapter | null = null`). Put the adapter type in a shared file under `source/app/platforms/` (no suffix). `npm run check:platform-adapters` passes, and T028 passes.
- [X] T038 [US1] Create the development trial page `source/app/screens/Reader/phone/debug/TranslationTrialPage.tsx`. It is registered in `source/app/App.tsx` as `/spike/translation` only when `import.meta.env.DEV` and the phone host, like `BookIndexTrialPage`. It has:
  - "Download en → vi" / "Download NLLB" (calls `translationModels.download`, shows % and state);
  - a text box prefilled empty (the tester pastes the 500-character passage);
  - "Translate × 5" (en → vi or vi → ja) showing each run's ms and the first-run load ms;
  - "Unload".

  Interface text is in the catalogue or `// i18n-ignore: development trial page`.
- [ ] T039 [US1] Run quickstart **T1** on the trial phone (development build from `npm run android`). Record the device, Android / WebView versions, each run's time, the first-run load time, the peak WebView memory (`adb shell dumpsys meminfo <package>`), pass / fail and the date: in quickstart § Results, in this task and in the parent spec's trial results (SC-011). **If it fails, stop here**: research R14 (fallback re-plan with ML Kit) replaces increments B – D.
  - Not done here: device trial (T1) for the person with the trial phone; the trial page is `/spike/translation` in a trial build (`npm run android:trial`; `npm run android` builds the UI in production mode, without the trial pages).

**Checkpoint A**: T1 passed and recorded; `npm run mobile:test`, `mobile:typecheck:web`, `check:build-split` pass.

### Increment B — prompt and line (FR-018, FR-018e; Acceptance 2, 6; edge cases)

- [X] T040 [US1] In `host/translation-models-service.ts`, add the lifecycle and network parts:
  - pause between chunks on `lifecycle` `background` (`pausedBecause: 'background'`) and resume on `active`;
  - a fetch error while `expo-network` reports no connection → `paused` / `'offline'`, resumed on the "connected" event or `active`; the line does not move;
  - check `NO_SPACE` (free < remaining + 200 MB) when confirmed and before each file;
  - add `translationModels.networkInfo` → `{ connected, cellular }` and `storageInfo` → `{ freeBytes }` (`Paths.availableDiskSpace`).

  A Wi-Fi → mobile-data switch changes nothing. T026 passes in full. Update `bridge/translation-models.ts` to call the real `networkInfo` / `storageInfo`.
- [X] T041 [US1] Extend the shared store `translationStore.ts`; when `translationModels` (from `@app/platforms/translationModels`) is `null` (the computer), the new step is skipped entirely.
  - Before translating, resolve the route through `phoneTranslationRoute` and ask `translationModels.status(modelId)`:
    - `missing` → status `'needs-download'` with `download = { modelId, sizeBytes, cellular, noSpace? }`, from `networkInfo` / `storageInfo` + `downloadPrompt`;
    - `waiting` / `downloading` / `paused` → `modelState` with no request;
    - `ready` → translate.
  - Add `confirmDownload()` → `translationModels.download` and then show `modelState`; `cancelDownload()` → `translationModels.cancel`; "Not now" → keep `needs-download`.
  - A `computer-only` target is refused with `reader-phone.translate.computerOnly`.
  - Subscribe to `translationModels.onChange`: when the current route's model becomes `ready`, translate the waiting selection.
  - Done (2026-12-07): `status` gains `needs-download` / `downloading-model` / `computer-only`, with `download` (prompt: size, cellular, offline, no space, previous failure) and `modelState`; `confirmDownload` / `cancelDownload` / `handleModelChange`; the subscription starts with `startTranslationProgress()`. "Not now" closes the sheet (nothing is sent anywhere).
- [X] T042 [US1] Wire the worker's memory handling in `bridge/translation.ts`: send `unloadIdle` to the worker on the host lifecycle `background` and on the 020-5 `memoryLow` signal (the existing bridge listener). Terminate and recreate the worker after a load failure.

**Checkpoint B**: on the trial page, a confirmed download pauses in the background and resumes, survives a force-stop,
pauses offline, and the line orders two models.

### Increment C — the reader UI (FR-018b, FR-018d, FR-018h; Acceptance 1, 3, 5, 8)

- [X] T043 [US1] Create `source/app/screens/Reader/phone/components/MobileTranslationSheet.tsx` per [contracts/phone-translate-ui.md](contracts/phone-translate-ui.md) §2:
  - `MobileSheet`, max height 55 % of the viewport, the page under it scrollable;
  - header: source `LanguageCombobox` · Swap · target `LanguageCombobox`, with `computer-only` targets disabled plus their reason;
  - body by status: `translating` / `loading-model`, `done` (selectable text, Copy, Listen through `toggleSpeak`), `needs-download` (prompt text with size, the mobile-data line, the no-space line without a Download button, the offline line), `waiting` / `downloading` / `paused` (text + Cancel; the sheet can close), `error` (+ Retry);
  - every control ≥ 44 pt and named; progress text in `aria-live="polite"`, whole-percent changes only.
  - Built without `MobileSheet`: that sheet has a full-screen backdrop, which would make the page under it unselectable (contract §2 wants it selectable). `MobileTranslationSheet` is its own bottom panel (≤ 55 dvh, z below the selection bar, `useBackClose`). `LanguageCombobox` gained an optional `disabledReason` (the computer never passes it).
- [X] T044 [US1] In `source/app/screens/Reader/phone/MobileReaderScreen.tsx`:
  - mount the sheet as the chrome layer `'translate'` with `useBackClose`; closing it calls the store's `close()` (stops the running translation, FR-018h);
  - call `useTranslationStore.getState().setContext({ setToast })` with the phone reader's toast;
  - call `resetForNewBook(bookId)` on open, as the computer's Reader does.
  - The screen reuses the computer's `useReaderTranslation` (context, app-wide progress, `resetForNewBook`); the layer `translate` does not count as covering the page (selection watch and the chip stay on); the selection bar path closes the `selection` layer BEFORE opening `translate` (a layer closes every layer above it).
- [X] T045 [P] [US1] Add a Translate button to `source/app/screens/Reader/phone/components/MobileSelectionBar.tsx` (normal reading and every Mark text tool's bar). It calls `useTranslationStore.getState().openForSelection({ text, lang })` with the selection's language hint (EPUB `lang`, PDF `/Lang`, `''` for TXT / Markdown), then clears the selection bar.
- [X] T046 [P] [US1] Make the Tools row pick `translate` as the active tool in `MobileToolsSheet.tsx`, `phoneToolMeta.ts` and `MobileReaderIcons.tsx`, with the chip label "Translate" and the announcement "Translate mode on / off" from T014. Keep `MobileActiveToolChip.tsx`'s ✕ behaviour.
- [X] T047 [US1] In `source/app/screens/Reader/phone/logic/useReadingSurface.tsx`, when `activeTool === 'translate'`, pass the four renderers' existing `translateModeActive = true` and `onTranslateDragEnd = (info) => useTranslationStore.getState().openForSelection(info)` (EPUB, PDF, TXT, Markdown, as `ReaderScreen.tsx` does), and show no selection bar. Mirror `activeTool === 'translate'` into `useTranslationStore.setMode`. Never pass stand-in callbacks (spec 019 rule).
  - Deviation (as built): the renderers' `translateModeActive` drag path is not passed on the phone. It follows a pointer drag, while a phone selection is made with a long press and handles; instead the finished pending selection is translated once (`autoMarkStep`, the Mark text tools' rule), with its language hint, and no selection bar shows. `setMode` mirrors `activeTool === 'translate'` in `MobileReaderScreen`.

**Checkpoint C**: quickstart P1 steps 1, 8, 9, 10, 12 pass on the phone; the computer's Reader is unchanged
(`spike:reader:toolbar`).

### Increment D — More → Storage and the "ready" message on every screen (FR-018f, FR-018g; Acceptance 4, 7)

- [X] T048 [US1] Remove `'storageSettings'` from `MOBILE_UNAVAILABLE` in `source/app/platforms/host.native.ts`, and add `case 'storage': return <PhoneStorageSettings />` to `source/app/screens/Settings/phone/PhoneSettingsSectionPage.tsx` (update the comment that says Storage is never visible on the phone: 020-7 FR-018f).
- [X] T049 [US1] Create `source/app/screens/Settings/phone/logic/translationModelsStore.ts` (zustand, phone only):
  - `models: ModelStatus[]` (ready first, then the line), `totalReadyBytes`, `removing: string | null`, `error: MessageKey | null`;
  - `load()` → `translationModels.list()`; `subscribe()` → `onChange` upserts;
  - `remove(id)`, `cancel(id)`, `retry(id)` (= `download`).

  It holds no download logic.
- [X] T050 [US1] Create `source/app/screens/Settings/phone/PhoneStorageSettings.tsx` per contract §3. It shows ONE card, "Translation models":
  - the total line;
  - rows with name / size / state (Ready, Waiting, `{percent}%`, Paused, Failed: reason) and Remove / Cancel / Retry;
  - the empty state.

  Remove opens a confirmation with the name and freed size; confirm → `remove`; `busy` shows the busy message. The list and total refresh from the host answer. Controls are ≥ 44 pt (the phone `.settings-action` hooks of spec 014).
- [X] T051 [US1] Announce downloads that finish anywhere in the app. Add a small hook `source/app/hooks/app/useTranslationModelReadyToast.ts`, mounted once in `App.tsx`. When `translationModels` is non-null (phone), it subscribes to `onChange` and calls `appToastStore.show('reader.translation.modelReady', { name })` when a model becomes `ready`. Avoid a double toast: when the shared store already announced the same model (T023 / T041), it marks it shown in the toast store.
  - Calls `announcePhoneModelReady` (store) only on a change from the line (waiting / downloading / paused) into `ready`; skipped when the open sheet waits for that model (it translates instead); `announceOnce('model-ready:' + id)` prevents a double message.

**Checkpoint D**: quickstart P1 steps 2, 3, 11 pass: the Storage list, Cancel, Remove with confirmation, the total,
and the toast on the Library.

### Increment E — trials and measurements (FR-018c, SC-009, SC-009a, SC-009b)

Prepared (2026-12-08): one `npm run android:trial` build serves T2, M1 and P1 — the exact steps and commands are in
quickstart § "Increment E — run sheet". Phone timing now also works in a trial build (`native/bridge/app.ts`: the trial
flag counts like a development build; the `readmate.devTiming` opt-in is still required; a release never has the flag).
Before that, M1 could not be measured on the trial build: it is a production build, where timing was always off.

- [ ] T052 [US1] Run quickstart **T2** (NLLB vi → ja, 3 runs) on the trial phone. Record the result and the date in quickstart § Results and the parent spec's trial results.
  - **Pass**: set `phoneMultilingualTranslation: true` in `source/core/src/config/features.ts`; change the gate test of T005 to expect `true`, with the message naming this trial's date; commit both with the result.
  - **Fail**: leave both as they are, and check that vi → ja shows "Available on the computer only".
  - Not done here: device trial (T2) — `phoneMultilingualTranslation` stays `false`; vi → ja shows "Available on the computer only".
- [ ] T053 [US1] Run quickstart **M1** on the phone (`baseline`, `download` with the largest model the phone offers, `translate`, `load`), then `npm run spike:translation:responsiveness -- --file <pulled timing file> --compare baseline,<label>` for each label. Record the tables in quickstart § Results.
  - Not done here: device measurement (M1).
- [ ] T054 [US1] Run quickstart **P1** in full (steps 1–12) on the trial phone, and record each step's result in quickstart § Results.
  - Not done here: device pass (P1).

**Checkpoint (story)**: D0, D1, T1, T2, M1 and P1 are recorded; SC-009, SC-009a and SC-009b pass on both hosts.

---

## Phase 4: Polish & cross-cutting

- [X] T055 [P] Add the reason for `translationModelsStore` to `specs/008-shared-core-architecture/contracts/phone-ui.md`: it mirrors host-owned download state that the computer does not have, and the shared store is per-reader.
- [X] T056 [P] Add a note under FR-010 of `specs/014-mobile-settings-layout/spec.md`: "Storage is shown on the phone since 020-7 FR-018f (translation models only)".
- [X] T057 [P] Add a "Translate (020-7)" section to `docs/implementation_plan/phone_reader.md`: the engine in the WebView worker, the manifest, the host service, the loopback route, the adapter, the sheet / tool / Storage, the trials, and the computer's FR-018i change.
- [X] T058 [P] Add a paragraph to `CLAUDE.md` (Mobile app → phone reader), summarising 020-7: the rules not to "simplify" (remote models off in the worker, a hash per file before `ready`, only the line's head downloads, the computer's download outlives the panel through Main's model watchers), the new scripts `translation:manifest`, `spike:translation:main` and `spike:translation:responsiveness`, and the gate `phone-multilingual-translation-gate`.
- [X] T059 Run `npm run check` and `npm run check:desktop-baseline` from the repository root (with the committed `ads.config.json`), fix every failure caused by 020-7, and mark the spec's checklist / status as implemented.
  - Done (2026-12-07, on the committed tree with the committed `ads.config.json`): `npm run check` ✅ (core 1710, mobile 460, boundaries, platform adapters, builds, build-split); `check:desktop-baseline` 24/25 — the only failure is the pre-existing "no new or removed migration" (031 of spec 020-5). `spike:reader:toolbar` still fails on the audiobook `transcript` rail, as before 020-7 (not a Reader toolbar change of 020-7). Status: implemented; the device trials T002, T018, T039, T052 – T054 (D0, D1 steps, T1, T2, M1, P1) remain for a person with the computer / trial phone.

---

## Dependencies & execution order

- **Phase 1 → Phase 2 → Phase 3.** Within Phase 2: T003 – T007 (tests) before T008 – T013. T008 → T009 → T010 (the route needs the manifest). T014 and T015 can run any time in Phase 2.
- **Increment 0 → 1** (the computer): T016 → T017 → T018 → T019 → T020 → T021 → T022 → T023 → (T024) → T025.
- **Increment A** needs Phase 2. It can run in parallel with increments 0 – 1 (different files), except T023 / T041, which both edit `translationStore.ts`: T041 comes after T023. Order: T026 – T028 (tests) → T029 – T037 → T038 → **T039 (trial T1, gate for B – D)**.
- **B** after A (T040 → T041 → T042). **C** after B (T043 → T044; T045 ∥ T046; then T047). **D** after B (T048 → T049 → T050 → T051), and can run in parallel with C.
- **E** after C and D: T052 (can start right after A with the trial page), T053, T054.
- **Phase 4** after E.

## Parallel examples

```text
# Phase 2 tests, all at once:
T003 phone-translation.test.ts · T004 manifest test · T005 gate test · T006 tools / chrome tests · T007 step-timing test

# Phase 2 implementation, once T009 is in:
T011 feature flag · T012 tools / chrome · T013 step timing · T014 strings · T015 app toast

# Increment A tests:
T026 host service · T027 phone translation bridge · T028 adapter

# Increment A, independent files:
T029 Kotlin route · T030 models JSON file · T033 web engine loader

# Increment C:
T045 selection-bar button · T046 Tools row / chip
```

## Implementation strategy

- **MVP** = Phase 2 + increments A – C. The phone translates a selection after a prompt, with the computer's model
  (P1 steps 1, 8 – 10, 12).
- Increments 0 – 1 (the computer) can ship on their own any time after Phase 2. They fix FR-018i on the computer and
  need nothing from the phone.
- D (Storage) and E (trials / measurements) complete the story. The story is done only when SC-009, SC-009a and
  SC-009b are recorded on both hosts.
- If **T1 fails**, stop after increment A. Re-plan with the fallback (research R14), keep Phase 2, increments 0 – 1 and
  the host download service, and replace the WebView engine.
- Commit after each checkpoint (the owner's auto-commit rule). Never commit the local-only `ads.config.json` /
  `audiobookZipImportEnabled` changes.
