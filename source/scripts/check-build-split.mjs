#!/usr/bin/env node
// Spec 009 FR-010a (T046, contracts/platform-adapters.md rule 4): a Desktop renderer build contains no `.native` module
// and the Mobile WebView build no `.electron` module. Both are built once with source maps into a temporary folder
// (the real `dist/` folders are not touched) and the module list of every source map is read.
// Spec 023 (FR-002, SC-007, research R16): the Desktop renderer bundle also contains no ad reference at all (module
// paths AND bundle text are scanned for AD_REFERENCES).
//
//   node source/scripts/check-build-split.mjs
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Spec 023: text that only the phone's ad code may contain. */
export const AD_REFERENCES = ['google-mobile-ads', 'ca-app-pub-', 'googleads', 'AdsConsent', 'tracking-transparency', 'expo-network']

/** The ad references found in a text (bundle code or a module path). */
export function adReferencesIn(text) {
  return AD_REFERENCES.filter((ref) => text.includes(ref))
}

function bundleTexts(dir) {
  const out = []
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(js|mjs|cjs|html|css)$/.test(entry.name)) out.push({ file: path.relative(dir, full), text: readFileSync(full, 'utf8') })
    }
  }
  walk(dir)
  return out
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

function build(cwd, outDir, config) {
  const r = spawnSync(npx, ['vite', 'build', ...(config ? ['--config', config] : []), '--sourcemap', '--outDir', outDir, '--emptyOutDir'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' })
  if (r.status !== 0) throw new Error(`vite build failed in ${cwd}\n${r.stdout}\n${r.stderr}`)
}

function moduleList(dir) {
  const sources = new Set()
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.js.map')) {
        for (const s of JSON.parse(readFileSync(full, 'utf8')).sources) sources.add(s.replaceAll('\\', '/'))
      }
    }
  }
  walk(dir)
  return [...sources]
}

const tmp = mkdtempSync(path.join(os.tmpdir(), 'build-split-'))
let failed = false
try {
  const report = (name, dir, forbidden, label) => {
    const modules = moduleList(dir)
    const hits = modules.filter((m) => forbidden.test(m))
    console.log(`${name}: ${modules.length} modules, ${hits.length} ${label}${hits.length ? `: ${hits.join(', ')}` : ''}`)
    if (hits.length) failed = true
    return modules
  }
  // Run from the Desktop host folder, as `npm run build` does (vite-plugin-electron reads the package.json there).
  build(path.join(repoRoot, 'source/app/platforms/electron'), path.join(tmp, 'desktop'), path.join(repoRoot, 'vite.config.ts'))
  build(repoRoot, path.join(tmp, 'web'), path.join(repoRoot, 'vite.native.config.ts'))
  const desktop = report('Desktop renderer', path.join(tmp, 'desktop'), /\.native\.tsx?$/, '.native modules')
  // Spec 023: no ad module and no ad text in the Desktop renderer.
  const adModules = desktop.filter((m) => adReferencesIn(m).length > 0)
  const adTexts = bundleTexts(path.join(tmp, 'desktop')).flatMap(({ file, text }) => adReferencesIn(text).map((ref) => `${file}: "${ref}"`))
  console.log(`Desktop renderer: ${adModules.length + adTexts.length} ad references${adModules.length + adTexts.length ? `: ${[...adModules, ...adTexts].join(', ')}` : ''}`)
  if (adModules.length || adTexts.length) failed = true
  const web = report('Mobile WebView', path.join(tmp, 'web'), /\.electron\.tsx?$/, '.electron modules')
  // Sanity: each build does contain its own side, so a zero above is not an empty scan.
  const own = (modules, re) => modules.filter((m) => re.test(m)).length
  console.log(`  own side: Desktop ${own(desktop, /\.electron\.tsx?$/)} .electron, WebView ${own(web, /\.native\.tsx?$/)} .native`)
  if (own(desktop, /\.electron\.tsx?$/) === 0 || own(web, /\.native\.tsx?$/) === 0) {
    console.error('check-build-split: a build holds none of its own adapters, so the scan proves nothing')
    failed = true
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
if (failed) process.exitCode = 1
else console.log('check-build-split: OK')
