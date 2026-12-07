# Contract: phone TXT editing — host `txtCopies.*` and the `txt` bridge group

Supersedes, for the phone, `specs/019-mobile-reader-redesign/contracts/mobile-txt-commit.md` ("marks only, revision
0"). Types are the computer's (`platforms/electron/ipc/api-types.ts`: `TxtOpenResult`, `TxtCommitInput`,
`TxtCommitResult`); no type changes.

## 1. Host service `txtCopies.*` (`host/txt-copies-service.ts`)

JSON messages over the existing RPC (`contracts/host-services.md` rules). The host imports no core.

| Method | Arguments | Answer | Errors |
|---|---|---|---|
| `txtCopies.write` | `{ bookId, revision, text }` | `{ sha256, bytes }` | `INVALID_ARGUMENT`, `NOT_FOUND` (no `books/{bookId}/file`), `TOO_LARGE` (> 4 MiB UTF-8), `NO_SPACE`, `WRITE_FAILED` |
| `txtCopies.read` | `{ bookId, revision }` | `{ text, sha256 } \| null` (null = no such file) | `INVALID_ARGUMENT`, `READ_FAILED` |
| `txtCopies.prune` | `{ bookId, keep }` (`keep`: revision or `null`) | `{ removed }` | `INVALID_ARGUMENT` |

Rules:
- `bookId` must be a UUID; `revision` / `keep` a safe integer ≥ 1 (`keep` may be `null`); `text` a string;
- paths are built by the host only: `books/{bookId}/edits/r{revision}.txt`. No argument is a path;
- `write`: UTF-8 encode → `r{n}.txt.tmp` (`writeBytesSync`) → remove any `r{n}.txt` → move. On any failure the temp
  file is removed and the error is thrown; an existing file of another revision is never touched;
- `read`: whole file, decoded as UTF-8 (fatal); the SHA-256 is over the bytes read;
- `prune`: removes every `r*.txt` / `*.tmp` in `edits/` except `r{keep}.txt`;
- the original `books/{bookId}/file` is never opened for writing by this service.

## 2. `txt.open(bookId)` on the phone

| Case | Result |
|---|---|
| No `txt_documents` row | decoded original; `revision: 0`, `edited: false` |
| Row, copy read and its SHA-256 = `content_sha256` | the copy's text; `revision: row.revision`, `edited: true` |
| Row, copy missing / hash differs / read fails | decoded original; `revision: row.revision`; notice `working_copy_lost` |
| Original not valid UTF-8 | notice `legacy_encoding` (as today) |
| Always | `editable = text.length ≤ PHONE_TXT_EDIT_MAX_CHARS`; never the notice `source_changed` |

Errors as today (`not_found`, `missing_file`, `too_large`, `read_failed`). The bridge keeps the session
`{ revision, text, sourceSha256 }` per book.

## 3. `txt.commit(input)` on the phone

Runs in `ctx.writes.run` (one at a time for all WebView writes).

1. Shape: as the computer (`bookId`, safe integer `baseRevision ≥ 0`, `upserts` ≤ 20 000, `deletedIds` ≤ 20 000,
   ids `[A-Za-z0-9_-]{1,128}`); `text` optional string, ≤ `TXT_EDIT_MAX_CHARS` → else `too_large`.
2. Book is a TXT of the library → else `not_found`.
3. Session exists and `session.revision === baseRevision` → else `conflict`.
4. `nextText = text ?? session.text`; every upsert validated against `nextText` (the computer's `validateUpsert` +
   the phone's mark kinds) → else `invalid`, nothing written.
5. Text changed: `txtCopies.write(bookId, rev + 1, nextText)` → else `write_failed`.
6. ONE `sql.transaction`: `upsertTxtDocument` (when the text changed) + mark upserts + deletes → else `db_failed`, and
   `txtCopies.prune(bookId, rev > 0 ? rev : null)`. A note id owned by another book or not a TXT mark → `invalid`
   (checked before the batch, as today).
7. Success: the session advances. When the text changed, `txtCopies.prune(bookId, rev + 1)` and the index is reset
   (`bookIndexer.remove` + `enqueue`); a failure of either is logged and does not fail the commit.
8. Answer `{ ok: true, revision }` (unchanged revision for marks-only commits).

`errorMessage` is translated with `getT()` (`reader.text.txt.*` / new `reader.phone.edit.*` keys).

## 4. Book removal

`library.removeBook` on the phone adds `deleteTxtDocumentOfBook(bookId)` to its statement batch; `files.removeBook`
already removes `books/{bookId}/` (copies included). The bridge drops the book's session.

## 5. Tests that pin this contract

- `tests/txt-copies-service.test.ts`: path refusal, atomic write (failure leaves no `r{n}.txt`), hash, read null,
  prune, size cap, `NO_SPACE`;
- `tests/txt-bridge.test.ts`: the table in §2; §3 steps 3–7 each, including "transaction fails → new copy removed,
  row unchanged" and "marks-only at revision 3";
- the computer's `txt:commit` fixtures (`source/core/tests/contracts/`) with text commits run against the phone group.
