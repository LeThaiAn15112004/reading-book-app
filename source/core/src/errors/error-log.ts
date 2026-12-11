import { parseCaughtError, type CaughtError } from './caught-error.js'

/** Spec 024 FR-015: the local log keeps at most this many entries; the oldest are dropped. */
export const ERROR_LOG_MAX = 200

export type ErrorLog = {
  add(error: CaughtError): void
  entries(): readonly CaughtError[]
}

export function createErrorLog(max: number = ERROR_LOG_MAX): ErrorLog {
  const items: CaughtError[] = []
  return {
    add(error) {
      items.push(error)
      if (items.length > max) items.splice(0, items.length - max)
    },
    entries: () => items,
  }
}

export function formatErrorLogLine(error: CaughtError): string {
  return JSON.stringify({ at: error.at, layer: error.layer, place: error.place, code: error.code, userStarted: error.userStarted })
}

/** Reads JSON lines back; invalid lines are skipped; keeps the last `max`. */
export function parseErrorLogLines(text: string, max: number = ERROR_LOG_MAX): CaughtError[] {
  const out: CaughtError[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    try {
      const parsed = parseCaughtError(JSON.parse(line))
      if (parsed) out.push(parsed)
    } catch {
      // skip a broken line
    }
  }
  return out.slice(-max)
}
