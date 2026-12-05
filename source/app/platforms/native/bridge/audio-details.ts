/**
 * Spec 022 (research R2): an audio file's details read in the WebView with `music-metadata` — the parser Desktop uses —
 * over a random-access tokenizer backed by ranged reads of the book's copy (local server `Range`, or `files.readChunk` in
 * Expo Go). Only the bytes the parser asks for are fetched: the ID3 header at the start of an MP3, the `moov` box of an M4B
 * wherever it is; never the whole file.
 *
 * The tokenizer is our own small subclass of `strtok3`'s `AbstractTokenizer` (the tokenizer library `music-metadata` is
 * built on, already installed with it) instead of `@tokenizer/range` (T005: no new dependency needed). Reads go through a
 * read-ahead window so the parser's many small token reads do not each become a request.
 *
 * The format is never decided here: the caller checks `{ container, codec }` against core `decideAudioFormat`.
 */
import { parseFromTokenizer } from 'music-metadata'
import { AbstractTokenizer, EndOfStreamError, type IRandomAccessFileInfo, type IReadChunkOptions } from 'strtok3'
import type { BridgeContext } from './context'

/** Read-ahead per request: small enough that an M4B's `mdat` is skipped, large enough that an ID3 tag is ~1 request. */
export const AUDIO_READ_AHEAD_BYTES = 256 * 1024
/** One request never asks for more than this (an embedded cover is usually well below). */
const MAX_REQUEST_BYTES = 8 * 1024 * 1024

type RangeReader = Pick<BridgeContext['content'], 'readRange'>

/** A random-access tokenizer over `readRange(bookId, offset, length)`. */
export class RangedTokenizer extends AbstractTokenizer {
  readonly fileInfo: IRandomAccessFileInfo
  private window: { offset: number; data: Uint8Array } | null = null
  private readonly signal: AbortSignal | undefined

  constructor(
    private readonly reader: RangeReader,
    private readonly bookId: string,
    size: number,
    options: { signal?: AbortSignal } = {},
  ) {
    super(options.signal ? { abortSignal: options.signal } : undefined)
    this.signal = options.signal
    this.fileInfo = { size }
  }

  supportsRandomAccess(): boolean {
    return true
  }

  setPosition(position: number): void {
    this.validateLength(position, 'position')
    this.position = position
  }

  async readBuffer(buffer: Uint8Array, options?: IReadChunkOptions): Promise<number> {
    const normalized = this.normalizeOptions(buffer, options)
    const read = await this.peekBuffer(buffer, normalized)
    this.position = normalized.position + read
    return read
  }

  async peekBuffer(buffer: Uint8Array, options?: IReadChunkOptions): Promise<number> {
    const { position, length, mayBeLess } = this.normalizeOptions(buffer, options)
    const available = Math.max(0, Math.min(length, this.fileInfo.size - position))
    if (available < length && !mayBeLess) throw new EndOfStreamError()
    let done = 0
    while (done < available) {
      const at = position + done
      const w = this.window
      if (w && at >= w.offset && at < w.offset + w.data.length) {
        const take = Math.min(available - done, w.offset + w.data.length - at)
        buffer.set(w.data.subarray(at - w.offset, at - w.offset + take), done)
        done += take
        continue
      }
      const want = Math.min(this.fileInfo.size - at, Math.min(MAX_REQUEST_BYTES, Math.max(AUDIO_READ_AHEAD_BYTES, available - done)))
      this.signal?.throwIfAborted()
      const { data } = await this.reader.readRange(this.bookId, at, want)
      this.window = { offset: at, data }
    }
    return done
  }
}

export interface AudioDetails {
  /** What the parser reports; the caller decides the format with core `decideAudioFormat`. */
  container: string | null
  codec: string | null
  title?: string
  artists: string[]
  album?: string
  genres: string[]
  picture?: { format: string; data: Uint8Array }
  /** `music-metadata` `format.chapters` (unvalidated; map with core `mapParsedChapters`). */
  rawChapters: { id?: string; title?: string; start: number; end?: number; timeScale?: number }[]
}

/** The size of the book's copy (a 1-byte range answers it). */
async function sizeOf(reader: RangeReader, bookId: string): Promise<number> {
  return (await reader.readRange(bookId, 0, 1)).sizeBytes
}

/**
 * Title, artists, album, genres (≤ 8), embedded picture, container / codec and chapters, with the same choices as
 * Desktop's importer (`audio.adapter.ts`): artists from `artists` else `artist`, trimmed; `duration: false`.
 * Throws when the parser cannot read the file at all (the caller reports it as not readable).
 */
export async function readAudioDetails(
  ctx: { content: RangeReader },
  bookId: string,
  options: { signal?: AbortSignal; includeChapters?: boolean; skipCovers?: boolean } = {},
): Promise<AudioDetails> {
  const size = await sizeOf(ctx.content, bookId)
  const tokenizer = new RangedTokenizer(ctx.content, bookId, size, { signal: options.signal })
  try {
    const parsed = await parseFromTokenizer(tokenizer, {
      duration: false,
      includeChapters: options.includeChapters ?? true,
      skipCovers: options.skipCovers ?? false,
    })
    const { common, format } = parsed
    const artists = (common.artists?.length ? common.artists : common.artist ? [common.artist] : []).map((a) => a.trim()).filter(Boolean)
    const picture = common.picture?.[0]
    return {
      container: format.container ?? null,
      codec: format.codec ?? null,
      ...(common.title ? { title: common.title } : {}),
      artists,
      ...(common.album ? { album: common.album } : {}),
      genres: (common.genre ?? []).slice(0, 8),
      ...(picture ? { picture: { format: picture.format, data: picture.data } } : {}),
      rawChapters: (format.chapters ?? []) as AudioDetails['rawChapters'],
    }
  } finally {
    await tokenizer.close().catch(() => undefined)
  }
}
