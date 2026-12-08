/**
 * Spec 020-9 (T022 / T023): the phone `txt` group with text revisions —
 * `specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md` §2 (open) and §3 (commit). The real bridge
 * over the real host services (`fake-host.ts`: node SQLite, the in-memory disk, the real `txtCopies` service).
 */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PHONE_TXT_EDIT_MAX_CHARS, TXT_EDIT_MAX_CHARS, packTxtAnnotationRef } from '@core'
import { getT } from '@app/i18n'
import fixture from '../../../../core/tests/contracts/fixtures/v1/txt-underline.json'
import { count, createFakeHost, type FakeHost } from './fake-host'

let host: FakeHost
afterEach(() => {
  vi.restoreAllMocks()
  host?.sql.db.close()
  host = undefined as unknown as FakeHost
})

const save = fixture.save
const { before, highlight, after } = save.selectionText
const PREFIX = 'x'.repeat(save.txtAnnotation.startOffset - before.length)
/** The fixture's offsets land on its quote in this text. */
const TEXT = `${PREFIX}${before}${highlight}${after}`

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')
const copyPath = (bookId: string, revision: number) => `books/${bookId}/edits/r${revision}.txt`
const editsOf = (bookId: string) => host.fs.paths().filter((p) => p.startsWith(`books/${bookId}/edits/`))

async function importText(name: string, body: string | Uint8Array) {
  host.fs.queuePick(name, body)
  const result = await host.api.import.fromFile()
  expect(result).toMatchObject({ ok: true })
  return result.bookId!
}

function upsert(bookId: string, patch: Record<string, unknown> = {}) {
  return {
    id: 'mark-1',
    bookId,
    locatorRef: JSON.stringify(save.locator),
    styleKind: save.styleKind,
    colorHex: save.colorHex,
    selectionTextRef: JSON.stringify(save.selectionText),
    txtAnnotationRef: packTxtAnnotationRef(save.txtAnnotation),
    ...patch,
  } as never
}

function documentRow(bookId: string) {
  return host.sql.db.prepare('SELECT * FROM txt_documents WHERE book_id = ?').get(bookId) as
    | { revision: number; content_sha256: string; char_count: number; source_sha256: string | null }
    | undefined
}

/** Imports TEXT, opens it and commits `text` at revision 0 → revision 1. */
async function editedOnce(text = `${TEXT} One more line.`) {
  const bookId = await importText('Story.txt', TEXT)
  await host.api.txt.open(bookId)
  expect(await host.api.txt.commit({ bookId, baseRevision: 0, text, upserts: [], deletedIds: [] })).toEqual({ ok: true, revision: 1 })
  return { bookId, text }
}

describe('txt.open on the phone (contract §2)', () => {
  it('without a row: the decoded original, revision 0, not edited', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    expect(await host.api.txt.open(bookId)).toMatchObject({ ok: true, text: TEXT, revision: 0, edited: false, notices: [], encoding: 'utf-8' })
  })

  it('with a row and an intact copy: the copy, its revision, edited', async () => {
    host = await createFakeHost()
    const { bookId, text } = await editedOnce()
    expect(await host.api.txt.open(bookId)).toMatchObject({ ok: true, text, revision: 1, edited: true, notices: [] })
  })

  it('with a row and a missing, changed or unreadable copy: the original + working_copy_lost, at the row revision', async () => {
    host = await createFakeHost()
    const { bookId } = await editedOnce()
    const lost = { ok: true, text: TEXT, revision: 1, edited: false, notices: ['working_copy_lost'] }

    host.fs.writeFile(copyPath(bookId, 1), new TextEncoder().encode('someone else'))
    expect(await host.api.txt.open(bookId)).toMatchObject(lost)

    host.fs.writeFile(copyPath(bookId, 1), new Uint8Array([0xff, 0xfe, 0xfd, 0x80]))
    expect(await host.api.txt.open(bookId)).toMatchObject(lost)

    host.fs.remove(copyPath(bookId, 1))
    expect(await host.api.txt.open(bookId)).toMatchObject(lost)

    // The session is at the row revision: the next edit goes on from there.
    expect(await host.api.txt.commit({ bookId, baseRevision: 1, text: `${TEXT}!`, upserts: [], deletedIds: [] })).toEqual({ ok: true, revision: 2 })
  })

  it('a Windows-1252 original carries legacy_encoding; never source_changed', async () => {
    host = await createFakeHost()
    const bookId = await importText('Cafe.txt', new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x20, 0x6f, 0x6c, 0xe9]))
    const opened = await host.api.txt.open(bookId)
    expect(opened).toMatchObject({ ok: true, text: 'Café olé', encoding: 'windows-1252', notices: ['legacy_encoding'] })
    expect(opened.notices).not.toContain('source_changed')
  })

  it('editable by the phone limit: true at exactly the limit, false one above', async () => {
    host = await createFakeHost()
    const atLimit = await importText('At.txt', 'a'.repeat(PHONE_TXT_EDIT_MAX_CHARS))
    const over = await importText('Over.txt', 'b'.repeat(PHONE_TXT_EDIT_MAX_CHARS + 1))
    expect(await host.api.txt.open(atLimit)).toMatchObject({ ok: true, editable: true })
    expect(await host.api.txt.open(over)).toMatchObject({ ok: true, editable: false })
  })
})

