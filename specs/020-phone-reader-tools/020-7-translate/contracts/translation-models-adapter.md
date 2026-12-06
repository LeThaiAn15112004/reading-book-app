# Contract: WebView side — `translation` group on the phone, `translationModels` adapter, shared store changes

**Feature**: 020-7 | **Research**: R1, R5, R6, R7, R8, R9, R11

## 1. Phone `translation` group (`platforms/native/bridge/translation.ts`)

Implements the EXISTING `DesktopApi['translation']` shape (`platforms/electron/ipc/api-types.ts`). No member is added
or changed.

| Member | Phone behaviour |
|---|---|
| `translate({ requestId, text, sourceLang, targetLang })` | Same pre-checks as Main (`SAME_LANGUAGE`, `UNSUPPORTED_LANGUAGE` through core `phoneTranslationRoute`, `sanitizeTranslationInput`, 20 000 chars). The model is NOT `ready` → `{ state: 'error', code: 'MODEL_LOAD_FAILED', message }` (never a download). Else posts to the WebView worker (`platforms/native/translation/translation.worker.ts`) and resolves with its result. |
| `cancel(requestId)` | Aborts the worker request (the load, if any, goes on, as in core). |
| `onProgress(handler)` | Load-into-memory events of the worker (`initiate` / `done` / `ready`, no byte download on the phone), `requestId` = the request that started the load, kept after a cancel (as on the computer after R8). |
| `getSourceLanguage(bookId)` / `setSourceLanguage({ bookId, lang })` | Phone overlay store, with the shared statements `selectTranslationSource` / `patchTranslationSource` and the computer's rules (audiobook refused, catalog code only). |

The worker uses:
- core `LocalTranslationService` with `idleUnloadMs` 5 min;
- `createWebTranslationEngineLoader` (`platforms/native/translation/web-translation-engine.ts`), with the transformers.js
  settings of research R4, `dtype: 'q8'`, `device: 'wasm'` and one thread.

Extra worker messages:
- `release(modelId)`: dispose the model if it is loaded, answering when done (used by remove);
- `unloadIdle()`: unload a model that has no request (sent on app background and on `memoryLow`).

## 2. `@app/platforms/translationModels` (platform adapter)

```ts
// translationModels.electron.ts
export const translationModels: TranslationModelsAdapter | null = null

// translationModels.native.ts
export { translationModels } from './native/bridge/translation-models'
```

```ts
interface TranslationModelsAdapter {
  status(modelId: string): Promise<ModelStatus>                // host translationModels.status
  list(): Promise<{ models: ModelStatus[]; totalReadyBytes: number }>
  /** Reads the manifest entry from core and sends it; the WebView never invents files. */
  download(modelId: string): Promise<{ ok: true } | { ok: false; code: 'NO_SPACE' | 'INVALID_ARGUMENT' | 'ALREADY_READY' }>
  cancel(modelId: string): Promise<void>
  /** Refuses `busy` while a translation runs with this model; releases it in the worker, then asks the host. */
  remove(modelId: string): Promise<{ ok: true; freedBytes: number } | { ok: false; code: 'busy' | 'NOT_READY' }>
  networkInfo(): Promise<{ connected: boolean; cellular: boolean }>
  storageInfo(): Promise<{ freeBytes: number }>
  onChange(handler: (status: ModelStatus) => void): () => void
}
```

`ModelStatus` is the host's (see [host-translation-models.md](host-translation-models.md)), typed in core
`app-models/phone-translation.ts` so the store and the UI share it.

## 3. Core `app-models/phone-translation.ts` (pure)

- `phoneTranslationRoute(source, target, { multilingualAllowed })` returns
  `{ kind: 'route'; route; model: TranslationModelManifestEntry } | { kind: 'computer-only' } | { kind: 'unsupported' }`.
- `downloadPrompt(model, { cellular, freeBytes })` returns
  `{ kind: 'ask'; sizeBytes; cellular } | { kind: 'no-space'; sizeBytes; freeBytes }`. The margin is 200 MB.
- `modelDisplayName(modelId)` gives "English → Vietnamese" for a pair model, and "Multilingual model" for NLLB.
- `MODEL_FILE_SET`: the fixed q8 file list shared with the manifest script and the host contract.

Tests: `tests/app-models/phone-translation.test.ts`, plus a manifest test:
- every `OPUS_PAIRS` model and NLLB has an entry;
- every entry has the 6 files and a 40-hex revision;
- `totalBytes` is the sum of its files.

## 4. Shared store `useTranslationStore` (both hosts)

New state and behaviour, with no visible change on the computer except FR-018i:

| Addition | Computer | Phone |
|---|---|---|
| `modelLoads: Record<modelId, LoadState>` fed by EVERY progress event (no `requestId` filter) | ✅ panel reopened → shows the running load of its route's model | ✅ (memory load) |
| `ready` for a model no visible request waits on → `appToast.show('reader.translation.modelReady', { name })` | ✅ | ✅ (also driven by `translationModels.onChange` → `ready`) |
| Pre-check through `translationModels` (adapter `null` → skipped) | – | ✅ `needs-download` / `downloading` / `paused` / `ready` |
| status `needs-download` + `download: { sizeBytes, cellular, noSpace? }` | never set | ✅ |
| `confirmDownload()` / `cancelDownload()` | – | ✅ |
| close / new selection / language / book change → `cancelInFlight` (exists) | ✅ unchanged | ✅ |
| `computer-only` target rejected with its reason (from `phoneTranslationRoute`) | – (flag not read) | ✅ |

## 5. Computer changes (FR-018i; parent FR-017 exception)

- **`platforms/electron/translation/translation-service.ts`**:
  - `modelWatchers: Map<modelId, Set<WebContents>>`, added on `translate()`;
  - a `progress` message whose `id` is no longer pending is sent to the watchers of its `modelId`; the watchers are
    cleared on `ready` or on a load failure;
  - `releaseTranslationWorker()` also returns `false` while any model load runs.
- **`platforms/electron/translation/translation.worker.ts`**:
  - `serviceFor`: a previous service still `loading` goes to `parked`; when its load settles it is `unload()`ed, then
    `dispose()`d;
  - progress posting is unchanged (the load's listener keeps the first requester's id).
- **Renderer**: §4 rows 1–2. The popover keeps its look; the model-ready toast uses the app-wide toast (R9).
- **Unchanged**: no channel, preload or DTO change; downloads stay automatic (no prompt); no line, no Storage
  progress, no resume after quit.

Checks:
- extend `spike:translation:main` (new, Main with a fake worker module):
  - progress after cancel reaches the window;
  - a pair switch during a load parks it, and the files exist afterwards;
  - remove is refused while it loads;
- SC-009a / SC-009b on the computer (quickstart D0, D1).
