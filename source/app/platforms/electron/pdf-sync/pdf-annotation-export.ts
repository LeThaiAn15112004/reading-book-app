/**
 * Export a PDF with Readmate's annotations into a NEW file (phase 2,
 * docs/implementation_plan/pdf_annotation_export.md). Never writes the book's own file. Pure Node
 * with injected I/O (dialog, worker, signature check), so the spikes drive it without Electron.
 */
import { createHash, randomBytes } from 'node:crypto'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { EmbeddedAnnotationLedgerEntry, ExportableHighlight } from '@core'
import type { PdfAnnotationWriteInput, PdfAnnotationWriteOutput, PdfAnnotationWriteSummary } from './pdf-annotation-write'
import { sameSignature, statSignature } from './stable-file-watcher'
import { tMain } from '../i18n/main-translate'

export type ExportErrorCode =
  | 'cancelled'
  | 'not_found'
  | 'encrypted'
  | 'signed_needs_confirmation'
  | 'unsupported_pdf'
  | 'verify_failed'
  | 'same_as_source'
  | 'source_changed'
  | 'no_space'
  | 'permission_denied'
  | 'busy'
  | 'write_failed'

export type ExportResult =
  | { ok: true; fileName: string; summary: PdfAnnotationWriteSummary; skippedTypewriter: number }
  | { ok: false; errorCode: ExportErrorCode; message?: string; signatureStatus?: string; signerName?: string }

