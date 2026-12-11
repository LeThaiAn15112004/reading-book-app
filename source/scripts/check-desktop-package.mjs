#!/usr/bin/env node
// Spec 009 FR-017 (T052): the Desktop package contains no Mobile code.
//
//   node source/scripts/check-desktop-package.mjs [path/to/app.asar]
//
// Without an argument, every `resources/app.asar` under the newest `source/app/platforms/electron/release/<version>/`
// is checked (win-unpacked, linux-unpacked, mac/*.app). The asar index (and `app.asar.unpacked`) is listed and the
// check fails when any path is React Native / Expo code or comes from `source/app/platforms/native`, or when what Main
// needs at run time (its entry, the renderer, the externals of vite.config.ts) is missing.
// Spec 023 (FR-002, SC-007, research R16): no ad package folder, and no ad reference in the text of any packaged
// JavaScript / HTML file of the app's own code (AD_REFERENCES, the same list as check-build-split). `npm run package` runs it
// after electron-builder.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectPackagedTree, resolvePackaged } from './desktop-package-deps.mjs'
import { checkPackagedRuntime } from './check-packaged-runtime.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const RELEASE_DIR = path.join(repoRoot, 'source/app/platforms/electron/release')
const HOST = 'source/app/platforms/electron'

/** Package names (any `node_modules/<name>` segment) that belong to Mobile only. */
const FORBIDDEN_PACKAGE = [/^react-native(-|$)/, /^expo(-|$)/, /^@expo$/, /^@react-native(-|$)/, /^@react-native-community$/]

/** Spec 023: text that only the phone's ad code may contain (same list as check-build-split.mjs). */
export const AD_REFERENCES = ['google-mobile-ads', 'ca-app-pub-', 'googleads', 'AdsConsent', 'tracking-transparency', 'expo-network']

/** Ad packages that must never be packaged (also covered by FORBIDDEN_PACKAGE; named for the message). */
const AD_PACKAGES = ['react-native-google-mobile-ads', 'expo-tracking-transparency', 'expo-network', 'expo-iap']

/** The ad references found in a packaged file's text. */
export function adReferencesIn(text) {
  return AD_REFERENCES.filter((ref) => text.includes(ref))
}

/** Packaged files whose text is scanned for ad references: the app's own code, not third-party node_modules. */
export function scannedForAds(file) {
  const p = file.replaceAll('\\', '/').replace(/^\/+/, '')
  return !p.split('/').includes('node_modules') && /\.(m?js|cjs|html)$/.test(p)
}

/** Paths every Desktop package must contain. */
export const REQUIRED = [
  'package.json',
  `${HOST}/package.json`,
  `${HOST}/dist-electron/main.js`,
  `${HOST}/dist-electron/preload.mjs`,
  `${HOST}/dist/index.html`,
  'node_modules/better-sqlite3/package.json',
  'node_modules/music-metadata/package.json',
  'node_modules/pdfjs-dist/package.json',
  'node_modules/@huggingface/transformers/package.json',
]

/** The reason a packaged path is not allowed, or null. */
export function forbiddenReason(file) {
  const p = file.replaceAll('\\', '/').replace(/^\/+/, '')
  if (p.includes('platforms/native/')) return 'Mobile host code (source/app/platforms/native)'
  if (/(^|\/)[^/]+\.native\.[cm]?[jt]sx?$/.test(p)) return 'a .native platform adapter'
  const segments = p.split('/')
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i] !== 'node_modules') continue
    const name = segments[i + 1]
    if (AD_PACKAGES.includes(name)) return `ad package "${name}" (spec 023: the phone only)`
    if (FORBIDDEN_PACKAGE.some((re) => re.test(name))) return `Mobile-only package "${name}"`
  }
  return null
}

/**
 * Every node_modules folder of Main's externals that electron-builder collects here, as a path INSIDE the package
 * (`desktop-package-deps.mjs`: its collector re-hoists the tree, so this is not the disk layout). Other platforms'
 * optional packages are not collected, so not required.
 */
export async function installedRuntimePackages() {
  return resolvePackaged(await collectPackagedTree()).installed
}

/**
 * Checks a list of packaged paths: forbidden entries and missing required ones. `packages` = node_modules folders whose
 * `package.json` must be packaged (a nested one such as node_modules/sharp/node_modules/semver is not shipped through
 * its parent's pattern, and a build run from inside the repo hides the gap by resolving the repo's node_modules).
 */
export function checkPackagedPaths(paths, packages = []) {
  const set = new Set(paths.map((p) => p.replaceAll('\\', '/').replace(/^\/+/, '')))
  const forbidden = []
  for (const p of set) {
    const reason = forbiddenReason(p)
    if (reason) forbidden.push({ path: p, reason })
  }
  const missing = REQUIRED.filter((p) => !set.has(p))
  for (const folder of packages) {
    if (!set.has(`${folder}/package.json`)) missing.push(`${folder}/package.json (runtime dependency of Main's externals)`)
  }
  // The renderer's Typewriter fonts are an import.meta.glob: a stale path builds fine and ships no font.
  const rendererFont = new RegExp(`^${HOST}/dist/assets/NotoSans-Regular-[^/]+\\.ttf$`)
  if (![...set].some((p) => rendererFont.test(p))) missing.push(`${HOST}/dist/assets/NotoSans-Regular-*.ttf (renderer Typewriter fonts)`)
  return { forbidden, missing, count: set.size }
}

