/**
 * The Mobile migrations as the tests can apply them (spec 020-5, T017): `node:sqlite` has no FTS5, so the `fts5`
 * table, the trigger that writes it and the `app_meta` flag row are left out of every migration. Names are unchanged,
 * so `schema_migrations` holds the real ones. Without the flag row the search code uses the ordered scan, as it would
 * on a database without the FTS table (never in production: FTS5 is required, `check:sqlite-fts`).
 *
 * Every Mobile test that migrates uses this helper.
 */
import { MOBILE_MIGRATIONS, migrate, splitSqlStatements, type MigrateResult, type Migration } from '../db/migrate'
import type { SqlDriver } from '../db/sql-driver'

const FTS_TABLE = /^CREATE\s+VIRTUAL\s+TABLE\s+\w+\s+USING\s+fts5\b/i
const FTS_TRIGGER = /^CREATE\s+TRIGGER\b[\s\S]*\b\w+_fts\b/i
const FTS_FLAG_ROW = /^INSERT\s+INTO\s+app_meta\b[\s\S]*'book_index\.fts'/i

/** A migration's text without its FTS5 objects. */
export function withoutFts(sql: string): string {
  return splitSqlStatements(sql)
    .filter((statement) => {
      const code = statement.replace(/^(?:\s*--[^\n]*\n)*/, '').trim()
      return !FTS_TABLE.test(code) && !FTS_TRIGGER.test(code) && !FTS_FLAG_ROW.test(code)
    })
    .join(';\n')
}

export const MOBILE_MIGRATIONS_WITHOUT_FTS: readonly Migration[] = MOBILE_MIGRATIONS.map((m) => ({ name: m.name, sql: withoutFts(m.sql) }))

export function migrateWithoutFts(driver: SqlDriver, migrations: readonly Migration[] = MOBILE_MIGRATIONS_WITHOUT_FTS): Promise<MigrateResult> {
  return migrate(driver, migrations)
}
