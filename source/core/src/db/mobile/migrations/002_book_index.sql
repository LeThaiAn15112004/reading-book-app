-- Mobile migration 002 — Book text index (spec 020-5), the same objects as Desktop's 031_book_index_v2.sql:
-- `book_chunks` (Desktop 021's columns + `part_index` + `word_langs`), the contentless FTS5 `trigram` table
-- `book_chunks_fts` with its delete trigger, `book_index_state` and `app_meta` with the `book_index.fts` flag row.
--
-- FTS5 is REQUIRED (decision 2026-12-04): expo-sqlite is built with `-DSQLITE_ENABLE_FTS5` (its default; `npm run
-- check:sqlite-fts` fails if `app.json` turns it off). There is no optional step and no runtime fallback. Only the
-- Mobile tests (node:sqlite has no FTS5) apply this file without the FTS table, its trigger and the flag row
-- (`tests/migrate-without-fts.ts`); the search code then scans the chunks in order.
--
-- Everything here is derived data: it can be dropped and rebuilt from the book file at any time.

CREATE TABLE book_chunks (
  seq            INTEGER PRIMARY KEY,
  id             TEXT    NOT NULL UNIQUE,
  book_id        TEXT    NOT NULL,
  chunk_index    INTEGER NOT NULL,
  content        TEXT    NOT NULL,
  location_start TEXT,
  location_end   TEXT,
  word_start     INTEGER NOT NULL DEFAULT 0,
  word_count     INTEGER NOT NULL DEFAULT 0,
  embedding      BLOB,
  created_at     TEXT    NOT NULL,
  -- Last, in the order Desktop's 031 adds them, so both schemas list the same columns in the same order.
  part_index     INTEGER NOT NULL DEFAULT 0,
  word_langs     TEXT    NOT NULL DEFAULT '{}',
  FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_book_chunks_book_index ON book_chunks (book_id, chunk_index);

CREATE VIRTUAL TABLE book_chunks_fts USING fts5(
  content,
  content = '',
  contentless_delete = 1,
  tokenize = 'trigram case_sensitive 0 remove_diacritics 1'
);

-- Also fires through ON DELETE CASCADE from `books`.
CREATE TRIGGER book_chunks_fts_after_delete AFTER DELETE ON book_chunks BEGIN
  DELETE FROM book_chunks_fts WHERE rowid = old.seq;
END;

CREATE TABLE book_index_state (
  book_id      TEXT    PRIMARY KEY,
  rule_version INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'building'
               CHECK (status IN ('building', 'ready', 'no_text', 'unsupported')),
  parts_total  INTEGER,
  next_part    INTEGER NOT NULL DEFAULT 0,
  attempt_part INTEGER,
  attempts     INTEGER NOT NULL DEFAULT 0,
  skipped_json TEXT    NOT NULL DEFAULT '[]',
  updated_at   TEXT    NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE
);

CREATE TABLE app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO app_meta (key, value) VALUES ('book_index.fts', 'trigram');
