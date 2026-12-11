/**
 * Spec 026 (US2: T021, T022, T027): the phone's audiobook ZIP preview — the bridge's `zipImport` group over the host's
 * `zip.*` service, the fake native extractor / probe (real inflate) and core rules. Checks Desktop's preview (natural
 * order, cover ranking, ignored and unsupported entries with their reasons), refusals with Desktop's codes, the app's
 * own copy of the archive and its removal, sessions, cover previews, cancel, and "Add file" handing a ZIP to the preview.
 */
import { deflateRawSync } from 'node:zlib'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildZip, type FixtureEntry } from '../../../../core/tests/zip/zip-fixtures'
import { createImportGroup } from '../bridge/import'
import { createZipImportGroup, type ZipImportBridge } from '../bridge/zip-import'
import { createFakeHost, type FakeHost } from './fake-host'

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
const audio = (n: number, fill = 1) => new Uint8Array(n).fill(fill)

const OK_ZIP: FixtureEntry[] = [
  { name: 'Book/' },
  { name: 'Book/10.mp3', data: audio(3000), deflate: true },
  { name: 'Book/1.mp3', data: audio(1000) },
  { name: 'Book/2.mp3', data: audio(2000), deflate: true },
  { name: 'Book/cover.jpg', data: JPEG },
  { name: 'Book/fake.png', data: audio(40) },
  { name: '__MACOSX/Book/._1.mp3', data: audio(10) },
  { name: 'Book/notes.txt', data: new TextEncoder().encode('hello') },
  { name: 'Book/broken.mp3', data: audio(500, 0xee) },
  { name: 'Book/secret.mp3', data: audio(10), flags: 0x801 },
  { name: 'Book/empty.mp3' },
]

function zipEntries(host: FakeHost): string[] {
  return host.fs.paths().filter((p) => p.startsWith('zip-import/'))
}

