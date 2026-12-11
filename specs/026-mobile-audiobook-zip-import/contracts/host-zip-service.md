# Contract: host `zip.*` requests and native `ZipExtract` module

All arguments validated in `host/zip-service.ts` (UUID ids, integer offsets / sizes within literal copies of
`ZIP_IMPORT_LIMITS`, file names matching `^[0-9]{1,4}-[0-9a-f]{8}\.(mp3|m4a|m4b|aac|wav|flac|ogg|opus)$`). No request
takes a path. Errors are `HostServiceError` codes.

| Request | Args → Result | Notes |
|---|---|---|
| `zip.available` | → `{ available: boolean }` | Android true, iOS false |
| `zip.stageArchive` | `{ pickId }` → `{ sessionId, name, size }` | free-space check; native copy; `NO_SPACE`, `READ_FAILED`, `CANCELLED` |
| `zip.readRange` | `{ sessionId, offset, length ≤ 1 MiB }` → `{ base64 }` | bounded reads for the directory, headers, covers |
| `zip.probeEntry` | `{ sessionId, entry }` → `{ ok, durationSeconds? , reason? }` | extract prefix, `AudioPlayer.probeFile`, delete |
| `zip.extractEntries` | `{ sessionId, bookId, entries: [{ entry, fileName }] }` → `{ tracks: [{ fileName, size, sha256 }] }` | writes `.partial` first; emits `zipProgress {done,total,name?}`; `CANCELLED` / `NO_SPACE` / `INTEGRITY` → folder removed |
| `zip.extractToStaging` | `{ sessionId, entry }` → `{ stagingId }` | one-track path (R10) |
| `zip.finishBook` | `{ bookId }` → `{ ok }` | removes `.partial` after the DB commit |
| `zip.abortBook` | `{ bookId }` → `{ ok }` | removes the book folder (rollback) |
| `zip.cancel` | `{ sessionId }` → `{ ok }` | sets the native cancel token |
| `zip.discard` | `{ sessionId }` → `{ ok }` | removes `zip-import/{sessionId}` |
| `zip.sweep` | `{ knownBookIds: string[] }` → `{ removedImports }` | start-up: clears `zip-import/`, `.partial` folders without a row |

`entry` = `{ localOffset, method (0|8), compressedSize, size, crc32 }` from the core parser.

Native `ZipExtract.extractEntry(archiveRel, entry, destRel, maxBytes, cancelId)` → `{ size, sha256 }`; rejects
`INTEGRITY` (CRC, size, bad local header, unsupported method), `NO_SPACE`, `CANCELLED`, `PATH_DENIED`.