/** Every file path stored in an asar archive (its JSON header; file contents are not read). */
export function listAsar(file) {
  const buf = readFileSync(file)
  // Header: UInt32 4 | UInt32 header pickle size | UInt32 payload size | UInt32 JSON length | JSON
  const jsonLength = buf.readUInt32LE(12)
  const header = JSON.parse(buf.subarray(16, 16 + jsonLength).toString('utf8'))
  const out = []
  const walk = (node, prefix) => {
    for (const [name, entry] of Object.entries(node.files ?? {})) {
      const rel = prefix ? `${prefix}/${name}` : name
      if (entry.files) walk(entry, rel)
      else out.push(rel)
    }
  }
  walk(header, '')
  return out
}

/** The bytes of one file stored inside an asar archive (unpacked files are read from `<asar>.unpacked`). */
export function readAsarFile(file, inner) {
  const buf = readFileSync(file)
  const headerSize = buf.readUInt32LE(4)
  const jsonLength = buf.readUInt32LE(12)
  const header = JSON.parse(buf.subarray(16, 16 + jsonLength).toString('utf8'))
  let node = header
  for (const part of inner.split('/')) {
    node = node?.files?.[part]
    if (!node) return null
  }
  if (node.unpacked) {
    const unpacked = path.join(`${file}.unpacked`, ...inner.split('/'))
    return existsSync(unpacked) ? readFileSync(unpacked) : null
  }
  if (node.files || node.offset === undefined) return null
  const start = 8 + headerSize + Number(node.offset)
  return buf.subarray(start, start + node.size)
}

/** Spec 023: every ad reference in the app's own packaged code, as "path: reference". */
export function adReferencesInAsar(asar) {
  const found = []
  for (const inner of listAsar(asar).filter(scannedForAds)) {
    const bytes = readAsarFile(asar, inner)
    if (!bytes) continue
    for (const ref of adReferencesIn(bytes.toString('utf8'))) found.push(`${inner}: "${ref}"`)
  }
  return found
}

function listDir(dir, prefix = '') {
  const out = []
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...listDir(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

function findAsars() {
  if (!existsSync(RELEASE_DIR)) return []
  const versions = readdirSync(RELEASE_DIR)
    .map((name) => path.join(RELEASE_DIR, name))
    .filter((p) => statSync(p).isDirectory())
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  if (versions.length === 0) return []
  const found = []
  const walk = (dir, depth) => {
    if (depth > 6) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.endsWith('.asar.unpacked') || entry.name === 'node_modules') continue
        walk(full, depth + 1)
      } else if (entry.name === 'app.asar' && ['resources', 'Resources'].includes(path.basename(dir))) {
        found.push(full)
      }
    }
  }
  walk(versions[0], 0)
  return found
}

function checkAsar(asar, packages) {
  const files = [...listAsar(asar), ...listDir(`${asar}.unpacked`)]
  // Anything else in resources/ (FFmpeg, …) is checked for Mobile code too.
  const resources = path.dirname(asar)
  const extra = listDir(resources).filter((p) => !p.startsWith('app.asar')).map((p) => `../${p}`)
  const result = checkPackagedPaths(files, packages)
  for (const p of extra) {
    const reason = forbiddenReason(p)
    if (reason) result.forbidden.push({ path: p, reason })
  }
  for (const hit of adReferencesInAsar(asar)) result.forbidden.push({ path: hit, reason: 'ad reference in Desktop code (spec 023)' })
  return result
}

async function main() {
  const arg = process.argv[2]
  const asars = arg ? [path.resolve(arg)] : findAsars()
  if (asars.length === 0) {
    console.error(`check-desktop-package: no app.asar found under ${path.relative(repoRoot, RELEASE_DIR)} — run electron-builder first`)
    process.exit(1)
  }
  const packages = await installedRuntimePackages()
  let failed = false
  for (const asar of asars) {
    const { forbidden, missing, count } = checkAsar(asar, packages)
    const label = path.relative(repoRoot, asar)
    if (forbidden.length === 0 && missing.length === 0) {
      console.log(`✓ ${label}: ${count} files, no Mobile code, Main's entry and externals present`)
      // Load Main's externals with the packaged Electron from a copy OUTSIDE the repo (no repo node_modules to fall back on).
      const runtime = checkPackagedRuntime(asar)
      if (runtime.skipped) {
        console.log(`  (runtime check skipped: ${runtime.skipped})`)
      } else if (runtime.ok) {
        console.log(`✓ ${label}: Main's externals load in the packaged runtime outside the repo (${runtime.loaded.join(', ')})`)
      } else {
        failed = true
        console.error(`✗ ${label}: Main's externals do not load in the packaged runtime outside the repo`)
        for (const line of runtime.errors) console.error(`  ${line}`)
      }
      continue
    }
    failed = true
    console.error(`✗ ${label}`)
    for (const f of forbidden.slice(0, 50)) console.error(`  forbidden: ${f.path} — ${f.reason}`)
    if (forbidden.length > 50) console.error(`  … and ${forbidden.length - 50} more forbidden paths`)
    for (const m of missing) console.error(`  missing: ${m}`)
  }
  if (failed) process.exit(1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
