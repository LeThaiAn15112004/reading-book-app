# Implementation Plan: 020-7 — Translate a selection on the phone

**Branch**: `020-7-translate` (work stays on `anle-dev` / `020-phone-reader-tools`) | **Date**: 2026-12-06 |
**Spec**: [spec.md](spec.md) | **Parent**: [020 spec](../spec.md) | **Builds on**: [020-1](../020-1-tools-entry/plan.md)
(Tools, active tool chip), spec 011 (Translate in every text format), spec 008 (host services, loopback server) |
**Reference**: the computer's Translate (`screens/Reader/logic/translation/translationStore.ts`,
`platforms/electron/translation/`)

**Input**: Feature specification from `specs/020-phone-reader-tools/020-7-translate/spec.md`

## Summary

The phone translates a selection in an EPUB, PDF, TXT or Markdown book on the phone itself, with the computer's
models and language pairs. Entry points:
- the selection bar;
- the Tools panel, where Translate becomes the active tool and every finished selection is translated at once.

A pair's model is downloaded only after a prompt that states its size (and says so on mobile data). Downloads:
- run in the background inside the app, one at a time in a line;
- pause outside the app and resume by themselves, also after a restart;
- show progress and Cancel in the sheet and in More → Storage, with a "model ready" message on any screen.

More → Storage (new on the phone) lists the models with their sizes and total, and removes any of them after a
confirmation.

Nothing waits for a translation or a download, on the phone or on the computer. That is SC-009a / SC-009b, measured
on both. On the computer it allows one bounded change (FR-018h / FR-018i, an exception to parent FR-017): a download
is no longer lost or hidden when the panel closes, and its end is announced.

**How it differs from the computer**:
- **Same**: the model files (`Xenova/opus-mt-*`, NLLB), q8 weights, `transformers.js`, core `LocalTranslationService`,
  language catalogue and routing, the remembered source per book, the shared `useTranslationStore`, Translate mode in
  the four renderers.
- **Different**:
  - the engine runs in a WebView Web Worker on WASM, not a Node worker;
  - downloads are done by the RN host, from a pinned manifest, with a prompt, a line, pause / resume and hashes;
  - the panel is a bottom sheet;
  - Storage shows only translation models;
  - multilingual pairs depend on a trial (FR-018c).

Approach (research R1 – R15):
- a generated, pinned model manifest in core (R2);
- a host service `translationModels.*` (ranged, hashed, resumable downloads, `translation-models.json`) and a
  loopback route `/models/{token}/…` (R3, R4);
- the phone's `translation` group on a WebView worker running transformers.js + `onnxruntime-web` (R1);
- the platform adapter `translationModels` (null on Desktop; R7);
- pure core rules `app-models/phone-translation.ts` and the flag `phoneMultilingualTranslation` (R5);
- the shared store extended with model-level loads, `needs-download` and the app-wide toast (R6, R9);
- phone UI: sheet, selection-bar button, Translate tool as an active `mode` tool, `PhoneStorageSettings` (R12);
- the computer's change limited to Main progress routing, a parked worker load and the store (R8);
- the step timer extended for the measurements (R13).

**Trials and measurements come first**:
1. D0 measures the computer as it is.
2. T1 (FR-023) runs on the phone with a model put there by the development download, before any phone UI is built.
3. T2 (FR-018c) decides the multilingual flag.

## Technical Context

**Language/Version**: TypeScript ~6.0 (shared UI, core, bridge, RN host, WebView worker); Kotlin (loopback route
only). The Swift loopback answers `404` for `/models` (iOS is out of scope, as in 020-6 / 022).

**Primary Dependencies**:
- Expo SDK ~58, React Native 0.88, React 19, `react-native-webview` 14;
- `@huggingface/transformers` 4.3.2 (already a dependency; its web build in the WebView bundle) and `onnxruntime-web`
  (its dependency; only `ort-wasm-simd-threaded.{mjs,wasm}` is copied into `web-dist`);
- `expo-file-system` ~58 and `expo-network` ~58 (already there);
- core `LocalTranslationService`, `resolveTranslationRoute`, `sanitizeTranslationInput`, the overlay statements;
- the computer's `LanguageCombobox` and `useTranslationStore`; 020-1's Tools / chip / chrome reducer; spec 016's step
  timer;
