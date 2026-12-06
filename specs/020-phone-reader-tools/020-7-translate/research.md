# Research: 020-7 — Translate a selection on the phone (and the computer's waits)

**Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-06

What the computer does today (read in the code, 2026-12-06):

- **Engine**: `@huggingface/transformers` 4.3.2 + `onnxruntime-node` 1.30 in a `worker_threads` worker of Main
  (`platforms/electron/translation/translation.worker.ts`). One `LocalTranslationService` (core) per model. Weights
  `q8`. Idle unload after 5 min.
- **Models**: `Xenova/opus-mt-*` pair models (≈ 67 pairs, `OPUS_PAIRS` in core `translation-languages.ts`), else
  `Xenova/nllb-200-distilled-600M` for every other pair. Measured on this machine: `opus-mt-en-vi` q8 = 6 files,
  106.6 MB (encoder 47.1 MB, merged decoder 54.4 MB, tokenizer 5.2 MB, 3 small JSON).
- **Download**: implicit, inside the first `translate()` of a pair. Transformers.js fetches
  `huggingface.co/{model}/resolve/main/{file}` into `{userData}/models/{org}/{name}/{file}`. No prompt and no size
  known beforehand. The revision is not pinned.
- **Progress**: `translation:progress` events tagged with the `requestId` that started the load.
- **Cancel**: `translation:cancel` deletes the request from Main's `pending`. The worker's shared load keeps going
  (core `acquireEngine`: "one caller's abort only stops its wait, not the download"), but Main then DROPS its progress
  events, and the worker DISPOSES a still-loading model when another pair is asked (`serviceFor`).
- **UI**: `useTranslationStore` (renderer, zustand): mode, popover, source / target, remembered source per book
  (spec 011), status `loading-model | translating | done | error`. `TranslationPopover` is a non-modal, draggable
  panel. Toasts go through `setToast` of the Reader screen only.
- **Phone**: the `translation` group answers `NOT_AVAILABLE_ON_PLATFORM` (`bridge/index.ts:85`). The shared overlay
  statements already preserve and patch `translationSourceLang` (`core/src/db/overlay/statements.ts`). The Storage
  section is hidden on the phone (`storageSettings` in `MOBILE_UNAVAILABLE`).

---

## R1 — Where the phone runs the model

- **Decision**: the computer's model files with the same library, `@huggingface/transformers` (web build), on
  `onnxruntime-web`'s CPU WASM backend (`ort-wasm-simd-threaded.wasm`, 14.3 MB), in a dedicated module **Web Worker**
  of the WebView (`platforms/native/translation/translation.worker.ts`). One thread (`numThreads = 1`).
- **Rationale**:
  - This is the only way to keep the computer's model, pairs and results (FR-018a), with no native ML code.
  - A Web Worker keeps inference off the WebView's main thread, so taps, scrolling and page turns are never blocked
    (FR-018h, SC-009b).
  - One thread leaves the other cores to the WebView and the OS. Threads would also need cross-origin isolation
    (COOP / COEP headers on every UI response), which the local server does not send and the EPUB iframes would not
    survive.
  - Core `LocalTranslationService` is reused as is (lazy load, one model, serialised requests, idle unload), behind a
    new `TranslationEngineLoader` for the web build. This is exactly what the core port was written for (its doc
    names "a native module on mobile").
- **Alternatives rejected**:
  - **ONNX Runtime Mobile in Kotlin**: a second engine and a second tokenizer path, with no shared code. It does not
    give the computer's results bit for bit unless the tokenizer is ported.
  - **WebGPU / JSEP build (28 MB)**: no WebGPU in Android WebView on mid-range phones, so it adds APK size for nothing.
  - **Running in the WebView main thread**: blocks the UI for seconds per passage.
- **Trial (FR-023, quickstart T1)**: `opus-mt-en-vi` on the trial phone must translate 500 characters in ≤ 5 s,
  offline, and the app must not be closed for lack of memory. This runs FIRST (increment A), with the model files put
  on the phone by the development download of R3 before any UI exists. If it fails, see R14.

## R2 — Pinned model manifest (sizes before downloading)