describe('phone zipImport preview', () => {
  let host: FakeHost
  let zip: ZipImportBridge
  let now = 1_000

  beforeEach(async () => {
    host = await createFakeHost()
    now = 1_000
    zip = createZipImportGroup(host.ctx, { now: () => now })
  })

  it('pick → the app copies the ZIP, tells the UI, and shows Desktop\'s preview', async () => {
    host.fs.queuePick('My Book.zip', buildZip(OK_ZIP))
    const inspecting: string[] = []
    zip.onInspecting((info) => inspecting.push(info.archiveName))
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    const { preview } = result
    expect(inspecting).toEqual(['My Book.zip'])
    expect(preview.archiveName).toBe('My Book.zip')
    const byId = new Map(preview.entries.map((e) => [e.id, e]))
    expect(preview.trackOrder.map((id) => byId.get(id)!.name)).toEqual(['1.mp3', '2.mp3', '10.mp3'])
    expect(byId.get(preview.defaultCoverId!)!.name).toBe('cover.jpg')
    expect(preview.coverCandidates).toHaveLength(1)
    const status = (name: string) => preview.entries.find((e) => e.name === name)!
    expect(status('._1.mp3')).toMatchObject({ kind: 'junk', status: 'ignored' })
    expect(status('notes.txt').status).not.toBe('ok')
    expect(status('broken.mp3')).toMatchObject({ status: 'unsupported', eligible: false })
    expect(status('secret.mp3')).toMatchObject({ status: 'unsupported', eligible: false })
    expect(status('empty.mp3')).toMatchObject({ status: 'unsupported', eligible: false })
    expect(status('fake.png').reason).toBeTruthy()
    // Small tracks are probed whole, so their duration is known.
    expect(status('1.mp3').durationSeconds).toBe(1)
    // The app's own copy stays while the preview is open; probe scratch files are gone; the picked cache copy is released.
    expect(zipEntries(host)).toEqual([`zip-import/${preview.sessionId}/archive.zip`])
    expect(host.fs.cacheUris()).toEqual([])
  })

  it('a track over 4 MiB is probed by its first 4 MiB only, and reports no duration', async () => {
    host.fs.queuePick('big.zip', buildZip([{ name: 'big.mp3', data: audio(5 * 1024 * 1024), deflate: true }]))
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    expect(host.zipExtract.calls.at(-1)?.limit).toBe(4 * 1024 * 1024)
    expect(result.preview.entries[0]).toMatchObject({ status: 'ok', eligible: true })
    expect(result.preview.entries[0]!.durationSeconds).toBeUndefined()
  })

  it.each([
    ['path traversal', [{ name: '../x.mp3', data: audio(5) }], 'unsafe_path'],
    ['case duplicates', [{ name: 'A.mp3', data: audio(5) }, { name: 'a.mp3', data: audio(5) }], 'duplicate_path'],
    ['an empty archive', [], 'empty_zip'],
  ] as [string, FixtureEntry[], string][])('refuses %s with Desktop\'s code and leaves nothing behind', async (_name, entries, code) => {
    host.fs.queuePick('bad.zip', buildZip(entries))
    expect(await zip.pick()).toMatchObject({ ok: false, errorCode: code })
    await host.settle()
    expect(zipEntries(host)).toEqual([])
  })

  it('a file that is not a ZIP is invalid_zip', async () => {
    host.fs.queuePick('fake.zip', 'not a zip at all, just text that is long enough')
    expect(await zip.pick()).toMatchObject({ ok: false, errorCode: 'invalid_zip' })
  })

  it('a dismissed picker is cancelled; not enough space is insufficient_space', async () => {
    host.fs.queueCancelledPick()
    expect(await zip.pick()).toMatchObject({ ok: false, errorCode: 'cancelled' })
    host.fs.available = 100
    host.fs.queuePick('a.zip', buildZip(OK_ZIP))
    expect(await zip.pick()).toMatchObject({ ok: false, errorCode: 'insufficient_space' })
    expect(zipEntries(host)).toEqual([])
  })

  it('coverPreview: a data URL of a real image; a non-candidate is invalid_selection; an expired session is session_expired', async () => {
    host.fs.queuePick('b.zip', buildZip(OK_ZIP))
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    const { sessionId, defaultCoverId, trackOrder } = result.preview
    expect(await zip.coverPreview({ sessionId, entryId: defaultCoverId! })).toEqual({
      ok: true,
      dataUrl: `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`,
    })
    expect(await zip.coverPreview({ sessionId, entryId: trackOrder[0]! })).toMatchObject({ ok: false, errorCode: 'invalid_selection' })
    now += 31 * 60 * 1000
    expect(await zip.coverPreview({ sessionId, entryId: defaultCoverId! })).toMatchObject({ ok: false, errorCode: 'session_expired' })
    await host.settle()
    expect(zipEntries(host)).toEqual([])
  })

  it('confirm validates the selection against its own preview; the import stage is not there yet (US3)', async () => {
    host.fs.queuePick('c.zip', buildZip(OK_ZIP))
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    const { sessionId, trackOrder } = result.preview
    const broken = result.preview.entries.find((e) => e.name === 'broken.mp3')!.id
    expect(await zip.confirm({ sessionId, selection: { trackIds: [broken], coverId: null } })).toMatchObject({ ok: false, errorCode: 'invalid_selection' })
    expect(await zip.confirm({ sessionId, selection: { trackIds: trackOrder, coverId: null } })).toMatchObject({ ok: false, errorCode: 'import_not_available' })
    expect(await zip.confirm({ sessionId: 'nope', selection: { trackIds: trackOrder, coverId: null } })).toMatchObject({ ok: false, errorCode: 'session_expired' })
  })

  it('discard removes the archive copy; at most 4 sessions are kept', async () => {
    const ids: string[] = []
    for (let i = 0; i < 5; i++) {
      host.fs.queuePick(`${i}.zip`, buildZip([{ name: 'a.mp3', data: audio(10) }]))
      const r = await zip.pick()
      if (!r.ok) throw new Error(r.errorMessage)
      ids.push(r.preview.sessionId)
    }
    await host.settle()
    expect(zip.sessions.size).toBe(4)
    expect(zip.sessions.has(ids[0]!)).toBe(false)
    expect(await zip.discard(ids[4]!)).toEqual({ ok: true })
    await host.settle()
    expect(zipEntries(host).some((p) => p.includes(ids[4]!) || p.includes(ids[0]!))).toBe(false)
  })

  it('cancelInspect while tracks are probed ends as cancelled and removes the copy', async () => {
    host.fs.queuePick('d.zip', buildZip(OK_ZIP))
    host.zipExtract.beforeExtract = async () => {
      host.zipExtract.beforeExtract = null
      await zip.cancelInspect()
    }
    expect(await zip.pick()).toMatchObject({ ok: false, errorCode: 'cancelled' })
    await host.settle()
    expect(zipEntries(host)).toEqual([])
  })

  it('an entry whose data does not match its CRC-32 is unsupported (entry damaged), not a failed preview', async () => {
    const bytes = buildZip([{ name: 'ok.mp3', data: audio(50) }, { name: 'bad.mp3', data: audio(50) }])
    // Second local header starts after the first (30 + name + data); its data after its own header + name.
    const second = 30 + 'ok.mp3'.length + 50
    bytes[second + 30 + 'bad.mp3'.length + 10] ^= 0xff
    host.fs.queuePick('e.zip', bytes)
    const result = await zip.pick()
    if (!result.ok) throw new Error(result.errorMessage)
    expect(result.preview.entries.find((e) => e.name === 'bad.mp3')).toMatchObject({ status: 'unsupported', eligible: false })
    expect(result.preview.trackOrder).toHaveLength(1)
  })
})

