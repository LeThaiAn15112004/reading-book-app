/**
 * Spec 024 (FR-015): the local error log, `{userData}/logs/errors.jsonl`. One JSON line per caught error (layer, place,
 * short code, time — never a message, a stack, a path or user content). At most `ERROR_LOG_MAX` lines are kept: the
 * file is rewritten with the newest ones once it holds 25 % more. Nothing is ever sent anywhere.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import { ERROR_LOG_MAX, formatErrorLogLine, parseCaughtError, parseErrorLogLines, type CaughtError } from '@core'

export function errorLogPath(): string {
  return path.join(app.getPath('userData'), 'logs', 'errors.jsonl')
}

let writeChain: Promise<void> = Promise.resolve()
let linesSinceTrim = Number.POSITIVE_INFINITY

/** Appends one entry; writes are serialised and a failed write is dropped (logging never breaks the app). */
export function appendErrorLog(error: CaughtError): void {
  const line = formatErrorLogLine(error) + '\n'
  writeChain = writeChain
    .then(async () => {
      const file = errorLogPath()
      await mkdir(path.dirname(file), { recursive: true })
      if (linesSinceTrim > ERROR_LOG_MAX / 4) {
        // On first write and then every 50 lines: keep only the newest ERROR_LOG_MAX entries.
        let kept = ''
        try {
          kept = parseErrorLogLines(await readFile(file, 'utf8'), ERROR_LOG_MAX - 1)
            .map((e) => formatErrorLogLine(e) + '\n')
            .join('')
        } catch {
          kept = ''
        }
        await writeFile(file, kept + line, 'utf8')
        linesSinceTrim = 0
        return
      }
      await appendFile(file, line, 'utf8')
      linesSinceTrim += 1
    })
    .catch(() => {})
}

/** A renderer report (`app:reportError`): accepted only when every field is well-formed. */
export function recordRendererError(input: unknown): boolean {
  const error = parseCaughtError(input)
  if (!error) return false
  appendErrorLog(error)
  return true
}