export type ExportDeps = {
  /** Validated path of the book's PDF (resolveBookFile), or null. */
  resolveSource: () => Promise<string | null>
  ledger: () => EmbeddedAnnotationLedgerEntry[]
  rows: () => Promise<ExportableHighlight[]>
  /** Signature verdict of the source bytes (`verifyPdf`). */
  verifySignature: (bytes: Buffer) => { status: string; signerName?: string }
  /** Ask for the target (native save dialog); null when cancelled. */
  chooseTarget: () => Promise<string | null>
  /** Paths the export must never write to (the app's data folder…). */
  isForbiddenTarget: (target: string) => boolean
  write: (input: PdfAnnotationWriteInput) => Promise<PdfAnnotationWriteOutput>
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

function samePath(a: string, b: string): boolean {
  const na = path.resolve(a)
  const nb = path.resolve(b)
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb
}

function errnoCode(err: unknown): string {
  return err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : ''
}

function writeErrorCode(err: unknown): ExportErrorCode {
  const code = errnoCode(err)
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'no_space'
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'permission_denied'
  if (code === 'EBUSY') return 'busy'
  return 'write_failed'
}

/**
 * Write `bytes` to `target` without ever leaving a half-written target: a temp file next to it
 * (same volume), flushed, then renamed over it. The temp file is removed on any failure.
 */
export async function writeFileSafely(target: string, bytes: Uint8Array): Promise<void> {
  await writeFileSafelyStreaming(target, async (handle) => {
    await handle.writeFile(bytes)
  })
}

/** The temp file `writeFileSafelyStreaming` writes beside `target` — only names of this shape are ever swept. */
export function isReadmateTempFor(target: string, name: string): boolean {
  const base = `.${path.basename(target)}.readmate-`
  return name.startsWith(base) && /^[0-9a-f]{12}\.tmp$/.test(name.slice(base.length))
}

/**
 * `writeFileSafely` for content written piece by piece: `write` fills the temp file (next to `target`, same
 * volume, created `wx`), which is flushed; `beforeRename` (given the temp path) may still refuse by throwing
 * — e.g. a read-back of the temp file or a check that the target is unchanged. The temp file is removed on
 * any failure, so the target is either untouched or entirely the new content.
 */
export async function writeFileSafelyStreaming(
  target: string,
  write: (handle: Awaited<ReturnType<typeof fsp.open>>) => Promise<void>,
  beforeRename?: (tempPath: string) => Promise<void>,
): Promise<void> {
  const name = `.${path.basename(target)}.readmate-${randomBytes(6).toString('hex')}.tmp`
  let temp = path.join(path.dirname(target), name)
  let inPlace = false
  let handle = null as Awaited<ReturnType<typeof fsp.open>> | null
  try {
    try {
      handle = await fsp.open(temp, 'wx')
    } catch (err) {
      // Mac App Store sandbox: the picked file is granted, never a new file beside it. Build it in the app's own
      // temp folder and then write the target itself (`commitInPlace`).
      const code = (err as NodeJS.ErrnoException).code
      if (process.mas !== true || (code !== 'EPERM' && code !== 'EACCES')) throw err
      inPlace = true
      temp = path.join(os.tmpdir(), name)
      handle = await fsp.open(temp, 'wx+')
    }
    await write(handle)
    await handle.sync()
    await handle.close()
    handle = null
    await beforeRename?.(temp)
    if (inPlace) {
      await commitInPlace(temp, target)
      await fsp.rm(temp, { force: true })
    } else {
      await fsp.rename(temp, target)
    }
  } catch (err) {
    await handle?.close().catch(() => {})
    await fsp.rm(temp, { force: true }).catch(() => {})
    throw err
  }
}

const COPY_CHUNK = 1024 * 1024

/** Copies `source` from `from` to its end into `target` at the same positions. */
async function copyRange(source: string, target: string, from: number): Promise<void> {
  const input = await fsp.open(source, 'r')
  try {
    const output = await fsp.open(target, 'r+')
    try {
      const chunk = Buffer.alloc(COPY_CHUNK)
      for (let at = from; ; ) {
        const { bytesRead } = await input.read(chunk, 0, chunk.length, at)
        if (bytesRead === 0) break
        for (let done = 0; done < bytesRead; ) done += (await output.write(chunk, done, bytesRead - done, at + done)).bytesWritten
        at += bytesRead
      }
      await output.sync()
    } finally {
      await output.close()
    }
  } finally {
    await input.close()
  }
}

/** Whether the first `length` bytes of the two files are the same. */
async function samePrefix(a: string, b: string, length: number): Promise<boolean> {
  const first = await fsp.open(a, 'r')
  try {
    const second = await fsp.open(b, 'r')
    try {
      const x = Buffer.alloc(COPY_CHUNK)
      const y = Buffer.alloc(COPY_CHUNK)
      for (let at = 0; at < length; ) {
        const want = Math.min(COPY_CHUNK, length - at)
        const [one, two] = await Promise.all([first.read(x, 0, want, at), second.read(y, 0, want, at)])
        if (one.bytesRead === 0 || one.bytesRead !== two.bytesRead) return false
        if (!x.subarray(0, one.bytesRead).equals(y.subarray(0, two.bytesRead))) return false
        at += one.bytesRead
      }
      return true
    } finally {
      await second.close()
    }
  } finally {
    await first.close()
  }
}

/**
 * Writes `temp` into `target` without creating anything beside it. An incremental update (`temp` starts with the whole
 * target) only APPENDS, so the original bytes are never rewritten and a failure truncates back to them. Anything else
 * (an export over an existing file) is rewritten, with the old content kept in the temp folder until it succeeded.
 * Unlike rename this is not atomic: a crash in the middle can leave a partly appended update.
 */
export async function commitInPlace(temp: string, target: string): Promise<void> {
  const before = await fsp.stat(target).catch(() => null)
  if (!before) {
    try {
      await fsp.copyFile(temp, target)
    } catch (err) {
      await fsp.rm(target, { force: true }).catch(() => {})
      throw err
    }
    return
  }
  const appendOnly = (await fsp.stat(temp)).size >= before.size && (await samePrefix(temp, target, before.size))
  if (appendOnly) {
    try {
      await copyRange(temp, target, before.size)
    } catch (err) {
      await fsp.truncate(target, before.size).catch(() => {})
      throw err
    }
    return
  }
  const backup = `${temp}.old`
  await fsp.copyFile(target, backup)
  try {
    await fsp.copyFile(temp, target)
  } catch (err) {
    await fsp.copyFile(backup, target).catch(() => {})
    throw err
  } finally {
    await fsp.rm(backup, { force: true }).catch(() => {})
  }
}

export async function exportAnnotatedPdf(deps: ExportDeps, options: { acknowledgeSignature?: boolean } = {}): Promise<ExportResult> {
  const source = await deps.resolveSource()
  if (!source) return { ok: false, errorCode: 'not_found' }

  const before = await statSignature(source)
  let bytes: Buffer
  try {
    bytes = await fsp.readFile(source)
  } catch {
    return { ok: false, errorCode: 'not_found' }
  }
  if (!sameSignature(before, await statSignature(source))) return { ok: false, errorCode: 'source_changed', message: tMain('main.messages.pdfExport.changedWhileReading') }
  const sourceSha = sha256(bytes)

  const signature = deps.verifySignature(bytes)
  if (signature.status !== 'unsigned' && !options.acknowledgeSignature) {
    return { ok: false, errorCode: 'signed_needs_confirmation', signatureStatus: signature.status, signerName: signature.signerName }
  }

  const target = await deps.chooseTarget()
  if (!target) return { ok: false, errorCode: 'cancelled' }
  if (samePath(target, source)) return { ok: false, errorCode: 'same_as_source', message: tMain('main.messages.pdfExport.sameFile') }
  if (deps.isForbiddenTarget(target)) return { ok: false, errorCode: 'permission_denied', message: tMain('main.messages.files.outsideDataFolder') }

  let written: PdfAnnotationWriteOutput
  try {
    written = await deps.write({ bytes: new Uint8Array(bytes), ledger: deps.ledger(), rows: await deps.rows() })
  } catch (err) {
    const code = (err as { code?: string }).code
    const known: ExportErrorCode[] = ['encrypted', 'unsupported_pdf', 'verify_failed']
    return { ok: false, errorCode: known.includes(code as ExportErrorCode) ? (code as ExportErrorCode) : 'unsupported_pdf', message: err instanceof Error ? err.message : String(err) }
  }

  // The output must be the untouched source plus the update, and the source must still be what we read.
  const prefix = Buffer.from(written.output.buffer, written.output.byteOffset, bytes.length)
  if (!prefix.equals(bytes)) return { ok: false, errorCode: 'verify_failed', message: 'The output does not start with the source bytes.' } // i18n-ignore: diagnostic; the renderer shows verify_failed by code
  try {
    if (sha256(await fsp.readFile(source)) !== sourceSha) return { ok: false, errorCode: 'source_changed', message: tMain('main.messages.pdfExport.changedDuringExport') }
  } catch {
    return { ok: false, errorCode: 'source_changed' }
  }

  try {
    await writeFileSafely(target, written.output)
  } catch (err) {
    return { ok: false, errorCode: writeErrorCode(err), message: err instanceof Error ? err.message : String(err) }
  }
  return { ok: true, fileName: path.basename(target), summary: written.summary, skippedTypewriter: written.skipped.length }
}
