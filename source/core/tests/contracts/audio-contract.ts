/**
 * The audiobook data contract between Desktop and the phone (spec 022, T014; data-model.md "Listening progress",
 * "Audio Note"): listening progress and single-file Notes, at the level the shared UI calls them —
 * `overlay.saveAudioProgress` / `getAudioProgress` and `audio.saveBookmarks` / `getBookmarks` — plus what lands in
 * `books.reading_state_json`. Every expected value below is Desktop's behaviour as it stands (`SqliteOverlayStore`,
 * `SqliteAudioStore` behind the IPC handlers); the phone's stores must give the same.
 *
 * Runs on Desktop through `spikes/mobile-contract-fixtures.mts` (real better-sqlite3, every migration) and on the phone
 * through `NATIVE/tests/contract-conformance.test.ts`. Type imports only, like `contract-runner.ts`.
 */
import type { AudioBookmark, AudioProgress } from '../../src/index.js'
import { firstDifference, type ContractResult } from './contract-runner.js'

export interface AudioContractHost {
  /** A minimal `books` row of this format with this `reading_state_json`; returns its id. */
  addBook(format: string, readingStateJson: string): Promise<string>
  /** `books.reading_state_json` of one row, as stored. */
  readingState(bookId: string): Promise<string | undefined>
  /** `api.overlay.saveAudioProgress` (the raw input: the host validates it as its IPC handler does). */
  saveAudioProgress(input: unknown): Promise<{ ok: boolean }>
  /** `api.overlay.getAudioProgress`. */
  getAudioProgress(bookId: string): Promise<AudioProgress | null>
  /** `api.audio.saveBookmarks`. */
  saveAudioNotes(input: { bookId: string; bookmarks: unknown }): Promise<{ ok: boolean }>
  /** `api.audio.getBookmarks`. */
  getAudioNotes(bookId: string): Promise<AudioBookmark[]>
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const TIMESTAMP = '<timestamp>'
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** The stored reading state with `audioProgress.updatedAt` masked (it must still be an ISO stamp). */
function maskProgressStamp(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  const state = { ...(value as Record<string, unknown>) }
  const progress = state.audioProgress
  if (progress && typeof progress === 'object') {
    const p = { ...(progress as Record<string, unknown>) }
    if (typeof p.updatedAt === 'string' && ISO.test(p.updatedAt)) p.updatedAt = TIMESTAMP
    state.audioProgress = p
  }
  return state
}

function maskRecordStamp(value: AudioProgress | null): unknown {
  if (!value) return value
  return { ...value, updatedAt: ISO.test(value.updatedAt) ? TIMESTAMP : value.updatedAt }
}

/** Reading-state keys an audiobook row may already carry; every save must leave them as they are. */
export const AUDIO_SEED_STATE = {
  fontSize: 18,
  future: { keep: [1, 'two', null] },
} as const

export const AUDIO_CONTRACT = {
  contractVersion: 1,
  progress: [
    {
      kind: 'audio-progress: first save, every field',
      input: { positionSeconds: 1800, durationSeconds: 3600, playbackRate: 1.25, scope: 'chapter', chapterId: 'ch-2' },
      ok: true,
      stored: {
        ...AUDIO_SEED_STATE,
        audioProgress: { positionSeconds: 1800, durationSeconds: 3600, playbackRate: 1.25, scope: 'chapter', chapterId: 'ch-2', updatedAt: TIMESTAMP },
        percent: 50,
      },
      record: { positionSeconds: 1800, durationSeconds: 3600, playbackRate: 1.25, scope: 'chapter', chapterId: 'ch-2', updatedAt: TIMESTAMP },
    },
    {
      // A merge-patch: omitted keys are kept; with no duration the percent is not recomputed (and stays as stored).
      kind: 'audio-progress: omitted keys are kept, the rate is clamped to 0.25–4',
      input: { positionSeconds: 2700, playbackRate: 9 },
      ok: true,
      stored: {
        ...AUDIO_SEED_STATE,
        audioProgress: { positionSeconds: 2700, durationSeconds: 3600, playbackRate: 4, scope: 'chapter', chapterId: 'ch-2', updatedAt: TIMESTAMP },
        percent: 50,
      },
      record: { positionSeconds: 2700, durationSeconds: 3600, playbackRate: 4, scope: 'chapter', chapterId: 'ch-2', updatedAt: TIMESTAMP },
    },
    {
      kind: 'audio-progress: chapterId null removes it; percent mirrors the position',
      input: { positionSeconds: 3600, durationSeconds: 3600, playbackRate: 1, chapterId: null },
      ok: true,
      stored: {
        ...AUDIO_SEED_STATE,
        audioProgress: { positionSeconds: 3600, durationSeconds: 3600, playbackRate: 1, scope: 'chapter', updatedAt: TIMESTAMP },
        percent: 100,
      },
      record: { positionSeconds: 3600, durationSeconds: 3600, playbackRate: 1, scope: 'chapter', updatedAt: TIMESTAMP },
    },
    { kind: 'audio-progress: a trackId on a single-file book is refused', input: { positionSeconds: 10, playbackRate: 1, trackId: 't-1' }, ok: false },
    { kind: 'audio-progress: a negative position is refused', input: { positionSeconds: -1, playbackRate: 1 }, ok: false },
    { kind: 'audio-progress: a position that is not a number is refused', input: { positionSeconds: '5', playbackRate: 1 }, ok: false },
    { kind: 'audio-progress: a missing rate is refused', input: { positionSeconds: 5 }, ok: false },
  ],
  notes: {
    save: [
      { id: 'n-b', label: '  Second  ', positionSeconds: 90.5, note: '  text  ', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'n-a', label: 'First', positionSeconds: 12, chapterId: 'ch-1', chapterOffsetSeconds: 2, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'n-a', label: 'A repeated id', positionSeconds: 1, createdAt: '2026-01-03T00:00:00.000Z' },
      { id: '', label: 'No id', positionSeconds: 3, createdAt: '2026-01-03T00:00:00.000Z' },
      { id: 'n-x', label: 'Negative', positionSeconds: -4, createdAt: '2026-01-03T00:00:00.000Z' },
      { id: 'n-c', label: 'Late in a long book', positionSeconds: 93780, note: '   ', createdAt: '2026-01-04T00:00:00.000Z' },
    ],
    /** Bad entries dropped, the first of a repeated id kept, texts trimmed, an empty note removed, sorted by position. */
    read: [
      { id: 'n-a', label: 'First', positionSeconds: 12, chapterId: 'ch-1', chapterOffsetSeconds: 2, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'n-b', label: 'Second', positionSeconds: 90.5, note: 'text', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'n-c', label: 'Late in a long book', positionSeconds: 93780, createdAt: '2026-01-04T00:00:00.000Z' },
    ],
    max: 500,
  },
} as const

function parse(json: string | undefined): Record<string, unknown> {
  return json ? (JSON.parse(json) as Record<string, unknown>) : {}
}

export async function runAudioContract(host: AudioContractHost): Promise<ContractResult[]> {
  const results: ContractResult[] = []
  const check = async (name: string, fn: () => Promise<string | undefined | void>) => {
    try {
      const detail = await fn()
      results.push(detail ? { name, ok: false, detail } : { name, ok: true })
    } catch (error) {
      results.push({ name, ok: false, detail: `threw: ${error instanceof Error ? error.message : String(error)}` })
    }
  }
  const seed = JSON.stringify(AUDIO_SEED_STATE)

  // ---- listening progress ----
  const book = await host.addBook('mp3', seed)
  await check('audio-progress: nothing saved yet reads as null', async () => {
    const got = await host.getAudioProgress(book)
    return got === null ? undefined : `got ${JSON.stringify(got)}`
  })
  for (const step of AUDIO_CONTRACT.progress) {
    await check(step.kind, async () => {
      const before = await host.readingState(book)
      const result = await host.saveAudioProgress({ bookId: book, ...step.input })
      if (result.ok !== step.ok) return `ok ${String(result.ok)}, expected ${String(step.ok)}`
      if (!step.ok) {
        const after = await host.readingState(book)
        return after === before ? undefined : 'a refused save changed the stored state'
      }
      const stored = firstDifference(maskProgressStamp(parse(await host.readingState(book))), step.stored as unknown as Json)
      if (stored) return `stored: ${stored}`
      const record = firstDifference(maskRecordStamp(await host.getAudioProgress(book)), step.record as unknown as Json)
      return record ? `read back: ${record}` : undefined
    })
  }
  await check('audio-progress: refused on a book that is not an audiobook, and reads as null there', async () => {
    const epub = await host.addBook('epub', seed)
    const result = await host.saveAudioProgress({ bookId: epub, positionSeconds: 10, playbackRate: 1 })
    if (result.ok) return 'saved on an EPUB'
    if ((await host.readingState(epub)) !== seed) return 'the EPUB state changed'
    return (await host.getAudioProgress(epub)) === null ? undefined : 'progress read on an EPUB'
  })
  await check('audio-progress: an unknown book is refused', async () => {
    const result = await host.saveAudioProgress({ bookId: '0b7c9d1e-0000-4000-8000-00000000dead', positionSeconds: 10, playbackRate: 1 })
    return result.ok ? 'saved for a book that does not exist' : undefined
  })

  // ---- single-file Notes ----
  const notesBook = await host.addBook('m4b', seed)
  await check('audio-notes: an audiobook with none reads as an empty list', async () => {
    const got = await host.getAudioNotes(notesBook)
    return got.length === 0 ? undefined : `got ${got.length}`
  })
  await host.saveAudioProgress({ bookId: notesBook, positionSeconds: 30, durationSeconds: 100000, playbackRate: 1 })
  const progressBefore = () => host.readingState(notesBook).then((s) => JSON.stringify(parse(s).audioProgress))
  const progressJson = await progressBefore()
  await check('audio-notes: save → read (validated, deduplicated, trimmed, sorted by position)', async () => {
    const result = await host.saveAudioNotes({ bookId: notesBook, bookmarks: AUDIO_CONTRACT.notes.save })
    if (!result.ok) return 'refused'
    const read = firstDifference(await host.getAudioNotes(notesBook), AUDIO_CONTRACT.notes.read as unknown as Json)
    if (read) return `read: ${read}`
    const stored = firstDifference(parse(await host.readingState(notesBook)).audioBookmarks, AUDIO_CONTRACT.notes.read as unknown as Json)
    return stored ? `stored audioBookmarks: ${stored}` : undefined
  })
  await check('audio-notes: a Notes save leaves audioProgress and the other keys untouched', async () => {
    const state = parse(await host.readingState(notesBook))
    if (JSON.stringify(state.audioProgress) !== progressJson) return 'audioProgress changed'
    return firstDifference({ fontSize: state.fontSize, future: state.future }, AUDIO_SEED_STATE as unknown as Json)
  })
  await check('audio-notes: a progress save leaves the Notes identical', async () => {
    await host.saveAudioProgress({ bookId: notesBook, positionSeconds: 40, playbackRate: 1 })
    return firstDifference(await host.getAudioNotes(notesBook), AUDIO_CONTRACT.notes.read as unknown as Json)
  })
  await check('audio-notes: a Note with a trackId on a single-file book is refused whole', async () => {
    const before = await host.readingState(notesBook)
    const result = await host.saveAudioNotes({
      bookId: notesBook,
      bookmarks: [...AUDIO_CONTRACT.notes.read, { id: 'n-t', label: 'Track', positionSeconds: 5, trackId: 't-1', createdAt: '2026-01-05T00:00:00.000Z' }],
    })
    if (result.ok) return 'accepted'
    return (await host.readingState(notesBook)) === before ? undefined : 'a refused save changed the stored state'
  })
  await check(`audio-notes: at most ${AUDIO_CONTRACT.notes.max} kept, the first ones in input order`, async () => {
    const many = Array.from({ length: AUDIO_CONTRACT.notes.max + 1 }, (_, i) => ({
      id: `m-${i}`,
      label: `Note ${i}`,
      positionSeconds: i,
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
    const result = await host.saveAudioNotes({ bookId: notesBook, bookmarks: many })
    if (!result.ok) return 'refused'
    const read = await host.getAudioNotes(notesBook)
    if (read.length !== AUDIO_CONTRACT.notes.max) return `${read.length} kept`
    return read[0]?.id === 'm-0' && read.at(-1)?.id === `m-${AUDIO_CONTRACT.notes.max - 1}` ? undefined : `kept ${read[0]?.id} … ${read.at(-1)?.id}`
  })
  await check('audio-notes: an empty list clears them', async () => {
    const result = await host.saveAudioNotes({ bookId: notesBook, bookmarks: [] })
    if (!result.ok) return 'refused'
    const read = await host.getAudioNotes(notesBook)
    return read.length === 0 ? undefined : `${read.length} left`
  })
  await check('audio-notes: refused on a book that is not an audiobook, which reads as an empty list', async () => {
    const pdf = await host.addBook('pdf', seed)
    const result = await host.saveAudioNotes({ bookId: pdf, bookmarks: AUDIO_CONTRACT.notes.read })
    if (result.ok) return 'saved on a PDF'
    if ((await host.readingState(pdf)) !== seed) return 'the PDF state changed'
    const read = await host.getAudioNotes(pdf)
    return read.length === 0 ? undefined : 'Notes read on a PDF'
  })

  return results
}