- **Decision**: a generated, committed manifest
  `source/core/src/config/translation-model-manifest.ts`, holding for every model id of `OPUS_PAIRS` +
  `NLLB_MODEL_ID`:
  - the pinned `revision` (the commit sha of the repo at generation time);
  - the q8 file list: `config.json`, `generation_config.json`, `tokenizer.json`, `tokenizer_config.json`,
    `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`;
  - each file's `sizeBytes` and LFS `sha256`, plus the model's `totalBytes`.

  It is written by `source/scripts/translation-model-manifest.mjs`, a developer script run by hand. The script reads the
  Hub's `api/models/{id}/tree/{rev}` and fails on any missing file. It is never run in CI or by the app.
- **Rationale**:
  - FR-018 needs the size BEFORE the download.
  - The phone's partial / resumed download (FR-018e) needs fixed URLs: `resolve/{sha}`, not `main`.
  - The spec says "a partial model is never used", which needs a hash per file.
  - Pinning only on the phone leaves the computer untouched (FR-017). Both still use the same repos and q8 files.
- **Deviation noted**: the spec's assumption "same pinned source as the computer's models" is only half true today,
  because the computer downloads `main` unpinned. The phone pins to the same repos and files. The computer is not
  changed: re-pinning it is outside the FR-017 exception.
- **Alternatives rejected**:
  - **Asking the Hub for sizes at prompt time**: an extra network round trip, sizes that change under the user, and no
    hash.
  - **Shipping sizes only, without hashes**: a truncated or corrupted file could be used.

## R3 — Who downloads on the phone

- **Decision**: the **RN host** downloads, in a new host service `translationModels.*`
  ([contracts/host-translation-models.md](contracts/host-translation-models.md)):
  - ranged `fetch` requests of 4 MiB (`Range: bytes=a-b`), appended to `models/.partial/{org}/{name}/{file}`;
  - each file hashed incrementally with `host/sha256.ts` (spec 008);
  - when a file's size and hash match the manifest it moves to `models/{org}/{name}/{file}`; when all files are there
    the model is `ready`;
  - a host-owned JSON `translation-models.json` holds the line (order, state, bytes done) so it survives the app being
    closed (FR-018e).
- **Rationale**:
  - The host's file APIs write app storage directly. The WebView never holds model bytes, so there is no 100 MB
    `postMessage`.
  - Ranged chunks give resume for free after a pause, a lost connection or a restart. On a resume the partial file is
    re-hashed from disk once, because the hash state is not persisted.
  - The host already has the per-launch lifecycle (`host/lifecycle.ts`) to pause in the background (clarification
    2026-12-06 B), and `expo-network` to detect mobile data and the connection coming back.
  - The host imports no core (OD-1). The WebView sends the manifest entry with each `download` request, and the host
    validates its shape (host allowlist `https://huggingface.co/`, path regex, size caps; see the contract).
- **Alternatives rejected**:
  - **`expo-file-system/legacy` `createDownloadResumable`**: one file per call, resume data in memory only, no
    incremental hash, and a legacy API.
  - **Downloading in the WebView worker (transformers.js fetch)**: dies with the WebView, has no Range resume, and
    the files would land in the WebView Cache API (cleared by the OS, not listable for Storage).
  - **An Android `DownloadManager` / foreground service**: rejected by the clarification (no download outside the
    app, no system notification).

## R4 — How the WebView worker reads the downloaded files

- **Decision**: a new loopback-server route `GET /models/{token}/{org}/{name}/{file…}` serving
  `{documents}/models/{org}/{name}/{file}` with `Range` support and `Cache-Control: no-store`. The worker sets these
  transformers.js options:
  - `env.allowRemoteModels = false`;
  - `env.allowLocalModels = true`;
  - `env.localModelPath = {baseUrl}/models/{token}/`;
  - `env.useBrowserCache = false`;
  - `env.backends.onnx.wasm.wasmPaths` = the bundled `ort-wasm-simd-threaded.{mjs,wasm}` under the UI's own `/assets/`.

  The token is a path segment, because transformers.js builds `localModelPath + modelId + '/' + file` and a `?t=`
  query would not survive.
