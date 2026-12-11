# Contract: phone `zipImport` bridge group

Type: `DesktopApi['zipImport']` (`platforms/electron/ipc/api-types.ts`) — identical signatures, result shapes and
`ZipImportErrorCodeDto` codes; TypeScript fails the build if the phone group differs. Wired in
`native/bridge/index.ts` only when the feature switch is on and `zip.available` is true; otherwise `unavailableGroup`.

| Method | Phone behaviour |
|---|---|
| `pick()` | host picker (`.zip`) → `zip.stageArchive` → `onInspecting({archiveName})` → inspect → `{ok, preview}`; dismissed → `cancelled` |
| `inspectPicked()` | the ZIP chosen in "Add file" (`import.pickFiles` answered `audiobook_zip`, pick id held by the bridge) → same as `pick` |
| `coverPreview({sessionId, entryId})` | entry must be a cover candidate; ≤ 2 MiB → data URL of sniffed raster, else `dataUrl: null` |
| `confirm({sessionId, selection})` | re-validate (data-model) → 1 track: single-file path (research R10) → ≥ 2: `zip.extractEntries` + one transaction; progress via `onProgress` |
| `discard(sessionId)` | drop session + `zip.discard` |
| `cancelInspect()` / `cancelImport()` | abort signal; import cancellable until `saving` |
| `onProgress` / `onInspecting` | in-page listeners (no host event needed except native extraction progress `zipProgress`) |

Error mapping: core / parser codes as Desktop; host `NO_SPACE` → `insufficient_space`; `CANCELLED` → `cancelled`;
native CRC / size mismatch → `invalid_track`; unique `sha256` hit → `duplicate` with `bookId`; anything else → `import_failed`.
Messages come from the shared catalogue (`getT()`), same keys as Main's `main.messages.zip.*`.
