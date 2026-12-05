// Negative tests of check-sqlite-fts (spec 020-5, T017): each probe must fail; the real repository passes.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, test } from 'node:test'
import { MIGRATIONS, checkSqliteFts } from './check-sqlite-fts.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const GRADLE = 'node_modules/expo-sqlite/android/build.gradle'
const roots = []

/** A copy of the files the check reads, with `edit(rel, text)` applied. */
function copy(edit = (_rel, text) => text) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'sqlite-fts-'))
  roots.push(root)
  for (const rel of ['app.json', GRADLE, ...MIGRATIONS]) {
    const file = path.join(root, rel)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, edit(rel, readFileSync(path.join(repoRoot, rel), 'utf8')))
  }
  return root
}
afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

const withSqlitePlugin = (props) => (rel, text) => {
  if (rel !== 'app.json') return text
  const json = JSON.parse(text)
  json.expo.plugins = json.expo.plugins.map((p) => (p === 'expo-sqlite' || (Array.isArray(p) && p[0] === 'expo-sqlite') ? ['expo-sqlite', props] : p))
  return JSON.stringify(json)
}

describe('check-sqlite-fts', () => {
  test('the repository passes', () => {
    assert.deepEqual(checkSqliteFts(repoRoot), [])
    assert.deepEqual(checkSqliteFts(copy()), [])
  })

  test('enableFTS: false in app.json fails', () => {
    assert.match(checkSqliteFts(copy(withSqlitePlugin({ enableFTS: false }))).join('\n'), /enableFTS: false/)
    assert.match(checkSqliteFts(copy(withSqlitePlugin({ android: { enableFTS: false } }))).join('\n'), /android\.enableFTS/)
  })

  test('enableFTS=false in android/gradle.properties fails', () => {
    const root = copy()
    mkdirSync(path.join(root, 'android'), { recursive: true })
    writeFileSync(path.join(root, 'android/gradle.properties'), 'expo.sqlite.enableFTS=false\n')
    assert.match(checkSqliteFts(root).join('\n'), /gradle\.properties/)
  })

  test('a build.gradle without -DSQLITE_ENABLE_FTS5 fails', () => {
    const root = copy((rel, text) => (rel === GRADLE ? text.replaceAll('-DSQLITE_ENABLE_FTS5=1', '') : text))
    assert.match(checkSqliteFts(root).join('\n'), /SQLITE_ENABLE_FTS5/)
  })

  for (const rel of MIGRATIONS) {
    test(`${path.basename(rel)} without the fts5 table fails`, () => {
      const root = copy((r, text) => (r === rel ? text.replace(/USING\s+fts5/i, 'USING fts4') : text))
      assert.match(checkSqliteFts(root).join('\n'), /fts5 trigram table/)
    })

    test(`${path.basename(rel)} with the flag row commented out fails`, () => {
      const root = copy((r, text) => (r === rel ? text.replace(/^INSERT INTO app_meta/m, '-- INSERT INTO app_meta') : text))
      assert.match(checkSqliteFts(root).join('\n'), /flag row/)
    })
  }

  test('a missing migration fails', () => {
    const root = copy()
    rmSync(path.join(root, MIGRATIONS[1]))
    assert.match(checkSqliteFts(root).join('\n'), /is missing/)
  })
})


