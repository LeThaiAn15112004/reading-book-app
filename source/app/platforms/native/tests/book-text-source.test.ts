/**
 * The phone indexer's text source (spec 020-5, T023): TXT read by 1 MB ranges gives the parts the computer plans on
 * the whole text (R13), whatever falls on a range boundary (`\r\n`, a multi-byte character); Markdown as the computer.
 */
import { PART_MAX_CHARS, planParts, plainTextParagraphs } from '@core'
import { describe, expect, it } from 'vitest'
import { mdVisibleParagraphs } from '@app/components/reader/renderers/md/mdVisibleText'
import {
  TEXT_RANGE_BYTES,
  decodeRanges,
  detectTxtEncoding,
  openBookTextSource,
  type BookTextPart,
  type RangeReader,
} from '../indexing/book-text-source'
import { openMobileBookTextSource } from '../bridge/book-index'
import { createFakeHost } from './fake-host'

function reader(bytes: Uint8Array): RangeReader & { reads: number[] } {
  const reads: number[] = []
  return {
    size: bytes.length,
    reads,
    async read(offset, length) {
      reads.push(length)
      return bytes.slice(offset, offset + length)
    },
  }
}

async function collect(parts: AsyncGenerator<BookTextPart>): Promise<BookTextPart[]> {
  const out: BookTextPart[] = []
  for await (const part of parts) out.push(part)
  return out
}

/** A UTF-8 text over 2 MB with CRLF line breaks, blank lines, and Vietnamese letters across every range boundary. */
function bigText(): string {
  const lines: string[] = []
  let size = 0
  for (let i = 0; size < 2.3 * TEXT_RANGE_BYTES; i++) {
    const line = i % 7 === 6 ? '' : `Dòng ${i}: học sinh đi học, tiếng Việt có dấu ở mọi chỗ.`
    lines.push(line)
    size += line.length * 1.3 + 2
  }
  return '﻿' + lines.join('\r\n')
}

