/**
 * Host service `txtCopies.*` (spec 020-9, `specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md` §1):
 * the edited copy of a TXT book, `books/{bookId}/edits/r{revision}.txt`, written atomically and hashed. Paths are the
 * host's own; the original `books/{bookId}/file` is never written.
 */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { HostServiceError } from '../host/protocol'
import { TXT_COPY_MAX_BYTES, createTxtCopiesService } from '../host/txt-copies-service'
import { MemoryFs, testUuid } from './fake-host'

const ORIGINAL = new TextEncoder().encode('Original text\n')
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const utf8 = (text: string) => new TextEncoder().encode(text)

let fs: MemoryFs
let service: ReturnType<typeof createTxtCopiesService>
let bookId: string
const copy = (revision: number, id = bookId) => `books/${id}/edits/r${revision}.txt`

async function code(run: () => unknown): Promise<string> {
  try {
    await run()
  } catch (error) {
    return error instanceof HostServiceError ? error.code : `unexpected: ${String(error)}`
  }
  return 'accepted'
}

beforeEach(() => {
  fs = new MemoryFs()
  service = createTxtCopiesService(fs)
  bookId = testUuid()
  fs.writeFile(`books/${bookId}/file`, ORIGINAL)
})

const originalUntouched = () => expect(fs.files.get(`books/${bookId}/file`)).toEqual(ORIGINAL)

describe('txtCopies: arguments', () => {
  it('refuses anything that is not a UUID book id, a safe revision ≥ 1 or a string text (no argument is a path)', async () => {
    for (const bad of ['../readmate.db', '..', '', 'books/x', `${testUuid()}/..`, 42, null, undefined]) {
      expect(await code(() => service.write({ bookId: bad, revision: 1, text: 'x' })), String(bad)).toBe('INVALID_ARGUMENT')
      expect(await code(() => service.read({ bookId: bad, revision: 1 })), String(bad)).toBe('INVALID_ARGUMENT')
      expect(await code(() => service.prune({ bookId: bad, keep: 1 })), String(bad)).toBe('INVALID_ARGUMENT')
    }
    for (const revision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1', null, NaN]) {
      expect(await code(() => service.write({ bookId, revision, text: 'x' })), String(revision)).toBe('INVALID_ARGUMENT')
      expect(await code(() => service.read({ bookId, revision })), String(revision)).toBe('INVALID_ARGUMENT')
    }
    for (const keep of [0, -2, 2.5, '3', undefined]) {
      expect(await code(() => service.prune({ bookId, keep })), String(keep)).toBe('INVALID_ARGUMENT')
    }
    for (const text of [undefined, null, 5, { text: 'x' }]) {
      expect(await code(() => service.write({ bookId, revision: 1, text })), String(text)).toBe('INVALID_ARGUMENT')
    }
    expect(await code(() => service.write({ bookId, revision: 1, text: 'x', path: '/etc/passwd' }))).toBe('accepted')
    expect(fs.paths()).toEqual([copy(1), `books/${bookId}/file`])
    originalUntouched()
  })
})

