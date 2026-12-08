/**
 * `txtCopies.*` (spec 020-9, `specs/020-phone-reader-tools/020-9-txt-edit/contracts/mobile-txt-edit.md` §1, research R1):
 * the edited copy of a TXT book, one UTF-8 file per committed revision —
 *
 *   books/{bookId}/edits/r{revision}.txt
 *
 * the phone's form of the computer's `{userData}/txt-edits/{bookId}/r{n}.txt`. It sits inside the book's folder, so
 * `files.removeBook` and the start-up `files.sweep` remove it with the book. The original `books/{bookId}/file` is
 * never opened for writing here.
 *
 * - `write` is atomic: `r{n}.txt.tmp` → move over `r{n}.txt`; any failure removes the temp file, and no other
 *   revision is ever touched. It answers the SHA-256 of the bytes written (stored as `txt_documents.content_sha256`).
 * - `read` answers the text and the SHA-256 of the bytes read, or null when the file does not exist.
 * - `prune` keeps one revision (or none) and removes the other `r*.txt` / `*.tmp` of that book.
 *
 * Every path is built here from a validated UUID and a positive integer: no argument is a path. The host imports no
 * core (OD-1); the size cap is the host's own. Plain TypeScript over `HostFs`: the vitest suite runs it on Node.
 */
import { isUuid } from './encoding'
import { bookDir, bookFile, isNoSpace, type HostFs } from './file-service'
import { HostServiceError } from './protocol'
import { argsObject } from './rpc'
import { Sha256 } from './sha256'

/**
 * Largest copy written or read, in bytes of UTF-8 (data-model.md "host copy cap"): the computer's longest committable
 * text (`TXT_EDIT_MAX_CHARS`, 400 000 UTF-16 units) is at most 1.2 MB of UTF-8, so 4 MiB never refuses a valid text.
 */
export const TXT_COPY_MAX_BYTES = 4 * 1024 * 1024

export type TxtCopiesFs = Pick<HostFs, 'fileSize' | 'list' | 'mkdirp' | 'remove' | 'move' | 'openWrite' | 'readRange'>

const editsDir = (bookId: string) => `${bookDir(bookId)}/edits`
const revisionFile = (bookId: string, revision: number) => `${editsDir(bookId)}/r${revision}.txt`
const REVISION_FILE = /^r(\d+)\.txt$/
const TEMP_FILE = /\.tmp$/

function requireBookId(value: unknown): string {
  if (!isUuid(value)) throw new HostServiceError('INVALID_ARGUMENT', 'bookId must be a UUID')
  return value.toLowerCase()
}

function requireRevision(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new HostServiceError('INVALID_ARGUMENT', `${name} must be a whole number ≥ 1`)
  }
  return value
}

const hashOf = (bytes: Uint8Array) => new Sha256().update(bytes).digestHex()

/** Strict UTF-8: decoding must not replace anything, so re-encoding gives the same bytes back. */
function decodeStrictUtf8(bytes: Uint8Array): string | null {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  const again = new TextEncoder().encode(text)
  if (again.length !== bytes.length) return null
  for (let i = 0; i < bytes.length; i++) if (again[i] !== bytes[i]) return null
  return text
}

export function createTxtCopiesService(fs: TxtCopiesFs) {
  return {
    async write(args: unknown): Promise<{ sha256: string; bytes: number }> {
      const a = argsObject(args)
      const bookId = requireBookId(a.bookId)
      const revision = requireRevision(a.revision, 'revision')
      if (typeof a.text !== 'string') throw new HostServiceError('INVALID_ARGUMENT', 'text must be a string')
      if (fs.fileSize(bookFile(bookId)) === undefined) throw new HostServiceError('NOT_FOUND', 'No book with this id')
      const bytes = new TextEncoder().encode(a.text)
      if (bytes.length > TXT_COPY_MAX_BYTES) throw new HostServiceError('TOO_LARGE', 'The text is too large to save')

      const target = revisionFile(bookId, revision)
      const temp = `${target}.tmp`
      try {
        fs.mkdirp(editsDir(bookId))
        const writer = fs.openWrite(temp)
        try {
          writer.write(bytes)
        } finally {
          writer.close()
        }
        fs.remove(target)
        await fs.move(temp, target)
      } catch (error) {
        try {
          fs.remove(temp)
        } catch {
          // Already gone, or the folder cannot be written: nothing more to clean.
        }
        if (isNoSpace(error)) throw new HostServiceError('NO_SPACE', 'There is not enough free space to save the changes')
        throw new HostServiceError('WRITE_FAILED', 'The changes could not be saved')
      }
      return { sha256: hashOf(bytes), bytes: bytes.length }
    },

    async read(args: unknown): Promise<{ text: string; sha256: string } | null> {
      const a = argsObject(args)
      const bookId = requireBookId(a.bookId)
      const revision = requireRevision(a.revision, 'revision')
      const path = revisionFile(bookId, revision)
      const size = fs.fileSize(path)
      if (size === undefined) return null
      if (size > TXT_COPY_MAX_BYTES) throw new HostServiceError('READ_FAILED', 'The edited copy is larger than any saved text')
      let bytes: Uint8Array
      try {
        bytes = size === 0 ? new Uint8Array(0) : fs.readRange(path, 0, size)
      } catch {
        throw new HostServiceError('READ_FAILED', 'The edited copy could not be read')
      }
      const text = decodeStrictUtf8(bytes)
      if (text === null) throw new HostServiceError('READ_FAILED', 'The edited copy is not valid UTF-8')
      return { text, sha256: hashOf(bytes) }
    },

    async prune(args: unknown): Promise<{ removed: number }> {
      const a = argsObject(args)
      const bookId = requireBookId(a.bookId)
      const keep = a.keep === null ? null : requireRevision(a.keep, 'keep')
      const dir = editsDir(bookId)
      const kept = keep === null ? null : `r${keep}.txt`
      let removed = 0
      for (const name of fs.list(dir)) {
        if (name === kept) continue
        if (!REVISION_FILE.test(name) && !TEMP_FILE.test(name)) continue
        fs.remove(`${dir}/${name}`)
        removed++
      }
      return { removed }
    },
  }
}