- **Rationale**:
  - Same origin as the UI, and the same token rule as `/books` and `/covers` (spec 008 T054).
  - The route is validated on the raw path (`[A-Za-z0-9._-]` segments, a fixed set of file names, no `..`), like the
    existing `APP_ROUTE`.
  - With remote models off, the phone can never fetch a model behind the user's back (FR-018: no download without the
    prompt). An unready model is a clear local miss.
- **Alternatives rejected**:
  - **A `customCache` reading files over the bridge**: chunks over `postMessage` for ~100 MB.
  - **The Cache API**: see R3.

## R5 — Gating pairs on the phone (FR-018a, FR-018c)

- **Decision**: core `app-models/phone-translation.ts` holds the pure rules:
  - `phoneTranslationRoute(source, target, { multilingualAllowed })` returns
    `{ kind: 'route', route, model: manifestEntry } | { kind: 'computer-only' } | { kind: 'unsupported' }`;
  - the flag is a new feature flag `features.phoneMultilingualTranslation`, `false` in every commit until the FR-018c
    trial passes (gate test `tests/config/phone-multilingual-translation-gate.test.ts`, like the transcription gate);
  - the language pickers on the phone show `computer-only` targets disabled with the reason "available on the
    computer only".
- **Rationale**: the trial result changes a single committed value; the pickers and the store read one rule. The
  computer never reads the flag.
- **Alternatives rejected**: deciding at run time from free RAM. It is not reliable, and the spec wants a recorded trial
  result.

## R6 — The shared store: what changes, for whom

- **Decision**: the computer's `useTranslationStore` is the phone's store too (no copy, no Mobile-only translation
  store). It gains:
  1. **Model loads, not request loads** (both hosts, FR-018i / FR-018e):
     - `modelLoads: Record<modelId, LoadState>` is fed by EVERY progress event, whatever its `requestId`;
     - the popover / sheet shows the load of the CURRENT route's model;
     - when a model reaches `ready` and no visible request is waiting on it, the store raises the app-wide toast "{model}
       is ready" (R9).
  2. **`needs-download` status (phone only)**: before translating, the store asks the platform adapter
     `translationModels` (R7) for the route's model state. On the computer the adapter is `null`, so the step is
     skipped and the computer's path is unchanged. On the phone:
     - `missing` → status `needs-download` with `sizeBytes`, `onMobileData` and `freeBytes`; the sheet shows the
       prompt;
     - `waiting` / `downloading` / `paused` → the progress, with Cancel;
     - `ready` → translate.
  3. **An unwanted translation is stopped** (FR-018h): already true (`cancelInFlight` on close / new selection /
     language / book change). It is kept, and now documented as a requirement.
- **Rationale**:
  - One store keeps the remembered source (FR-018b), the language rules and the mode identical on both hosts.
  - The computer's change is limited to (1), which FR-018i needs.
  - The phone-only branch hides behind an adapter that is `null` on Desktop (spec 009 pattern, like
    `readAloudEngine`).
- **Alternatives rejected**: a phone-only translation store. It duplicates spec 011's rules, and a Mobile-only store
  needs a written reason (phone-ui.md), which there is none for here.

## R7 — Phone-only API surface: a platform adapter, not a `Window['api']` group change

- **Decision**:
  - `@app/platforms/translationModels`: `translationModels.electron.ts` exports `null`; `translationModels.native.ts`
    re-exports `platforms/native/bridge/translation-models.ts`. That bridge offers `list`, `status`, `download`,
    `cancel`, `remove`, `onChange`, `networkInfo` and `storageInfo`
    ([contracts/translation-models-adapter.md](contracts/translation-models-adapter.md)).
  - The phone's `translation` group (translate / cancel / onProgress / get / setSourceLanguage) implements the existing
    `DesktopApi['translation']` shape: `platforms/native/bridge/translation.ts` drives the WebView worker, and the
    phone overlay store uses the shared statements.
- **Rationale**:
  - `DesktopApi` stays as it is: no new IPC channel and no preload change on the computer (FR-017).
  - Model management is a phone need (the prompt, the line, Storage).
  - `check:platform-adapters` and `check:build-split` already enforce the pattern.
