/**
 * Stand-in for `electron/persistence/db.ts`: an in-memory node:sqlite database with every numbered
 * migration applied (except 029 and 030: 029's transcript tables — and 030, which only adds a column to them — are
 * checked on the real better-sqlite3 by `spike:transcription:main`). node:sqlite's prepare/get/all/run with bare named
 * parameters is the subset of the better-sqlite3 API `SqliteOverlayStore` uses.
 *
 * Migrations 021 and 031 (spec 020-5) create `book_chunks_fts` as an FTS5 table and cannot be skipped (they create
 * `book_chunks` and the tables / columns the stores use; 031 drops 021's triggers), so every
 * `CREATE VIRTUAL TABLE … USING fts5(…)` is applied here as a plain table with the same columns: its rows can be written and deleted by rowid, which is all these spikes need (search is checked on the
 * real better-sqlite3 by `spike:search:index`).
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../../core/src/db/desktop/migrations')

/**
 * An FTS5 table as a plain table with the same column names (options such as `tokenize = …` dropped) plus a column
 * named after the table, so the FTS5 command rows of 021's triggers (`INSERT INTO t (t, rowid, …) VALUES ('delete', …)`)
 * compile and land as plain rows.
 */
function withoutFts5(sql) {
  return sql.replace(/CREATE VIRTUAL TABLE (\w+) USING fts5\(([\s\S]*?)\);/g, (_m, name, args) => {
    const columns = args
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a && !a.includes('='))
    return `CREATE TABLE ${name} (${[...columns, name].join(', ')});`
  })
}

export function createMigratedDatabase() {
  const db = new DatabaseSync(':memory:')
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql') && !f.startsWith('029_') && !f.startsWith('030_')).sort()) {
    db.exec(withoutFts5(fs.readFileSync(path.join(migrationsDir, file), 'utf8')))
  }
  return db
}

let db = null

export function getDatabase() {
  db ??= createMigratedDatabase()
  return db
}
