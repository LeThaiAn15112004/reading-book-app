# Data model: 020-9 — Edit a TXT book on the phone

No new entity: the phone stores what the computer stores, on its own layers.

## TxtDocument row (phone SQLite, migration `003_txt_documents.sql`)

The computer's `txt_documents` (migration 025), same columns and checks:

| Column | Type | Rule |
|---|---|---|
| `book_id` | TEXT PK | a `books.id` (UUID on the phone) |
| `revision` | INTEGER | ≥ 1; +1 per committed text change; no row = revision 0 (the original) |
| `content_sha256` | TEXT | SHA-256 of the copy file's UTF-8 bytes (returned by `txtCopies.write`) |
| `char_count` | INTEGER | ≥ 0, UTF-16 units of the text |
| `source_sha256` | TEXT NULL | the original's hash when editing started; written once (`COALESCE`) |
| `updated_at` | TEXT | ISO time of the commit |

- Written only by `txt.commit` in ONE transaction with the marks it changes (FR-021a).
- Removed explicitly when the book is removed (`deleteTxtDocumentOfBook`; the phone never relies on cascades).

## Edited copy (phone file, host-owned)

`{documents}/books/{bookId}/edits/r{revision}.txt`:
- UTF-8, `\n` line breaks, no BOM;
- written as `r{n}.txt.tmp`, then moved: a revision file is complete or absent;
- at most two files exist (the current one, and the next during a commit); `prune` keeps one;
- removed with the book folder (`files.removeBook`, `sweep`).

## Marks (unchanged)

Ordinary `notes` rows with `note_json.txtAnnotation = { startOffset, endOffset }` and the quote in
`locatorExtended.text`. Offsets always belong to the revision named by the row (or to the original when there is no
row). The computer's edit rule moves or removes them (core `planAnnotationEdit`).

## Open session (bridge memory, per open book)

`{ revision, text, sourceSha256? }`: set by `txt.open`, advanced by every successful commit. A commit without it, or
with another base revision, is a `conflict`.

## State transitions

```text
original (rev 0, no row)
  └─ commit with text ─▶ rev 1 (row + r1.txt)
        └─ commit with text ─▶ rev n+1 (row updated, r{n+1}.txt, r{n}.txt pruned)
        └─ commit, marks only ─▶ same rev (marks rows only)
copy fails its hash on open ─▶ shown: the original (notice working_copy_lost); the row stays until the next
                                text commit, which writes rev+1 from the text on screen
book removed ─▶ row + folder removed
```

## Constants

| Name | Value | Where |
|---|---|---|
| `PHONE_TXT_EDIT_MAX_CHARS` | 100 000 until trial T1 | core `txt/txt-text.ts` (gate test) |
| `TXT_EDIT_MAX_CHARS` | 400 000 (computer; also the phone's largest committable text) | core, unchanged |
| host copy cap | 4 MiB of UTF-8 per write | `txt-copies-service.ts` (the host imports no core) |