- **Alternatives rejected**: a `translationModels` group on `DesktopApi`. It would force Desktop channels for
  features the computer does not have.

## R8 — The computer's fix (FR-018h / FR-018i, exception to parent FR-017)

- **Decision**: measure first (quickstart D0, SC-009b / SC-009a on the computer), then change only what is needed for
  FR-018i, which is required anyway:
  - **Main** `translation-service.ts`: keep a `modelWatchers: Map<modelId, Set<WebContents>>`, filled by every
    `translate()`. Progress for a request that is no longer pending is still sent to the watchers of its `modelId`,
    until `ready` or a load failure. `releaseTranslationWorker()` also refuses (`busy`) while a model load runs, so
    removing another model cannot kill a download.
  - **Worker** `serviceFor`: a previous model that is still `loading` is parked, not disposed. When its load settles it
    is unloaded at once (the files stay cached, the weights are freed). There is still one resident model for
    inference.
  - **Renderer**: R6 (1) and the app-wide toast (R9).
  - Same DTOs, same channels, same popover look.

  If D0 shows a freeze during translation (SC-009b), the fix belongs to the same files (worker / Main messaging) and is
  recorded in the plan's measurement table. Reading the code, nothing runs inference or loading on Main or the
  renderer.
- **Rationale**: the smallest change that keeps a download alive and visible after the panel closes. Everything else of
  the computer stays (the clarification: no line, no Storage progress, no resume after quit).
- **Alternatives rejected**: a separate download path on the computer, like the phone's. It is more Desktop change than
  the clarification allows.

## R9 — App-wide toast

- **Decision**: a small `hooks/app/appToastStore.ts` (zustand, one message at a time, 4 s, `role="status"`) and
  `components/chrome/AppToast.tsx` mounted once in `App.tsx`, above every route (both hosts). It is used only for
  "model ready" in this feature. On the phone it sits above the tab bar / reader bars and below sheets.
- **Rationale**:
  - FR-018f / FR-018i ask for the message "on whatever screen the reader is on". Today toasts exist only per screen
    (the Reader's `setToast`, the Library's import toasts).
- **Alternatives rejected**: the Reader toast alone. It is not shown in the Library, Collections or More.

## R10 — Pausing, resuming, mobile data, free space (phone)

- **Decision**: in the host service:
  - **Background**: `lifecycle` `background` makes the running download pause between chunks; `active` resumes it.
    After a restart, the host's start-up resumes the line from `translation-models.json`, without a new prompt
    (Edge Cases).
  - **Lost connection**: a failed chunk fetch with no network makes the download pause (`paused: 'offline'`); the
    `expo-network` "connected" event resumes it. The line does not move on.
  - **Permanent failure**: an HTTP 4xx other than 416, or a file whose size / hash does not match after its last byte,
    deletes that model's partial files and sets it back to `missing` with `failed: <reason>` (Retry). The next model in
    line starts.
  - **Mobile data**: `networkInfo()` gives `{ connected, cellular }` from `expo-network`, read when the prompt opens.
    A switch from Wi-Fi to mobile data during a download changes nothing.
  - **Free space**: `storageInfo()` gives `{ freeBytes }` (`Paths.availableDiskSpace`). The prompt refuses when the
    model is larger than the free space minus a 200 MB margin.
- **Rationale**: these are the spec's edge cases, nearly one to one, and all of them are host facts.

## R11 — Removing a model (FR-018g)

- **Decision**:
  - The WebView first asks the worker to dispose the model if it is loaded.
  - If a translation is running with that model, the removal is refused (`busy`, as on the computer).
  - Otherwise the host deletes `models/{org}/{name}/` (and any `.partial` of it) and answers the freed bytes; the list
    and total are refreshed.
  - Cancelling a waiting / downloading / paused model deletes its partial files and takes it out of the line.
- **Rationale**: as on the computer (refuse while translating); nothing of the model stays on the phone.

## R12 — Phone UI

