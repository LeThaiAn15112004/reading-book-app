#!/usr/bin/env node
// Spec 027 (research R10): runs the Mac-only checks of the pure Swift helpers of the iOS native modules. Each
// `modules/*/ios/tests/*.swift` file starts with `// sources: ../A.swift ../B.swift` (relative to the test file); the
// sources and the test are joined into one temporary script and run with `swift` (Swift top-level code; the test exits
// non-zero on a failed check). The sources must import only system frameworks (no ExpoModulesCore). Not part of CI.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const modulesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules')
const tests = []
for (const mod of readdirSync(modulesDir)) {
  const dir = path.join(modulesDir, mod, 'ios', 'tests')
  if (!existsSync(dir)) continue
  for (const f of readdirSync(dir)) if (f.endsWith('.swift')) tests.push(path.join(dir, f))
}
if (tests.length === 0) {
  console.log('No iOS native checks found.')
  process.exit(0)
}
const work = mkdtempSync(path.join(tmpdir(), 'ios-native-checks-'))
let failed = 0
try {
  for (const test of tests) {
    const text = readFileSync(test, 'utf8')
    const first = text.split('\n', 1)[0]
    const sources = first.startsWith('// sources:') ? first.slice('// sources:'.length).trim().split(/\s+/).filter(Boolean) : []
    const parts = sources.map((s) => readFileSync(path.resolve(path.dirname(test), s), 'utf8'))
    // Source files may share imports; Swift accepts repeated imports. `main.swift` allows top-level code.
    const script = path.join(work, path.basename(test, '.swift'), 'main.swift')
    execFileSync('mkdir', ['-p', path.dirname(script)])
    writeFileSync(script, [...parts, text].join('\n\n'))
    const name = path.relative(modulesDir, test)
    try {
      execFileSync('swiftc', ['-O', '-o', path.join(path.dirname(script), 'check'), script], { stdio: 'pipe' })
      const out = execFileSync(path.join(path.dirname(script), 'check'), { stdio: 'pipe', cwd: path.dirname(script) })
      console.log(`✓ ${name}\n${out.toString().trimEnd()}`)
    } catch (error) {
      failed += 1
      const e = /** @type {{ stdout?: Buffer, stderr?: Buffer }} */ (error)
      console.error(`✗ ${name}\n${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`)
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
process.exit(failed === 0 ? 0 : 1)
