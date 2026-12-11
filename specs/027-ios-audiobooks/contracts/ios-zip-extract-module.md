# Contract: `ReadmateZipExtract` on iOS

Same JS face as `source/app/platforms/native/modules/zip-extract/index.ts` and `specs/026-mobile-audiobook-zip-import/contracts/host-zip-service.md`
("Native `ZipExtract`"): `extractEntry({ archive, dest, entry, limit?, cancelId }) → { size, sha256 }` and
`cancel(cancelId) → boolean`. `host/zip-service.ts` is unchanged; with the module present on iOS, `zip.available`
becomes `true` there (it is `extract !== null && probe !== null`).

| Rule | iOS |
|---|---|
| Paths | `archive` and `dest` relative to `{Documents}`; resolved (`standardizingPath`, symlinks) and required to stay inside `zip-import/`, `books/` or `staging/`, else `PATH_DENIED`; `dest` parent created; never overwrites outside |
| Local header | signature `0x04034b50`, method equal to the central-directory `entry.method` (0 or 8), name / extra lengths read from the header itself; otherwise `INTEGRITY` |
| Data | method 0 copied, method 8 inflated (raw DEFLATE, `Compression` framework) in 256 KiB buffers; output size must equal `entry.size` and CRC-32 must equal `entry.crc32` (unless `limit` < size: prefix, no CRC) else `INTEGRITY` and the partial output removed |
| Errors | `NO_SPACE` (out of space while writing), `CANCELLED` (cancel flag between buffers; output removed), `READ_FAILED` (archive unreadable / truncated) |
| Result | bytes written and lowercase hex SHA-256 of the written bytes |
| Threads | work on a serial background queue; one cancel flag per `cancelId`; `cancel` returns whether the id was running |

Byte-for-byte parity: the same fixture ZIPs (`Test Book MP3.zip`, `Spoken Book.zip`, `Unsafe.zip` and the spec 026
malicious set) must give the same `{ size, sha256 }` / error code on Android and iOS.