describe('txt.commit on the phone (contract §3)', () => {
  it('text commits: r1 then r2, the row follows the copy, r1 pruned, source_sha256 written once', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    const book = (await host.ctx.library.findById(bookId))!
    await host.api.txt.open(bookId)

    const first = `${TEXT} First edit.`
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: first, upserts: [upsert(bookId)], deletedIds: [] })).toEqual({ ok: true, revision: 1 })
    expect(editsOf(bookId)).toEqual([copyPath(bookId, 1)])
    expect(new TextDecoder().decode(host.fs.files.get(copyPath(bookId, 1)))).toBe(first)
    expect(documentRow(bookId)).toMatchObject({ revision: 1, content_sha256: sha256(first), char_count: first.length, source_sha256: book.sha256 })
    expect((await host.api.txt.open(bookId)).highlights).toHaveLength(1)

    const second = `Đầu. ${first}`
    // The mark moved with the text: same quote, offsets shifted by the inserted prefix.
    const shift = 'Đầu. '.length
    const moved = upsert(bookId, {
      locatorRef: JSON.stringify({ ...save.locator, offset: save.locator.offset + shift }),
      txtAnnotationRef: packTxtAnnotationRef({ startOffset: save.txtAnnotation.startOffset + shift, endOffset: save.txtAnnotation.endOffset + shift }),
    })
    const result = await host.api.txt.commit({ bookId, baseRevision: 1, text: second, upserts: [moved], deletedIds: [] })
    expect(result).toEqual({ ok: true, revision: 2 })
    expect(editsOf(bookId)).toEqual([copyPath(bookId, 2)])
    expect(documentRow(bookId)).toMatchObject({ revision: 2, content_sha256: sha256(second), source_sha256: book.sha256 })
    expect(host.fs.files.get(`books/${bookId}/file`)).toEqual(new TextEncoder().encode(TEXT))
  })

  it('a marks-only commit at revision 3 keeps the revision, writes no file and leaves the row', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    for (let rev = 0; rev < 3; rev++) {
      expect(await host.api.txt.commit({ bookId, baseRevision: rev, text: `${TEXT}${'.'.repeat(rev + 1)}`, upserts: [], deletedIds: [] })).toMatchObject({ ok: true, revision: rev + 1 })
    }
    const row = documentRow(bookId)
    const files = editsOf(bookId)
    expect(await host.api.txt.commit({ bookId, baseRevision: 3, upserts: [upsert(bookId)], deletedIds: [] })).toEqual({ ok: true, revision: 3 })
    expect(documentRow(bookId)).toEqual(row)
    expect(editsOf(bookId)).toEqual(files)
    expect((await host.api.txt.open(bookId)).highlights).toHaveLength(1)
  })

  it('no session or another base revision → conflict, nothing written', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'new', upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'conflict',
      errorMessage: getT()('main.messages.txt.notOpen'),
    })
    await host.api.txt.open(bookId)
    expect(await host.api.txt.commit({ bookId, baseRevision: 1, text: 'new', upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'conflict',
      errorMessage: getT()('main.messages.txt.changed'),
    })
    expect(editsOf(bookId)).toEqual([])
    expect(count(host, 'txt_documents')).toBe(0)
  })

  it('a mark that does not fit the NEW text, a bad id, too many rows → invalid, nothing written', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    // The quote no longer sits at the mark's offsets once a word is put in front of it.
    const shifted = `Prefix ${TEXT}`
    const cases = [
      { text: shifted, upserts: [upsert(bookId)] },
      { text: shifted, upserts: [upsert(bookId, { id: 'bad id!' })] },
      { text: shifted, upserts: Array.from({ length: 20_001 }, () => upsert(bookId)) },
    ]
    for (const c of cases) {
      expect(await host.api.txt.commit({ bookId, baseRevision: 0, deletedIds: [], ...c })).toMatchObject({ ok: false, errorCode: 'invalid' })
    }
    expect(editsOf(bookId)).toEqual([])
    expect(count(host, 'txt_documents')).toBe(0)
    expect((await host.api.txt.open(bookId)).highlights).toEqual([])
  })

  it('a text over TXT_EDIT_MAX_CHARS → too_large', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'x'.repeat(TXT_EDIT_MAX_CHARS + 1), upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'too_large',
      errorMessage: getT()('main.messages.txt.tooLargeToSave'),
    })
    expect(editsOf(bookId)).toEqual([])
  })

  it('the copy cannot be written → write_failed (no space has its own message), no row, no file', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    host.fs.failWriteAt = { count: 0, message: 'EIO: i/o error' }
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'new', upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'write_failed',
      errorMessage: getT()('main.messages.txt.diskSaveFailed'),
    })
    host.fs.failWriteAt = { count: 0, message: 'ENOSPC: no space left on device' }
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'new', upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'write_failed',
      errorMessage: getT()('reader.phone.edit.noSpace'),
    })
    host.fs.failWriteAt = null
    expect(editsOf(bookId)).toEqual([])
    expect(count(host, 'txt_documents')).toBe(0)
    // The session is untouched: the same edit can be tried again.
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'new', upserts: [], deletedIds: [] })).toEqual({ ok: true, revision: 1 })
  })

  it('the transaction fails → db_failed, the new copy removed, the row, the marks and the previous copy kept', async () => {
    host = await createFakeHost()
    const { bookId, text } = await editedOnce()
    const row = documentRow(bookId)
    host.sql.failNextTransactionMatching(/txt_documents/)
    expect(await host.api.txt.commit({ bookId, baseRevision: 1, text: `${text} Two.`, upserts: [], deletedIds: [] })).toEqual({
      ok: false,
      errorCode: 'db_failed',
      errorMessage: getT()('main.messages.txt.saveFailed'),
    })
    expect(editsOf(bookId)).toEqual([copyPath(bookId, 1)])
    expect(documentRow(bookId)).toEqual(row)
    expect(await host.api.txt.open(bookId)).toMatchObject({ text, revision: 1, edited: true })

    // A first edit that fails leaves no copy at all.
    const other = await importText('Other.txt', `${TEXT} other`)
    await host.api.txt.open(other)
    host.sql.failNextTransactionMatching(/txt_documents/)
    expect(await host.api.txt.commit({ bookId: other, baseRevision: 0, text: 'changed', upserts: [], deletedIds: [] })).toMatchObject({ errorCode: 'db_failed' })
    expect(editsOf(other)).toEqual([])
  })

  it('a text commit resets the index (remove, then enqueue) once; a failure there does not fail the commit', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    const order: string[] = []
    const remove = vi.spyOn(host.ctx.bookIndexer, 'remove').mockImplementation((id) => void order.push(`remove ${id}`))
    const enqueue = vi.spyOn(host.ctx.bookIndexer, 'enqueue').mockImplementation((id) => void order.push(`enqueue ${id}`))
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, upserts: [upsert(bookId)], deletedIds: [] })).toMatchObject({ ok: true })
    expect(order).toEqual([])
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: `${TEXT}.`, upserts: [], deletedIds: [] })).toMatchObject({ ok: true })
    expect(order).toEqual([`remove ${bookId}`, `enqueue ${bookId}`])
    expect(remove).toHaveBeenCalledTimes(1)
    expect(enqueue).toHaveBeenCalledTimes(1)

    remove.mockImplementation(() => {
      throw new Error('indexer broke')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await host.api.txt.commit({ bookId, baseRevision: 1, text: `${TEXT}..`, upserts: [], deletedIds: [] })).toEqual({ ok: true, revision: 2 })
  })

  it('commits run one at a time: the second sees the first one’s revision', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    const [a, b, c] = await Promise.all([
      host.api.txt.commit({ bookId, baseRevision: 0, text: `${TEXT} A`, upserts: [], deletedIds: [] }),
      host.api.txt.commit({ bookId, baseRevision: 1, text: `${TEXT} B`, upserts: [], deletedIds: [] }),
      host.api.txt.commit({ bookId, baseRevision: 1, text: `${TEXT} C`, upserts: [], deletedIds: [] }),
    ])
    expect(a).toEqual({ ok: true, revision: 1 })
    expect(b).toEqual({ ok: true, revision: 2 })
    expect(c).toMatchObject({ ok: false, errorCode: 'conflict' })
    expect(await host.api.txt.open(bookId)).toMatchObject({ text: `${TEXT} B`, revision: 2 })
  })

  it('after the book is removed its session is gone: a commit → conflict (or not_found), nothing written', async () => {
    host = await createFakeHost()
    const bookId = await importText('Story.txt', TEXT)
    await host.api.txt.open(bookId)
    expect(host.ctx.txtSessions.has(bookId)).toBe(true)
    expect(await host.api.library.removeBook(bookId)).toEqual({ ok: true })
    expect(host.ctx.txtSessions.has(bookId)).toBe(false)
    expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'x', upserts: [], deletedIds: [] })).toMatchObject({ ok: false })
    expect(editsOf(bookId)).toEqual([])
  })
})
