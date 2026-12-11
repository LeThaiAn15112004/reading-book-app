#!/usr/bin/env node
// `npm run ios`: build the WebView UI once, then keep it rebuilt (`vite build --watch`) while `expo run:ios` builds and
// runs the app. A development build on the iOS Simulator serves the UI straight from web-dist/ on this Mac
// (EXPO_PUBLIC_DEV_UI_DIR, `host/local-server.ts`) and reloads the page after each rebuild. A device keeps the bundled copy.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(appRoot, '..', '..', '..', '..')
const webDist = path.join(appRoot, 'web-dist')
const extra = process.argv.slice(2)

function run(cmd, args, env = {}) {
  return spawn(cmd, args, { cwd: repoRoot, stdio: 'inherit', env: { ...process.env, ...env } })
}

const first = run('npm', ['run', 'build:web'])
first.on('exit', (code) => {
  if (code !== 0) process.exit(code ?? 1)
  const watch = run('npm', ['run', 'dev:web'])
  const ios = run('npx', ['expo', 'run:ios', ...extra], { EXPO_PUBLIC_DEV_UI_DIR: webDist })
  const stop = () => {
    watch.kill()
    ios.kill()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  ios.on('exit', (c) => {
    watch.kill()
    process.exit(c ?? 0)
  })
})