describe('book text source (phone)', () => {
  it('TXT: the parts the computer plans on the whole normalised text, read by 1 MB ranges', async () => {
    const raw = bigText()
    const bytes = new TextEncoder().encode(raw)
    // Put a "\r" exactly at the end of the first range, so its "\n" starts the second.
    const crAt = bytes.indexOf(0x0d, TEXT_RANGE_BYTES - 200)
    const shifted = new Uint8Array(bytes.length + (TEXT_RANGE_BYTES - 1 - crAt))
    shifted.set(bytes.subarray(0, 3), 0) // BOM
    shifted.fill(0x41, 3, 3 + (TEXT_RANGE_BYTES - 1 - crAt)) // 'A's push the text forward
    shifted.set(bytes.subarray(3), 3 + (TEXT_RANGE_BYTES - 1 - crAt))
    expect(shifted[TEXT_RANGE_BYTES - 1]).toBe(0x0d)
    expect(shifted[TEXT_RANGE_BYTES]).toBe(0x0a)

    const range = reader(shifted)
    const source = (await openBookTextSource('txt', { range }))!
    const parts = await collect(source.parts(0))

    const whole = new TextDecoder('utf-8').decode(shifted).replace(/\r\n?/g, '\n')
    const expected = planParts(plainTextParagraphs(whole))
    expect(parts.map((p) => p.part)).toEqual(expected.map((p) => p.partIndex))
    expect(parts.map((p) => p.paragraphs)).toEqual(expected.map((p) => p.paragraphs))
    expect(source.partsTotal()).toBe(expected.length)
    expect(expected.length).toBeGreaterThan(1)
    expect(Math.max(...range.reads)).toBeLessThanOrEqual(TEXT_RANGE_BYTES)
  })

  it('TXT: resuming at a part yields only the parts from there, numbered as before', async () => {
    const bytes = new TextEncoder().encode('x'.repeat(PART_MAX_CHARS - 10) + '\n\n' + 'y'.repeat(50) + '\n\n' + 'z'.repeat(PART_MAX_CHARS))
    const source = (await openBookTextSource('txt', { range: reader(bytes) }))!
    const all = await collect(source.parts(0))
    const later = await collect(source.parts(1))
    expect(all.length).toBeGreaterThan(1)
    expect(later).toEqual(all.slice(1))
  })

  it('TXT encoding: BOM, UTF-16 by shape, UTF-8 cut inside a character, else Windows-1252', () => {
    expect(detectTxtEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]), true)).toEqual({ encoding: 'utf-8', skip: 3 })
    expect(detectTxtEncoding(new Uint8Array([0xff, 0xfe, 0x41, 0]), true)).toEqual({ encoding: 'utf-16le', skip: 2 })
    const utf16 = new Uint8Array(64)
    for (let i = 0; i < 64; i += 2) utf16[i] = 0x41
    expect(detectTxtEncoding(utf16, true).encoding).toBe('utf-16le')
    const cut = new TextEncoder().encode('học').subarray(0, 3) // "h" + the first two bytes of "ọ"
    expect(detectTxtEncoding(cut, false).encoding).toBe('utf-8')
    expect(detectTxtEncoding(cut, true).encoding).toBe('windows-1252')
    expect(detectTxtEncoding(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), true).encoding).toBe('windows-1252')
  })

  it('decodeRanges joins a \\r\\n split across two ranges and drops a leading BOM', async () => {
    const bytes = new TextEncoder().encode('﻿a\r\nb\rc\r\n')
    let text = ''
    for await (const piece of decodeRanges(reader(bytes), 0, 'utf-8', { rangeBytes: 5 })) text += piece
    expect(text).toBe('a\nb\nc\n')
  })

  it('Markdown: the visible text the computer indexes, in its parts', async () => {
    const md = '# Title\n\nSome *text* with a [link](https://x.y).\n\n## Two\n\n- item one\n- item two\n'
    const source = (await openBookTextSource('md', { range: reader(new TextEncoder().encode(md)) }))!
    const parts = await collect(source.parts(0))
    const expected = planParts(mdVisibleParagraphs(md))
    expect(parts.map((p) => p.paragraphs)).toEqual(expected.map((p) => p.paragraphs))
    expect(parts.map((p) => p.chapterIndex)).toEqual([1, 2])
  })

  it('a format without extractor has no source', async () => {
    expect(await openBookTextSource('docx', { range: reader(new Uint8Array(1)) })).toBeNull()
  })
})

/** Spec 020-9 (T025): an edited TXT is indexed from the text the reader shows. */
describe('book text source of an edited TXT (phone)', () => {
  async function indexedText(host: Awaited<ReturnType<typeof createFakeHost>>, bookId: string): Promise<string> {
    const source = (await openMobileBookTextSource(host.ctx, bookId, 'txt'))!
    return JSON.stringify(await collect(source.parts(0)))
  }

  it('from the copy when the book has a row and the copy is intact; else from the original', async () => {
    const host = await createFakeHost()
    try {
      host.fs.queuePick('Story.txt', 'The original words.')
      const bookId = (await host.api.import.fromFile()).bookId!
      expect(await indexedText(host, bookId)).toContain('The original words.')

      await host.api.txt.open(bookId)
      expect(await host.api.txt.commit({ bookId, baseRevision: 0, text: 'The edited words.', upserts: [], deletedIds: [] })).toEqual({ ok: true, revision: 1 })
      const edited = await indexedText(host, bookId)
      expect(edited).toContain('The edited words.')
      expect(edited).not.toContain('original')

      // A copy that fails its hash: back to the original, as txt.open does.
      host.fs.writeFile(`books/${bookId}/edits/r1.txt`, new TextEncoder().encode('Tampered words.'))
      const fallback = await indexedText(host, bookId)
      expect(fallback).toContain('The original words.')
      expect(fallback).not.toContain('Tampered')
    } finally {
      host.sql.db.close()
    }
  })
})