- **no new npm or Gradle package**.

**Storage**:
- no SQLite migration;
- phone: `{documents}/models/**` + `{documents}/translation-models.json` (host-owned);
- the existing `reading_state_json.translationSourceLang`;
- core: the committed manifest + one feature flag.

**Testing**:
- vitest, core: `tests/app-models/phone-translation.test.ts`, the manifest test, the gate
  `tests/config/phone-multilingual-translation-gate.test.ts`, the step-timing additions, the tools test
  (`translate` = `mode`, shipped);
- vitest, Mobile: `tests/translation-models-service.test.ts` (host, fake fs + fetch), `tests/translation-bridge.test.ts`
  (phone group with a fake worker: pre-checks, cancel, model not ready → `MODEL_LOAD_FAILED`, source language on
  SQLite), `tests/translation-models-adapter.test.ts`;
- Desktop: new `spike:translation:main` (Main with a stubbed worker), the existing `spike:translation:source` and
  `spike:reader:toolbar` unchanged;
- `spike:translation:responsiveness` (timing table + pass rule);
- device T1, T2, P1, M1 and computer D0, D1 in [quickstart.md](quickstart.md).

**Target Platform**:
- Android phones supported by the app (Android WebView with WASM SIMD: Chrome ≥ 91, always true on the Expo 58
  floor);
- the computer: Windows (the measured platform), with no platform-specific change.

**Project Type**: mobile app (RN host + WebView running the shared React UI) plus the desktop app, one project (spec
009).

**Performance Goals**:
- SC-009: ≤ 5 s for 500 characters on the trial phone, offline (en → vi);
- SC-009a / SC-009b: during the largest download / a translation / a first load, page turns, opening a book and
  screen changes are ≤ 120 % of the baseline median, with no stall > 0.5 s, on the phone AND the computer;
- download progress events ≤ 2 per second; no work while paused.

**Constraints**:
- no book text leaves the phone; remote model loading is off in the worker (R4);
- a partial model is never served (hash per file);
- the RN host imports no core (OD-1);
- no `.native` / `.electron` import outside `platforms/` (R12); nothing Desktop-only in the WebView bundle and no
  phone worker in the Desktop bundle (R8, `check:build-split`);
- controls ≥ 44 pt, named, English + Vietnamese;
- the computer: no new channel, DTO or preload change; downloads stay automatic.

**Scale/Scope**:
- core: 1 tool kind; 1 pure module; 1 manifest (~68 entries); 1 flag;
- phone: 1 host service; 1 Kotlin route; 1 WebView worker + engine loader; 1 bridge group + 1 adapter;
  4 phone components (sheet, Storage card, selection-bar button, toast) + 1 phone store;
- the computer: 2 Main files + the store + the app toast;
- 2 scripts (manifest, responsiveness).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, with no principles. The project rules of `CLAUDE.md` are
the gate:

