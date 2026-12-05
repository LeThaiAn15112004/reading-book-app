-- Migration 031 — Book text index v2 (spec 020-5: one word rule, "found anywhere" search, words per language).
--
-- 1) `book_chunks_fts` is rebuilt as a CONTENTLESS FTS5 table with the `trigram` tokenizer, so a search finds text
--    anywhere — in the middle of a Latin word, or a word inside a Chinese / Japanese / Thai run (research R6).
--      tokenize 'trigram case_sensitive 0 remove_diacritics 1' — case- and diacritic-insensitive candidates; the
--        exact pass in core `createTextMatcher` re-checks each hit with the user's options.
--      content=''              — the text is stored once, in `book_chunks.content`.
--      contentless_delete=1    — rows can be deleted by rowid (the trigger below).
--    Its rows are written by the indexer's part transaction with the NFKC-folded text (`foldForSearch`), never by a
--    trigger: SQL cannot run NFKC. Its rowid is `book_chunks.seq`.
--    FTS5 is REQUIRED (decision 2026-12-04): this migration always creates the table and the `app_meta` flag row;
--    `npm run check:sqlite-fts` keeps both in this file.
--
-- 2) The 021 triggers and the old table are dropped FIRST, so the delete below does not fire them row by row.
--
-- 3) Every chunk is DELETED, as 021 did: chunks are derived data, re-extractable from the read-only book file, and
--    the spec asks for a recount under the new word rule. Each book is re-chunked in the background when it is next
--    opened (`book_index_state` has no row for it).
--
-- 4) New columns: `part_index` (the part that wrote the chunk, research R9) and `word_langs` (JSON words per
--    language; the values add up to `word_count`).
--
-- 5) New tables: `book_index_state` (one row per book: rule version, status, resume point, skipped parts) and
--    `app_meta` (shared configuration; `book_index.fts` = 'trigram' says the FTS table exists).
--
-- The migration runner wraps this file in a transaction with foreign keys OFF.

DROP TRIGGER IF EXISTS book_chunks_fts_after_insert;
DROP TRIGGER IF EXISTS book_chunks_fts_after_delete;
DROP TRIGGER IF EXISTS book_chunks_fts_after_update;
DROP TABLE IF EXISTS book_chunks_fts;

DELETE FROM book_chunks;

ALTER TABLE book_chunks ADD COLUMN part_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE book_chunks ADD COLUMN word_langs TEXT NOT NULL DEFAULT '{}';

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