- **Decision** ([contracts/phone-translate-ui.md](contracts/phone-translate-ui.md)):
  - **Sheet**: `MobileTranslationSheet`, a bottom sheet (layer `translate` in the phone chrome reducer, `useBackClose`)
    reading `useTranslationStore`. It has:
    - source / target pickers (the computer's `LanguageCombobox` in the sheet; `computer-only` targets disabled);
    - Swap;
    - the result, Copy, and listen (`toggleSpeak`, as on the computer);
    - the states `needs-download` (prompt) / `downloading` (progress + Cancel) / error.

    It never covers the selection's top half: max height 55 % of the screen, and the page under it stays scrollable.
  - **Selection bar**: a Translate button (both normal reading and every Mark text tool's bar) →
    `openForSelection(selection)`.
  - **Tools panel**: `translate` becomes the new kind `'mode'` in `PHONE_TOOLS` (`shippedOnPhone: true`). Picking it
    makes `activeTool = 'translate'` (chip, ✕, ended by another tool or a book change). The surface then passes the
    renderers' existing `translateModeActive` + selection-finished callback (spec 011), so each finished selection
    opens the sheet translated, with no selection bar.
  - **More → Storage**: `PhoneStorageSettings`, the translation models only (state, size, %, Cancel, Remove, total),
    backed by `translationModelsStore` (phone-only zustand store mirroring the host's `translationModels` events; the
    reason is recorded in `specs/008-shared-core-architecture/contracts/phone-ui.md`). `storageSettings` leaves
    `MOBILE_UNAVAILABLE` and `PhoneSettingsSectionPage` renders `storage`. This supersedes spec 014 FR-010 for Storage
    only.
- **Rationale**:
  - A sheet is the phone's pattern for every reader panel (Marks, ToC, Appearance) and works one-handed.
  - The renderers already know Translate mode (spec 011), so there is no stand-in callback (spec 019 rule).

## R13 — Measuring SC-009 / SC-009a / SC-009b

- **Decision**: extend the spec 016 step timer (`hooks/app/stepTimer.ts`, core `perf/step-timing.ts`) with a flow
  `responsiveness` and the steps:
  - `page-turn`: from the turn command to the renderer's `relocated`;
  - `route-change`: from the navigation to the new screen's first frame;
  - `book-open`: already measured by spec 017; reused;
  - `translate`: from the request to its result (SC-009).

  The figures go to the existing developer sink (Desktop `READMATE_TIMING=1` → `timing.jsonl`, phone dev build +
  `readmate.devTiming`). A new script `spike:translation:responsiveness -- --label baseline|download|translate` turns
  the lines into a per-step table (median, max, count). It fails when a label's median is > 120 % of the baseline or
  any step > baseline max + 500 ms. It also fails if a line could name a book (same rule as
  `spike:import:timing`).
- **Rationale**: the measurement infrastructure exists on both hosts. The steps are the spec's steps, and the comparison
  is the spec's comparison (with vs without).

## R14 — If a trial fails

- **FR-023 (the computer's model on the phone) fails**: build the fallback, an on-device engine of the phone. Android
  ML Kit Translation, through a Kotlin module behind the SAME `TranslationEngineLoader` port, with its own language
  list and model downloads. That is a re-plan (new research + tasks) before increments B – D. The prompt / line /
  Storage design here stays, with ML Kit's own model management under it.
- **FR-018c (multilingual model on the phone) fails**: nothing is built. The flag stays `false`, and `computer-only`
  pairs show their reason.
- Both results are recorded in `quickstart.md` § Trial results and in the parent spec (SC-011).

## R15 — APK and memory budget

- **APK**: `@huggingface/transformers` (web build) + `ort-wasm-simd-threaded.{mjs,wasm}` ≈ +15 MB uncompressed in
  `web-dist`. They are lazy: the worker is created on the first translation, never at launch.
- **Memory**: an OPUS pair loaded in WASM ≈ 250–400 MB in the WebView renderer process (q8 weights + arena); NLLB ≈
  1.2 GB+ (hence R5).
  - **Mitigations**: unload on `idleUnloadMs` (5 min, as on the computer) AND when the app goes to the background (frees
    memory before the OS chooses a victim); one resident model; the worker terminates on a load failure.
  - The 020-5 `memoryLow` signal (Android) also unloads an idle model.
- These numbers are checked in T1 / T2, and the measured values replace these estimates in `quickstart.md`.
