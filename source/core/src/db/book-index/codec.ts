/**
 * Row codecs of the book text index (spec 020-5, data-model.md: `book_index_state`, `book_chunks`). Pure.
 */

export type BookIndexStatus = 'building' | 'ready' | 'no_text' | 'unsupported'

/** A part that was not indexed (R9): `page` for a PDF, `section` otherwise. */
export interface SkippedPart {
  part: number
  chapterIndex: number
  unit: 'page' | 'section'
  reason: 'too_large' | 'failed_twice'
}

export interface BookIndexState {
  bookId: string
  ruleVersion: number
  status: BookIndexStatus
  partsTotal: number | null
  nextPart: number
  attemptPart: number | null
  attempts: number
  skipped: SkippedPart[]
  updatedAt: string
}

export interface BookIndexStateRow {
  book_id: string
  rule_version: number
  status: string
  parts_total: number | null
  next_part: number
  attempt_part: number | null
  attempts: number
  skipped_json: string | null
  updated_at: string
}

const STATUSES: ReadonlySet<string> = new Set(['building', 'ready', 'no_text', 'unsupported'])

function parseSkipped(json: string | null): SkippedPart[] {
  if (!json) return []
  try {
    const value: unknown = JSON.parse(json)
    if (!Array.isArray(value)) return []
    return value.filter(
      (e): e is SkippedPart =>
        typeof e === 'object' &&
        e !== null &&
        Number.isInteger((e as SkippedPart).part) &&
        Number.isInteger((e as SkippedPart).chapterIndex) &&
        ((e as SkippedPart).unit === 'page' || (e as SkippedPart).unit === 'section') &&
        ((e as SkippedPart).reason === 'too_large' || (e as SkippedPart).reason === 'failed_twice'),
    )
  } catch {
    return []
  }
}

export function decodeBookIndexState(row: BookIndexStateRow): BookIndexState {
  return {
    bookId: row.book_id,
    ruleVersion: Number(row.rule_version),
    status: (STATUSES.has(row.status) ? row.status : 'building') as BookIndexStatus,
    partsTotal: row.parts_total === null ? null : Number(row.parts_total),
    nextPart: Number(row.next_part),
    attemptPart: row.attempt_part === null ? null : Number(row.attempt_part),
    attempts: Number(row.attempts),
    skipped: parseSkipped(row.skipped_json),
    updatedAt: row.updated_at,
  }
}

/** One chunk as the indexer writes it (the `TextChunk` of `chunkParagraphs`, placed in the book). */
export interface BookChunkValues {
  id: string
  chunkIndex: number
  partIndex: number
  content: string
  locationStart: string
  locationEnd: string
  wordStart: number
  wordCount: number
  wordLangs: Record<string, number>
}

export interface BookChunkRow {
  seq: number
  chunk_index: number
  part_index: number
  content: string
  location_start: string | null
  location_end: string | null
  word_start: number
  word_count: number
  word_langs: string
}

/** `word_langs` JSON → record; anything malformed → `{}`. */
export function decodeWordLangs(json: string | null | undefined): Record<string, number> {
  if (!json) return {}
  try {
    const value: unknown = JSON.parse(json)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
    const out: Record<string, number> = {}
    for (const [lang, n] of Object.entries(value)) if (typeof n === 'number' && Number.isFinite(n)) out[lang] = n
    return out
  } catch {
    return {}
  }
}

/** What a search / Word count says about the parts not indexed: their number and unit; null when none was skipped. */
export function summarizeSkipped(skipped: readonly SkippedPart[]): { count: number; unit: SkippedPart['unit'] } | null {
  if (skipped.length === 0) return null
  return { count: skipped.length, unit: skipped.some((s) => s.unit === 'page') ? 'page' : 'section' }
}