describe('txtCopies.write', () => {
  it('writes books/{id}/edits/r{n}.txt and answers its SHA-256 and byte count; no temp file is left', async () => {
    const text = 'Đã sửa: dòng một\ndòng hai\n'
    const result = await service.write({ bookId, revision: 1, text })
    expect(result).toEqual({ sha256: sha(utf8(text)), bytes: utf8(text).length })
    expect(fs.files.get(copy(1))).toEqual(utf8(text))
    expect(fs.paths().filter((p) => p.endsWith('.tmp'))).toEqual([])
    originalUntouched()
  })

  it('writes an empty text', async () => {
    expect(await service.write({ bookId, revision: 2, text: '' })).toEqual({ sha256: sha(new Uint8Array(0)), bytes: 0 })
    expect(fs.files.get(copy(2))).toEqual(new Uint8Array(0))
  })

  it('accepts an upper-case UUID and writes under its lower-case form', async () => {
    await service.write({ bookId: bookId.toUpperCase(), revision: 1, text: 'x' })
    expect(fs.files.has(copy(1))).toBe(true)
  })

  it('replaces a stray file of the same revision', async () => {
    fs.writeFile(copy(3), utf8('stray'))
    await service.write({ bookId, revision: 3, text: 'fresh' })
    expect(fs.files.get(copy(3))).toEqual(utf8('fresh'))
  })

  it('answers NOT_FOUND when the book has no file', async () => {
    expect(await code(() => service.write({ bookId: testUuid(), revision: 1, text: 'x' }))).toBe('NOT_FOUND')
  })

  it(`refuses more than ${TXT_COPY_MAX_BYTES} bytes of UTF-8 with TOO_LARGE and writes nothing`, async () => {
    expect(TXT_COPY_MAX_BYTES).toBe(4 * 1024 * 1024)
    // 'ă' is 2 bytes of UTF-8: half the cap in characters, one byte over it in bytes.
    const text = 'ă'.repeat(TXT_COPY_MAX_BYTES / 2) + 'x'
    expect(await code(() => service.write({ bookId, revision: 1, text }))).toBe('TOO_LARGE')
    expect(fs.paths()).toEqual([`books/${bookId}/file`])
  })

  it('on a write failure leaves no r{n}.txt and no temp file, and never touches another revision', async () => {
    fs.writeFile(copy(1), utf8('revision one'))
    fs.failWriteAt = { count: 1, message: 'EIO: i/o error' }
    expect(await code(() => service.write({ bookId, revision: 2, text: 'two' }))).toBe('WRITE_FAILED')
    expect(fs.paths()).toEqual([copy(1), `books/${bookId}/file`])
    expect(fs.files.get(copy(1))).toEqual(utf8('revision one'))
    originalUntouched()
  })

  it('answers NO_SPACE when the device is full, leaving nothing behind', async () => {
    fs.failWriteAt = { count: 1, message: 'ENOSPC: no space left on device' }
    expect(await code(() => service.write({ bookId, revision: 1, text: 'x' }))).toBe('NO_SPACE')
    expect(fs.paths()).toEqual([`books/${bookId}/file`])
  })

  it('on a move failure leaves no r{n}.txt and no temp file', async () => {
    fs.failMove = true
    expect(await code(() => service.write({ bookId, revision: 1, text: 'x' }))).toBe('WRITE_FAILED')
    expect(fs.paths()).toEqual([`books/${bookId}/file`])
  })
})

describe('txtCopies.read', () => {
  it('returns the text and the SHA-256 of the bytes read', async () => {
    const text = 'Tiếng Việt\nline two'
    await service.write({ bookId, revision: 4, text })
    expect(await service.read({ bookId, revision: 4 })).toEqual({ text, sha256: sha(utf8(text)) })
  })

  it('returns null when the revision file does not exist', async () => {
    expect(await service.read({ bookId, revision: 9 })).toBeNull()
  })

  it('answers READ_FAILED for a file that is not valid UTF-8', async () => {
    fs.writeFile(copy(1), new Uint8Array([0x61, 0xff, 0xfe, 0x62]))
    expect(await code(() => service.read({ bookId, revision: 1 }))).toBe('READ_FAILED')
  })

  it('reads an empty copy', async () => {
    fs.writeFile(copy(1), new Uint8Array(0))
    expect(await service.read({ bookId, revision: 1 })).toEqual({ text: '', sha256: sha(new Uint8Array(0)) })
  })
})

describe('txtCopies.prune', () => {
  it('keeps only r{keep}.txt; removes other revisions and temp files', async () => {
    for (const n of [1, 2, 3]) fs.writeFile(copy(n), utf8(`r${n}`))
    fs.writeFile(`books/${bookId}/edits/r4.txt.tmp`, utf8('partial'))
    expect(await service.prune({ bookId, keep: 3 })).toEqual({ removed: 3 })
    expect(fs.paths()).toEqual([copy(3), `books/${bookId}/file`])
    originalUntouched()
  })

  it('keep: null removes every revision', async () => {
    for (const n of [1, 2]) fs.writeFile(copy(n), utf8(`r${n}`))
    expect(await service.prune({ bookId, keep: null })).toEqual({ removed: 2 })
    expect(fs.paths()).toEqual([`books/${bookId}/file`])
  })

  it('removes nothing else in the folder, and nothing of another book', async () => {
    const other = testUuid()
    fs.writeFile(`books/${other}/edits/r1.txt`, utf8('other'))
    fs.writeFile(`books/${bookId}/edits/notes.json`, utf8('{}'))
    expect(await service.prune({ bookId, keep: null })).toEqual({ removed: 0 })
    expect(fs.paths()).toEqual([`books/${bookId}/edits/notes.json`, `books/${bookId}/file`, `books/${other}/edits/r1.txt`])
  })

  it('answers removed: 0 when the book has no edits folder', async () => {
    expect(await service.prune({ bookId, keep: 1 })).toEqual({ removed: 0 })
  })
})
