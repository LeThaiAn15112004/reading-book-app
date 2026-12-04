/**
 * The audiobook data contract between Desktop and the phone (spec 022 T014): listening progress
 * (`reading_state_json.audioProgress` + `percent`) and single-file Notes (`reading_state_json.audioBookmarks`), at the
 * level the renderer sees them (Desktop's IPC handlers / the phone's bridge). Desktop runs it against its real stores
 * (`spike:contract:fixtures`), the phone against its own (`platforms/native/tests/overlay-audio-progress.test.ts`,
 * `audio-notes.test.ts`). Expected results are Desktop's behaviour; only type imports, so either side can run it.
 */
import type { AudioBookmark, AudioProgress } from '../../src/index.js'
import { canonical, firstDifference, type ContractResult } from './contract-runner.js'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

export type AudioContractStep =
  | { op: 'seedReadingState'; readingState: Json }
  | { op: 'saveProgress'; input: Json; expect: { ok: boolean } }
  | { op: 'getProgress'; expect: Json }
  | { op: 'readingState'; expect: Json }
  | { op: 'readingStateKey'; key: string; expect: Json }
  | { op: 'saveNotes'; bookmarks: Json[]; expect: { ok: boolean } }
  | { op: 'saveGeneratedNotes'; count: number; expect: { ok: boolean } }
  | { op: 'getNotes'; expect: Json }
  | { op: 'getNotesCount'; expect: number }
  | { op: 'getNotesFirstLastIds'; expect: [string, string] }
  | { op: 'failedNotesRead' }

export interface AudioContractFixture {
  contractVersion: 1
  kind: string
  bookFormat: string
  steps: AudioContractStep[]
}

/** The host side, as the renderer reaches it (Desktop: the IPC handlers; phone: the bridge groups). */
export interface AudioContractHost {
  /** A minimal `books` row of this format; returns its id. */
  addBook(format: string): Promise<string>
  /** Replace the stored `reading_state_json` of a book (test setup only). */
  setReadingState(bookId: string, json: string): Promise<void>
  /** The stored `reading_state_json`, as text. */
  readingState(bookId: string): Promise<string | undefined>
  saveAudioProgress(input: unknown): Promise<{ ok: boolean }>
  getAudioProgress(bookId: string): Promise<AudioProgress | null>
  getBookmarks(bookId: string): Promise<AudioBookmark[]>
  saveBookmarks(input: unknown): Promise<{ ok: boolean }>
  /**
   * Optional: make the next Notes read fail in the store (a driver error). When given, the contract checks that the read
   * is reported as an error and never as an empty list.
   */
  failNextNotesRead?(): void
}

const TIMESTAMP = '<timestamp>'
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** Every `updatedAt` written by the store (an ISO stamp that is not in the fixture) becomes the placeholder. */
function maskUpdatedAt(value: unknown, expected: unknown): unknown {
  if (Array.isArray(value)) return value.map((v, i) => maskUpdatedAt(v, Array.isArray(expected) ? expected[i] : undefined))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    const exp = expected && typeof expected === 'object' ? (expected as Record<string, unknown>) : {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = k === 'updatedAt' && exp[k] === TIMESTAMP && typeof v === 'string' && ISO.test(v) ? TIMESTAMP : maskUpdatedAt(v, exp[k])
    }
    return out
  }
  return value
}

const compare = (actual: unknown, expected: unknown): string | undefined => firstDifference(maskUpdatedAt(actual, expected), expected)

export async function runAudioContract(host: AudioContractHost, fixtures: readonly AudioContractFixture[]): Promise<ContractResult[]> {
  const results: ContractResult[] = []
  for (const fixture of fixtures) {
    if (fixture.contractVersion !== 1) {
      results.push({ name: `${fixture.kind}: contract version`, ok: false, detail: `unknown contractVersion ${String(fixture.contractVersion)}` })
      continue
    }
    const bookId = await host.addBook(fixture.bookFormat)
    let n = 0
    for (const step of fixture.steps) {
      const name = `${fixture.kind} #${++n} ${step.op}`
      try {
        const detail = await runStep(host, bookId, step)
        if (detail === 'skipped') continue
        results.push(detail ? { name, ok: false, detail } : { name, ok: true })
      } catch (error) {
        results.push({ name, ok: false, detail: `threw: ${error instanceof Error ? error.message : String(error)}` })
      }
    }
  }
  return results
}

async function runStep(host: AudioContractHost, bookId: string, step: AudioContractStep): Promise<string | undefined> {
  switch (step.op) {
    case 'seedReadingState':
      await host.setReadingState(bookId, JSON.stringify(step.readingState))
      return undefined
    case 'saveProgress':
      return compare(await host.saveAudioProgress({ ...(step.input as object), bookId }), step.expect)
    case 'getProgress':
      return compare((await host.getAudioProgress(bookId)) ?? null, step.expect)
    case 'readingState':
      return compare(JSON.parse((await host.readingState(bookId)) ?? '{}'), step.expect)
    case 'readingStateKey': {
      const state = JSON.parse((await host.readingState(bookId)) ?? '{}') as Record<string, unknown>
      return compare(state[step.key] ?? null, step.expect)
    }
    case 'saveNotes':
      return compare(await host.saveBookmarks({ bookId, bookmarks: step.bookmarks }), step.expect)
    case 'saveGeneratedNotes': {
      const bookmarks = Array.from({ length: step.count }, (_, i) => ({
        id: `g-${i}`,
        label: `Note ${i}`,
        positionSeconds: i,
        createdAt: '2026-02-01T00:00:00.000Z',
      }))
      return compare(await host.saveBookmarks({ bookId, bookmarks }), step.expect)
    }
    case 'getNotes':
      return compare(await host.getBookmarks(bookId), step.expect)
    case 'getNotesCount': {
      const count = (await host.getBookmarks(bookId)).length
      return count === step.expect ? undefined : `${count} Notes, expected ${step.expect}`
    }
    case 'getNotesFirstLastIds': {
      const list = await host.getBookmarks(bookId)
      const got = [list[0]?.id, list.at(-1)?.id]
      return canonical(got) === canonical(step.expect) ? undefined : `got ${canonical(got)}`
    }
    case 'failedNotesRead': {
      if (!host.failNextNotesRead) return 'skipped'
      host.failNextNotesRead()
      try {
        const list = await host.getBookmarks(bookId)
        return `a failed read answered a list of ${list.length} instead of an error`
      } catch {
        return undefined
      }
    }
  }
}
