/**
 * Shared by the spec 020-5 book index spikes (`run-search-index.mjs`, `run-wordcount-rule.mjs`). Runs ONLY inside the
 * app's Electron binary as Node (`ELECTRON_RUN_AS_NODE=1`, `--experimental-transform-types`, the better-sqlite3 alias
 * hook): better-sqlite3 is built for Electron's ABI, and the SQLite that ships with it has FTS5 (trigram).
 *
 * - `migratedDatabase(upTo?)`: a temp-file database with the Desktop migrations applied like `migrate.ts` (one
 *   transaction each, foreign keys OFF), optionally only up to a migration name.
 * - `insertBook(db, id, format, filePath, lang?)`: a minimal `books` row.
 * - fixture writers: EPUB (jszip), PDF (hand-written objects + xref), TXT, Markdown — all under one temp folder.
 * - `indexBook(job)`: runs the REAL chunk worker (`chunking/book-chunk.worker.ts`) as a worker thread and resolves with
 *   its `done` message and every `progress` message.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const Database = require('better-sqlite3')
const JSZip = require('jszip')

export const migrationsDir = path.join(here, '../../../../../core/src/db/desktop/migrations')
export const migrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readmate-book-index-'))

export function cleanup() {
  fs.rmSync(tmp, { recursive: true, force: true })
}

/** Same semantics as `persistence/migrate.ts`. */
export function applyMigration(db, file) {
  db.pragma('foreign_keys = OFF')
  try {
    db.transaction(() => {
      db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'))
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(file, new Date().toISOString())
    })()
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

let dbCount = 0
export function migratedDatabase(upTo) {
  const dbPath = path.join(tmp, `index-${++dbCount}.db`)
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)')
  for (const file of migrationFiles) {
    applyMigration(db, file)
    if (upTo && file === upTo) break
  }
  db.pragma('foreign_keys = ON')
  return { db, dbPath }
}

export function insertBook(db, id, format, filePath, title = id) {
  const now = '2026-12-04T00:00:00.000Z'
  db.prepare(
    `INSERT INTO books (id, title, file_path, file_format, sha256, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, title, filePath, format, id.padEnd(64, '0').slice(0, 64), now, now)
}

// ---- fixtures ------------------------------------------------------------------------------------------------------

const xhtml = (body, lang) =>
  `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"${lang ? ` xml:lang="${lang}" lang="${lang}"` : ''}><head><title>t</title></head><body>${body}</body></html>`

/**
 * An EPUB in Vietnamese (`dc:language` vi). `chapters` = XHTML bodies in spine order; `extra` adds a nav document IN
 * the spine and a `linear="no"` item, whose words must never be indexed.
 */
export async function writeEpub(name, chapters, { lang = 'vi', navText = 'NAVWORD', nonLinearText = 'NONLINEARWORD' } = {}) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  const items = [`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`]
  const refs = [`<itemref idref="nav"/>`]
  zip.file('OEBPS/nav.xhtml', xhtml(`<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="c0.xhtml">${navText}</a></li></ol></nav>`))
  chapters.forEach((body, i) => {
    items.push(`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`)
    refs.push(`<itemref idref="c${i}"/>`)
    zip.file(`OEBPS/c${i}.xhtml`, xhtml(body))
  })
  items.push(`<item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/>`)
  refs.push(`<itemref idref="notes" linear="no"/>`)
  zip.file('OEBPS/notes.xhtml', xhtml(`<p>${nonLinearText}</p>`))
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>${name}</dc:title><dc:language>${lang}</dc:language></metadata><manifest>${items.join('')}</manifest><spine>${refs.join('')}</spine></package>`,
  )
  const file = path.join(tmp, `${name}.epub`)
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

/** A PDF with one line of Helvetica text per page and the catalog `/Lang`. Offsets in the xref are exact. */
export function writePdf(name, pages, lang = 'en') {
  const objects = []
  const pageIds = pages.map((_, i) => 4 + i * 2)
  objects[1] = `<< /Type /Catalog /Pages 2 0 R /Lang (${lang}) >>`
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  pages.forEach((text, i) => {
    const stream = `BT /F1 12 Tf 72 720 Td (${text.replace(/[()\\]/g, (c) => `\\${c}`)}) Tj ET`
    objects[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`
    objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`
  })
  let out = '%PDF-1.7\n'
  const offsets = []
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1')
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  const file = path.join(tmp, `${name}.pdf`)
  fs.writeFileSync(file, Buffer.from(out, 'latin1'))
  return file
}

export function writeText(name, ext, text) {
  const file = path.join(tmp, `${name}.${ext}`)
  fs.writeFileSync(file, text, 'utf8')
  return file
}

// ---- the real worker -----------------------------------------------------------------------------------------------

/**
 * The BUILT worker (`npm run build` → `dist-electron/book-chunk.worker.js`), as the app starts it: TypeScript worker
 * threads under the alias hook hang now and then inside pdf.js, so the spikes run the shipped bundle instead.
 */
export const workerFile = path.join(here, '../../dist-electron/book-chunk.worker.js')

const trace = process.env.READMATE_SPIKE_TRACE === '1' ? (...a) => console.error('[trace]', ...a) : () => {}

/** Fails instead of hanging: a worker that does not answer in `ms` is terminated. */
export function indexBook(job, ms = 120_000) {
  trace('index', job.format, job.bookId)
  return new Promise((resolve, reject) => {
    const progress = []
    const worker = new Worker(workerFile, { workerData: job, execArgv: [] })
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(new Error(`worker for ${job.format} did not answer in ${ms} ms (progress: ${JSON.stringify(progress)})`))
    }, ms)
    const settle = (fn) => (value) => {
      clearTimeout(timer)
      fn(value)
    }
    worker.on('message', (message) => {
      trace('message', job.format, JSON.stringify(message))
      if (message.type === 'progress') progress.push(message)
      else if (message.type === 'done') settle(resolve)({ chunkCount: message.chunkCount, progress })
      else settle(reject)(new Error(`worker: ${message.message}`))
    })
    worker.on('error', settle(reject))
    worker.on('exit', (code) => (code === 0 ? undefined : settle(reject)(new Error(`worker exited ${code}`))))
  })
}

