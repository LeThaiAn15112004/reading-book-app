-- Mobile migration 003 — TXT editing on the phone (spec 020-9, research R3): the computer's `txt_documents` table
-- (Desktop 025_txt_documents.sql), same columns and checks.
--
-- The edited text is NOT in SQLite: it is a host-written UTF-8 file `books/{book_id}/edits/r{revision}.txt` (host
-- service `txtCopies.*`); the original `books/{book_id}/file` is never written. This row names the revision the marks'
-- offsets (`notes.note_json.txtAnnotation`) belong to; it is written in ONE transaction with those marks.
--
--   revision        1, 2, 3 … +1 per committed text change (no row = revision 0 = the original)
--   content_sha256  SHA-256 of the revision file's UTF-8 bytes → a lost / damaged copy is detected on open
--   char_count      UTF-16 code units of the text
--   source_sha256   SHA-256 of the original when editing started (written once)
--
-- ON DELETE CASCADE is kept for symmetry with the computer, but the phone never relies on it (`sql.transaction` runs
-- without `foreign_keys`): removing a book deletes this row explicitly (`deleteTxtDocumentOfBook`).

CREATE TABLE IF NOT EXISTS txt_documents (
  book_id         TEXT    PRIMARY KEY NOT NULL,
  revision        INTEGER NOT NULL CHECK (revision >= 1),
  content_sha256  TEXT    NOT NULL,
  char_count      INTEGER NOT NULL CHECK (char_count >= 0),
  source_sha256   TEXT,
  updated_at      TEXT    NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
);
