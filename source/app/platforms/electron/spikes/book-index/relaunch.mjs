/**
 * Relaunch a spike inside the app's Electron binary run as Node (`ELECTRON_RUN_AS_NODE=1`: no window, no focus) with
 * TypeScript transforms and the better-sqlite3 alias hook. Import this BEFORE anything that loads better-sqlite3.
 * Returns only inside Electron; outside it the process exits with the child's status.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export function ensureElectron(scriptUrl) {
  if (process.versions.electron) return
  const require = createRequire(import.meta.url)
  const electron = require('electron') // path to the app's Electron binary
  const here = path.dirname(fileURLToPath(import.meta.url))
  const alias = pathToFileURL(path.join(here, '../annotations/register-alias-bs.mjs')).href
  const r = spawnSync(electron, ['--experimental-transform-types', '--no-warnings', '--import', alias, fileURLToPath(scriptUrl)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
    windowsHide: true,
  })
  process.exit(r.status ?? 1)
}
