// Spec 020-5 (decision 2026-12-04): the book text index REQUIRES SQLite FTS5 on both hosts. There is no runtime
// fallback, so the build must not lose FTS5. This check fails when:
//   - `app.json` configures the `expo-sqlite` plugin with `enableFTS: false` (top level or `android` / `ios`);
//   - `android/gradle.properties` (when the native project exists) sets `expo.sqlite.enableFTS=false`;
//   - `node_modules/expo-sqlite/android/build.gradle` no longer passes `-DSQLITE_ENABLE_FTS5`;
//   - Desktop migration 031 or Mobile migration 002 lacks the `fts5` table or the `book_index.fts` flag row.
// Negative tests: check-sqlite-fts.test.mjs.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const MIGRATIONS = [
  'source/core/src/db/desktop/migrations/031_book_index_v2.sql',
  'source/core/src/db/mobile/migrations/002_book_index.sql',
]

const FTS_TABLE = /CREATE\s+VIRTUAL\s+TABLE\s+book_chunks_fts\s+USING\s+fts5\s*\([\s\S]*?tokenize\s*=\s*'trigram\b/i
const FLAG_ROW = /INSERT\s+INTO\s+app_meta\s*\(\s*key\s*,\s*value\s*\)\s*VALUES\s*\(\s*'book_index\.fts'\s*,\s*'trigram'\s*\)/i

/** SQL without `--` comments, so a commented-out statement does not count. */
const stripComments = (sql) => sql.replace(/--[^\n]*/g, '')

export function checkSqliteFts(root) {
  const problems = []
  const read = (rel) => {
    const file = path.join(root, rel)
    return existsSync(file) ? readFileSync(file, 'utf8') : null
  }

  const appJson = read('app.json')
  if (appJson === null) problems.push('app.json is missing')
  else {
    let plugins = []
    try {
      plugins = JSON.parse(appJson)?.expo?.plugins ?? []
    } catch (error) {
      problems.push(`app.json does not parse: ${error.message}`)
    }
    for (const plugin of plugins) {
      if (!Array.isArray(plugin) || plugin[0] !== 'expo-sqlite') continue
      const props = plugin[1] ?? {}
      for (const [where, value] of [
        ['enableFTS', props.enableFTS],
        ['android.enableFTS', props.android?.enableFTS],
        ['ios.enableFTS', props.ios?.enableFTS],
      ]) {
        if (value === false) problems.push(`app.json: the expo-sqlite plugin sets ${where}: false (FTS5 is required)`)
      }
    }
  }

  const gradleProperties = read('android/gradle.properties')
  if (gradleProperties !== null && /^\s*expo\.sqlite\.enableFTS\s*=\s*false\s*$/m.test(gradleProperties)) {
    problems.push('android/gradle.properties sets expo.sqlite.enableFTS=false (FTS5 is required)')
  }

  const buildGradle = read('node_modules/expo-sqlite/android/build.gradle')
  if (buildGradle === null) problems.push('node_modules/expo-sqlite/android/build.gradle is missing (run npm install)')
  else if (!buildGradle.includes('-DSQLITE_ENABLE_FTS5')) {
    problems.push('node_modules/expo-sqlite/android/build.gradle does not pass -DSQLITE_ENABLE_FTS5')
  }

  for (const rel of MIGRATIONS) {
    const sql = read(rel)
    if (sql === null) {
      problems.push(`${rel} is missing`)
      continue
    }
    const code = stripComments(sql)
    if (!FTS_TABLE.test(code)) problems.push(`${rel} does not create the fts5 trigram table book_chunks_fts`)
    if (!FLAG_ROW.test(code)) problems.push(`${rel} does not write the app_meta flag row ('book_index.fts', 'trigram')`)
  }
  return problems
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const problems = checkSqliteFts(root)
  if (problems.length) {
    console.error(`check:sqlite-fts failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log('check:sqlite-fts: FTS5 is enabled and both book-index migrations create the trigram table + flag row')
}