describe('"Add file" with a ZIP (spec 026 T027)', () => {
  it('a ZIP picked alone is held for inspectPicked; with other files it is released and shown as kind zip', async () => {
    const host = await createFakeHost()
    const zip = createZipImportGroup(host.ctx)
    const importGroup = createImportGroup(host.ctx, zip)
    ;(host.fs as { pickDocuments?: () => Promise<unknown> }).pickDocuments = async () => {
      const docs = []
      for (;;) {
        const d = await host.fs.pickDocument()
        if (!d) break
        docs.push(d)
      }
      return docs.length ? docs : null
    }

    host.fs.queuePick('alone.zip', buildZip([{ name: 'a.mp3', data: audio(10) }]))
    const alone = await importGroup.pickFiles!()
    expect(alone).toMatchObject({ status: 'picked', items: [{ kind: 'zip', name: 'alone.zip' }] })
    const preview = await zip.inspectPicked()
    expect(preview).toMatchObject({ ok: true, preview: { archiveName: 'alone.zip' } })
    expect(await zip.inspectPicked()).toMatchObject({ ok: false, errorCode: 'unreadable' })

    host.fs.queuePick('mixed.zip', buildZip([{ name: 'a.mp3', data: audio(10) }]))
    host.fs.queuePick('book.epub', 'not really an epub')
    const mixed = await importGroup.pickFiles!()
    if (mixed.status !== 'picked') throw new Error('not picked')
    expect(mixed.items.map((i) => i.kind)).toEqual(['zip', 'book'])
    await host.settle()
    expect(await zip.inspectPicked()).toMatchObject({ ok: false, errorCode: 'unreadable' })
  })

  it('files.stage refuses a picked ZIP (it is never a book file)', async () => {
    const host = await createFakeHost()
    host.fs.queuePick('x.zip', new Uint8Array(deflateRawSync(Buffer.from('x'))))
    const picked = await host.ctx.client.call<{ pickId: string }>('files', 'pick', { extensions: ['zip'] })
    await expect(host.ctx.client.call('files', 'stage', { pickId: picked.pickId, stagingId: '11111111-1111-4111-8111-111111111111' })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    })
  })

  it('zip.readRange is bounded to 1 MiB and to the archive', async () => {
    const host = await createFakeHost()
    const zip = createZipImportGroup(host.ctx)
    host.fs.queuePick('r.zip', buildZip([{ name: 'a.mp3', data: audio(10) }]))
    const r = await zip.pick()
    if (!r.ok) throw new Error(r.errorMessage)
    const sessionId = r.preview.sessionId
    await expect(host.ctx.client.call('zip', 'readRange', { sessionId, offset: 0, length: 2 * 1024 * 1024 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(host.ctx.client.call('zip', 'readRange', { sessionId, offset: 1_000_000, length: 10 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(host.ctx.client.call('zip', 'readRange', { sessionId: '22222222-2222-4222-8222-222222222222', offset: 0, length: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