| Rule | Status |
|---|---|
| The computer unchanged (parent FR-017), except the recorded 020-7 exception: only Main progress routing, the parked worker load, the store's model-level loads and the app toast (R8); no channel / DTO / preload change | ✅ (exception written in parent FR-017 and spec FR-018h / FR-018i) |
| Core pure: manifest data, route gating, prompt decision, display names, timing steps in core with no DOM / timers / fetch | ✅ |
| Platform adapters (spec 009): `translationModels.{electron,native}.ts` export the same name; `check:platform-adapters` / `check:build-split` | ✅ |
| Host services (spec 008): validated arguments, host-built paths and URLs, no core in the RN host, `NOT_AVAILABLE_ON_PLATFORM` without the module | ✅ |
| Loopback server: token, raw-path match, fixed file set, ranges, `no-store` (spec 008 T054 rules) | ✅ |
| Phone reader structure (019 / 020-1): one surface (`useReadingSurface` passes the renderers' existing Translate props), one chrome store (+ layer `translate`, `activeTool = 'translate'`); a Mobile-only store only with its reason in phone-ui.md | ✅ (`translationModelsStore`, reason R12) |
| Zustand for custom hook state (user preference) | ✅ (`translationModelsStore`, `appToastStore`) |
| i18n (spec 012): every string in the catalogue, `vi` with the same shape, glossary (no "bạn") | ✅ |
| Book file never written; nothing about a book reaches the host or the network | ✅ (only model ids and manifest entries cross `postMessage`) |
| Spec 014 FR-010 (Storage never on the phone) | ⚠️ superseded for Storage only by 020-7 FR-018f; recorded in R12 and to be noted in spec 014 |

**Post-design re-check**: unchanged. No migration, no IPC channel, no new package. One new host service follows the
`audio` / `readAloud` pattern; one loopback route follows `/books`. ✅

## Project Structure

### Documentation (this feature)

```text
specs/020-phone-reader-tools/020-7-translate/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/host-translation-models.md · contracts/translation-models-adapter.md · contracts/phone-translate-ui.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
source/core/src/
├── config/translation-model-manifest.ts       # NEW (generated, committed): pinned revision + q8 files + sizes + sha256
├── config/features.ts                         # + phoneMultilingualTranslation: false
├── app-models/phone-translation.ts            # NEW: phoneTranslationRoute, downloadPrompt, modelDisplayName,
│                                              #      MODEL_FILE_SET, ModelStatus type
├── app-models/phone-reader-tools.ts           # PhoneToolKind + 'mode'; translate: 'mode', shipped
├── app-models/phone-reader-chrome.ts          # + layer 'translate'
├── perf/step-timing.ts                        # + flow 'responsiveness', steps page-turn / route-change / translate
└── i18n/catalogue/{en,vi}/{reader-phone,settings,reader}.ts
source/core/tests/
├── app-models/phone-translation.test.ts · config/translation-model-manifest.test.ts
└── config/phone-multilingual-translation-gate.test.ts

source/scripts/translation-model-manifest.mjs  # NEW dev script (Hub tree API → manifest); never in CI
source/app/platforms/electron/spikes/translation/  # NEW run-translation-main.mjs, run-responsiveness.mjs

source/app/platforms/
├── translationModels.electron.ts              # NEW: export const translationModels = null
├── translationModels.native.ts                # NEW: re-exports native/bridge/translation-models
├── electron/translation/translation-service.ts   # modelWatchers, progress after cancel, release refused while loading
├── electron/translation/translation.worker.ts    # parked load on pair switch
└── native/
    ├── translation/translation.worker.ts      # NEW module worker: LocalTranslationService + web engine; release / unloadIdle
    ├── translation/web-translation-engine.ts  # NEW TranslationEngineLoader (transformers.js web, local models only, wasm, 1 thread)
    ├── bridge/translation.ts                  # NEW phone `translation` group (replaces the unavailable group)
    ├── bridge/translation-models.ts           # NEW adapter implementation over host translationModels.*
    ├── bridge/index.ts                        # translation: real group
    ├── stores/overlay-store.ts                # + getTranslationSource / setTranslationSource (shared statements)
    ├── host/translation-models-service.ts     # NEW: line, ranged download, hash, pause / resume, remove, events
    ├── host/translation-models-file.ts        # NEW: translation-models.json read / write (atomic)
    ├── host/host-runtime.ts · host/protocol.ts   # + service + event `translationModels`
    ├── modules/local-server/android/…/LoopbackServer.kt   # + /models/{token}/{org}/{name}/{file}
    ├── vite.native.config.ts (root)           # worker entry + copy ort-wasm-simd-threaded.{mjs,wasm} to assets
    └── tests/translation-*.test.ts            # NEW

source/app/hooks/app/appToastStore.ts          # NEW (both hosts)
source/app/components/chrome/AppToast.tsx      # NEW, mounted once in App.tsx
source/app/screens/Reader/logic/translation/translationStore.ts   # modelLoads, needs-download, confirm / cancel download,
                                                                  # ready toast, adapter pre-check (null on Desktop)
source/app/screens/Reader/phone/
├── components/MobileTranslationSheet.tsx      # NEW
├── components/MobileSelectionBar.tsx          # + Translate
├── components/MobileToolsSheet.tsx · phoneToolMeta.ts · MobileReaderIcons.tsx   # translate row = pick tool
├── logic/useReadingSurface.tsx                # translateModeActive / onTranslateDragEnd for the four formats
└── MobileReaderScreen.tsx                     # sheet layer, store context (setToast → app toast)
source/app/screens/Settings/phone/
├── PhoneSettingsSectionPage.tsx               # + case 'storage'
├── PhoneStorageSettings.tsx                   # NEW translation models card + remove confirmation
└── logic/translationModelsStore.ts            # NEW (phone only)
source/app/platforms/host.native.ts            # storageSettings available
specs/008-shared-core-architecture/contracts/phone-ui.md · specs/014-mobile-settings-layout (note) ·
docs/implementation_plan/phone_reader.md · CLAUDE.md
```

**Structure Decision**: single project (spec 009):
- the pure rules and the manifest go in core;
- downloads are a host service;
- inference is a WebView worker behind the existing `translation` API shape;
- phone-only model management is a platform adapter;
- the computer's change is limited to Main's progress routing, the worker's parked load and the shared store.

## Phases

- **Phase 0**: [research.md](research.md), R1 – R15. Nothing is left open; R1's and R5's outcomes are decided by T1 /
  T2, and both paths are designed (R14).
- **Phase 1**: [data-model.md](data-model.md), [contracts/host-translation-models.md](contracts/host-translation-models.md),
  [contracts/translation-models-adapter.md](contracts/translation-models-adapter.md),
  [contracts/phone-translate-ui.md](contracts/phone-translate-ui.md), [quickstart.md](quickstart.md).
- **Phase 2**: `/speckit-tasks`.

Suggested order (increments):
0. **Computer, measure**: step-timer flow + `spike:translation:responsiveness`; run **D0** and record it.
1. **Computer, FR-018i** (+ any FR-018h fix that D0 shows): Main watchers, parked load, store `modelLoads`, app toast,
   `spike:translation:main`; run **D1**.
2. **Manifest**: script, generated file, manifest + `phone-translation` tests.
3. **Phone engine (increment A)**:
   - loopback route;
   - the host service download path (no UI) + tests;
   - WebView worker + engine loader + the phone `translation` group (+ source language);
   - dev page `/spike/translation`;
   - **trial T1 — the result is recorded before anything below is built**.
4. **Phone prompt and line (increment B)**: adapter, store `needs-download`, the prompt facts (`networkInfo`,
   `storageInfo`), pause / resume / restart, offline, failures.
5. **Phone reader UI (increment C)**: sheet, selection-bar button, Translate as an active `mode` tool,
   `translateModeActive` on the four formats, strings.
6. **More → Storage (increment D)**: `PhoneStorageSettings`, `translationModelsStore`, remove / cancel / retry, the
   "ready" toast on every screen.
7. **T2** (NLLB) → flag; **M1** on the phone; **P1** device pass.
8. Docs: phone-ui.md, spec 014 note, `phone_reader.md`, CLAUDE.md.

**Effort estimate**: about 5–7 working days:
- computer increments 0 – 1: ~1 day;
- manifest + engine + T1: ~1.5 days (Android builds take 3–10 min each);
- the host download service: ~1 day;
- UI and Storage: ~1.5 days;
- trials and measurements: ~1 day with the phone in hand.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| A generated model manifest (sizes + hashes + pinned revision) | The prompt must state the size before downloading (FR-018); resume and "never a partial model" need fixed URLs and hashes | Asking the Hub at prompt time gives no hash and an extra round trip; the computer's unpinned `main` cannot be resumed reliably |
| A host-side download service with a persisted line | Downloads must survive closing the sheet, leaving the app and a restart (FR-018e), and must not pass 100 MB through `postMessage` | transformers.js fetching in the WebView dies with the WebView, cannot resume, and stores into the Cache API, which Storage cannot list |
| A phone-only store (`translationModelsStore`) | It mirrors host-owned download state the computer does not have | The shared translation store is per-reader and would have to stay alive on the Storage page |
| A Desktop change (FR-018h / FR-018i) | The user's requirement: nothing on the computer waits for a translation or a download, and a download is not lost when the panel closes | Leaving the computer as is fails FR-018i by reading the code (progress dropped after cancel, load disposed on pair switch) |
