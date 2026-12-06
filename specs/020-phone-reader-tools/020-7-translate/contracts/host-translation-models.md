# Contract: host service `translationModels.*` + loopback route `/models/…`

**Feature**: 020-7 | **Research**: R3, R4, R10, R11 | **Pattern**: spec 008 `contracts/host-services.md` (small JSON
messages, validated arguments, never a path from the WebView, `NOT_AVAILABLE_ON_PLATFORM` without the module)

The host (React Native, `platforms/native/host/translation-models-service.ts`) owns translation model files on the
phone. It imports no core (OD-1). The WebView sends the manifest entry it read from core; the host validates its SHAPE,
never trusts a path, and builds every path itself.

## Files on the phone

```text
{documents}/models/{org}/{name}/{file}                 # ready files (same layout as the computer's cache)
{documents}/models/.partial/{org}/{name}/{file}        # files being downloaded
{documents}/translation-models.json                    # the line + per-model state (host-owned)
```

`translation-models.json` (version 1):

```jsonc
{
  "version": 1,
  "line": ["Xenova/opus-mt-en-vi", "Xenova/opus-mt-vi-en"],   // confirmed order; head = the one downloading
  "models": {
    "Xenova/opus-mt-en-vi": {
      "revision": "<40-hex>",
      "files": [{ "path": "onnx/encoder_model_quantized.onnx", "sizeBytes": 47105950, "sha256": "<64-hex>" }, …],
      "state": "waiting | downloading | paused | ready",
      "pausedBecause": "background | offline | null",
      "doneBytes": 12345678,
      "failed": null                                    // or { "reason": "hash_mismatch" | "http_4xx" | "too_large" }
    }
  }
}
```

A model missing from `models` is `missing`. At start-up:
- `ready` entries are re-checked by file size only (cheap; the hash was checked at download time);
- a `ready` entry with a missing file becomes `missing`;
- the line resumes with its head.

## Validation of a manifest entry (every `download`)

| Field | Rule |
|---|---|
| `modelId` | `^[A-Za-z0-9-]{1,64}/[A-Za-z0-9._-]{1,96}$`, no `..` |
| `revision` | `^[0-9a-f]{40}$` |
| `files` | 1–8 entries; `path` ∈ the fixed set `config.json`, `generation_config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`; no duplicates |
| `sizeBytes` | integer 1 … 2 GiB per file; total ≤ 3 GiB |
| `sha256` | `^[0-9a-f]{64}$` |

URL built by the host only: `https://huggingface.co/{modelId}/resolve/{revision}/{path}`. Redirects are followed only
to `https://` hosts (the Hub's CDN). Anything else → `INVALID_ARGUMENT`.

## Requests (WebView → host)

| Method | Arguments | Answer |
|---|---|---|
| `translationModels.list` | – | `{ models: ModelStatus[], totalReadyBytes }` |
| `translationModels.status` | `{ modelId }` | `ModelStatus` |
| `translationModels.download` | `{ modelId, revision, files }` (validated above) | `{ ok: true, status } \| { ok: false, code: 'INVALID_ARGUMENT' \| 'NO_SPACE' \| 'ALREADY_READY' }` — joins the end of the line (no-op if already in it) |
| `translationModels.cancel` | `{ modelId }` | `{ ok: true }` — out of the line, partial files deleted, state `missing` |
| `translationModels.remove` | `{ modelId }` | `{ ok: true, freedBytes } \| { ok: false, code: 'NOT_READY' }` — deletes `models/{org}/{name}/` |
| `translationModels.networkInfo` | – | `{ connected: boolean, cellular: boolean }` |
| `translationModels.storageInfo` | – | `{ freeBytes: number }` |

`ModelStatus = { modelId, state: 'missing' | 'waiting' | 'downloading' | 'paused' | 'ready', totalBytes, doneBytes,
pausedBecause?, failed?, linePosition? }`.

`remove` never checks whether a translation runs. The WebView refuses before calling it (R11) and disposes the model in
its worker first.

## Event (host → WebView)

`translationModels`: `{ type: 'changed', status: ModelStatus }`. It is sent:
- on every state change;
- at most every 500 ms while downloading, with `doneBytes`;
- once more when a model becomes `ready`.

The WebView store and the app-wide toast listen to it.

## Download loop (head of the line only)

1. For each file not yet in `models/{org}/{name}/`:
   - resume at the partial file's length: if the file exists, re-hash it from disk first;
   - fetch with `Range: bytes={len}-{min(len + 4 MiB, size) - 1}`, append, and hash.
2. A `200` instead of a `206` on a non-zero offset restarts that file from 0.
3. When a file's length equals `sizeBytes`, compare the hash:
   - equal → move the file to its final path;
   - not equal → `failed: hash_mismatch` (all partial files of the model deleted; the next model starts).
4. When every file is final: state `ready` and the event; the next model in line starts.
5. Between chunks, check for a pause:
   - `lifecycle` background → `paused: background`;
   - a fetch error with `connected: false` → `paused: offline`; resumes on `expo-network` "connected" or `active`.
6. `NO_SPACE` is checked when the download is confirmed and before each file: free space < remaining bytes + 200 MB →
   the model is paused with `failed: no_space` and the line moves on.

The host never downloads anything that is not in `line`. It never starts a download by itself, except to resume the
line after a pause or a restart.

## Loopback route (Kotlin `LoopbackServer.kt`; Swift: `404`)

`GET /models/{token}/{org}/{name}/{file…}`
- `{token}` = the per-launch token (same as `?t=` for `/books`); wrong token → `403`;
- `{org}`, `{name}`: `[A-Za-z0-9._-]+`, not `.` or `..`;
- `{file…}` ∈ the fixed file set above; matched on the raw path, never decoded;
- serves `{documents}/models/{org}/{name}/{file}` only (never `.partial`); `Range` → `206` / `416` like books;
  `Cache-Control: no-store`; `Content-Type` `application/json` or `application/octet-stream`;
- missing file → `404` (transformers.js then reports a load failure; the store shows `needs-download`).

The bundled `ort-wasm-simd-threaded.{mjs,wasm}` are ordinary UI assets (`/assets/…`, already served with
`application/wasm`).

## Tests (`platforms/native/tests/translation-models-service.test.ts`, fake host fs + fake fetch)

- validation refusals (each row of the table);
- line order;
- resume at the partial length;
- a `200` on resume restarts the file;
- a hash mismatch fails, deletes the partial files and starts the next model;
- background pause / resume;
- offline pause / resume (the line does not move);
- restart resumes the head without a new `download`;
- cancel of the head starts the next model;
- remove frees bytes;
- `NO_SPACE`;
- the event throttle.
