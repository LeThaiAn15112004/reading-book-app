/**
 * The phone indexer's text source (spec 020-5, T023; research R5, R8, R9): one book's parts, in order, read by ranges
 * so the whole file is never held.
 *
 * - **EPUB**: the core ranged ZIP reader (one entry inflated at a time), the reading order of core `epubReadingOrder`,
 *   `htmlToLangParagraphs`; the book language from `dc:language`.
 * - **PDF**: pdf.js (the WebView's legacy build) over a `PDFDataRangeTransport` (`disableAutoFetch`); one page per
 *   part, core `pdfPageText`, `page.cleanup()` after each page and the document reopened every 50 pages; the book
 *   language from the catalog `/Lang`; a page of more than 2 000 000 characters is `tooLarge`.
 * - **TXT**: the encoding decided on the first 64 KB the way the reader's decoder decides it, then
 *   `TextDecoder(…, { stream: true })` over 1 MB ranges with the reader's BOM / `\r\n` normalisation (a trailing `\r`
 *   carried to the next range); paragraphs by core `createPlainTextSplitter` — the computer's rule.
 * - **Markdown**: `mdVisibleParagraphs` on the decoded source (as the computer).
 *
 * Parts are numbered as the computer numbers them (core `createPartPlanner` = `planParts` fed one paragraph at a
 * time), except PDF where a part is one page (R9). Parts before `fromPart` are read but not yielded (the numbering
 * needs them); a PDF starts straight at its page.
 */
import {
  BOOK_INDEX_MAX_ATTEMPTS,
  PART_MAX_CHARS,
  createBlankLineDetector,
  createPartPlanner,
  createPlainTextSplitter,
  detectTxtBom,
  epubReadingOrder,
  htmlToLangParagraphs,
  pdfPageText,
  planParts,
  readEpubPackage,
  type ArchiveReader,
  type PdfTextItemLike,
  type TextParagraph,
  type TextPart,
} from '@core'
import { mdVisibleParagraphs } from '@app/components/reader/renderers/md/mdVisibleText'
import { guessUtf16 } from '../bridge/txt'

/** A PDF page with more extracted text than this is not indexed (R9). */
export const PDF_PAGE_MAX_CHARS = 2_000_000
/** pdf.js caches fonts and objects per document: it is destroyed and reopened every this many pages (R9). */
export const PDF_REOPEN_EVERY_PAGES = 50
/** TXT / Markdown are decoded this many bytes at a time. */
export const TEXT_RANGE_BYTES = 1024 * 1024
/** The TXT encoding is decided on this many leading bytes. */
export const TXT_SNIFF_BYTES = 64 * 1024
const PDF_INITIAL_BYTES = 64 * 1024

export interface BookTextPart {
  part: number
  chapterIndex: number
  /** Empty for a page / section without text (the part is still done, with no chunk). */
  paragraphs: TextParagraph[]
  /** Over `PDF_PAGE_MAX_CHARS`: skipped at once (`too_large`). */
  tooLarge?: boolean
  /** Set when the source began the part itself (`hooks.begin`, PDF), before extracting it. */
  attempts?: number
}

export interface PartHooks {
  /**
   * Raise the attempt counter of `part` before extracting it (PDF: a page can be what kills the WebView). Returns the
   * stored count; at `BOOK_INDEX_MAX_ATTEMPTS` the page is not extracted and comes back with `attempts` only.
   */
  begin?(part: number): Promise<number>
}

export interface BookTextSource {
  /** The book's language (EPUB `dc:language`, PDF `/Lang`), known once the source is open. */
  readonly bookLang?: string
  /** The number of parts as far as it is known now (exact once `parts` is exhausted); null when unknown. */
  partsTotal(): number | null
  parts(fromPart: number, hooks?: PartHooks): AsyncGenerator<BookTextPart>
  close(): Promise<void>
}

/** The book's bytes by range (the local server / `files.readChunk`). */
export interface RangeReader {
  size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

export interface PdfjsLike {
  getDocument(params: Record<string, unknown>): { promise: Promise<PdfDocumentLike>; destroy(): Promise<void> }
  PDFDataRangeTransport: new (length: number, initialData: Uint8Array) => {
    requestDataRange(begin: number, end: number): void
    onDataRange(begin: number, chunk: Uint8Array): void
    abort(): void
  }
}

interface PdfDocumentLike {
  numPages: number
  getMetadata(): Promise<{ info?: unknown }>
  getPage(pageNumber: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; cleanup(): void }>
}

export interface BookTextIo {
  range: RangeReader
  /** EPUB only: the ranged ZIP reader over `range`. */
  openArchive?(): Promise<ArchiveReader>
  /** PDF only: pdf.js with its worker set up. */
  loadPdfjs?(): Promise<PdfjsLike>
}

export const INDEXABLE_FORMATS: ReadonlySet<string> = new Set(['epub', 'pdf', 'txt', 'md'])

/** The source for a book, or `null` when its format has no extractor (`unsupported`). */
export async function openBookTextSource(format: string, io: BookTextIo): Promise<BookTextSource | null> {
  switch (format) {
    case 'epub':
      if (!io.openArchive) throw new Error('EPUB source needs openArchive')
      return openEpubSource(await io.openArchive())
    case 'pdf':
      if (!io.loadPdfjs) throw new Error('PDF source needs loadPdfjs')
      return openPdfSource(io.range, await io.loadPdfjs())
    case 'txt':
      return openTxtSource(io.range)
    case 'md':
      return openMdSource(io.range)
    default:
      return null
  }
}

// ─── EPUB ──────────────────────────────────────────────────────────────────────────────────────────────────────────

async function openEpubSource(archive: ArchiveReader): Promise<BookTextSource> {
  const pkg = await readEpubPackage(archive)
  const bookLang = pkg.language || undefined
  const order = epubReadingOrder(pkg)
  let total: number | null = order.length
  return {
    bookLang,
    partsTotal: () => total,
    async *parts(fromPart) {
      const planner = createPartPlanner()
      for (let i = 0; i < order.length; i++) {
        const item = order[i]!
        const html = await archive.readText(item.path)
        const closed: TextPart[] = []
        if (html !== null) {
          let offset = 0
          for (const paragraph of htmlToLangParagraphs(html, bookLang)) {
            const out: TextParagraph = { chapterIndex: item.spineIndex, offset, text: paragraph.text }
            if (paragraph.langs.length > 0) out.langs = paragraph.langs
            closed.push(...planner.push(out))
            offset += paragraph.text.length + 2 // paragraphs are joined by a blank line in the chapter text
          }
        }
        // A chapter change always closes a part, so the chapter's last part is final here.
        closed.push(...planner.finish())
        total = planner.partsOpened + (order.length - i - 1)
        for (const part of closed) {
          if (part.partIndex >= fromPart) yield { part: part.partIndex, chapterIndex: part.chapterIndex, paragraphs: part.paragraphs }
        }
      }
      total = planner.partsOpened
    },
    async close() {
      await archive.close?.()
    },
  }
}

// ─── PDF ───────────────────────────────────────────────────────────────────────────────────────────────────────────

async function openPdfDocument(range: RangeReader, pdfjs: PdfjsLike) {
  const initial = await range.read(0, Math.min(range.size, PDF_INITIAL_BYTES))
  const transport = new pdfjs.PDFDataRangeTransport(range.size, initial)
  transport.requestDataRange = (begin: number, end: number) => {
    void range.read(begin, Math.min(end, range.size) - begin).then(
      (chunk) => transport.onDataRange(begin, chunk),
      () => transport.abort(),
    )
  }
  const task = pdfjs.getDocument({
    range: transport,
    length: range.size,
    disableAutoFetch: true,
    disableStream: true,
    verbosity: 0,
    isEvalSupported: false,
    disableFontFace: true,
  })
  return { task, doc: await task.promise }
}

async function openPdfSource(range: RangeReader, pdfjs: PdfjsLike): Promise<BookTextSource> {
  let opened = await openPdfDocument(range, pdfjs)
  const info = (await opened.doc.getMetadata().catch(() => null))?.info as { Language?: unknown } | undefined
  const bookLang = typeof info?.Language === 'string' && info.Language.trim() ? info.Language.trim() : undefined
  const numPages = opened.doc.numPages
  let closed = false
  return {
    bookLang,
    partsTotal: () => numPages,
    async *parts(fromPart, hooks) {
      for (let page = Math.max(0, fromPart); page < numPages; page++) {
        if (page > fromPart && (page - fromPart) % PDF_REOPEN_EVERY_PAGES === 0) {
          await opened.task.destroy()
          opened = await openPdfDocument(range, pdfjs)
        }
        const attempts = hooks?.begin ? await hooks.begin(page) : undefined
        if (attempts !== undefined && attempts >= BOOK_INDEX_MAX_ATTEMPTS) {
          yield { part: page, chapterIndex: page, paragraphs: [], attempts }
          continue
        }
        const pdfPage = await opened.doc.getPage(page + 1)
        let text: string
        try {
          const content = await pdfPage.getTextContent()
          text = pdfPageText(content.items as PdfTextItemLike[])
        } finally {
          pdfPage.cleanup()
        }
        const base = attempts === undefined ? { part: page, chapterIndex: page } : { part: page, chapterIndex: page, attempts }
        if (text.length > PDF_PAGE_MAX_CHARS) {
          yield { ...base, paragraphs: [], tooLarge: true }
          continue
        }
        yield { ...base, paragraphs: text.trim() ? [{ chapterIndex: page, offset: 0, text, partIndex: page }] : [] }
      }
    },
    async close() {
      if (closed) return
      closed = true
      await opened.task.destroy()
    },
  }
}

// ─── TXT / Markdown ────────────────────────────────────────────────────────────────────────────────────────────────

/** The reader's decision (`decodeTxtBytes`), made on the leading bytes: BOM, UTF-16 by shape, strict UTF-8, else 1252. */
export function detectTxtEncoding(head: Uint8Array, whole: boolean): { encoding: string; skip: number } {
  const bom = detectTxtBom(head)
  if (bom) return { encoding: bom.encoding, skip: bom.length }
  const utf16 = guessUtf16(head)
  if (utf16) return { encoding: utf16, skip: 0 }
  try {
    // `stream` leaves a sequence cut by the end of the sample pending instead of calling it invalid.
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: !whole })
    return { encoding: 'utf-8', skip: 0 }
  } catch {
    return { encoding: 'windows-1252', skip: 0 }
  }
}

/**
 * The text from `start`, decoded range by range and normalised like the reader's text (`normalizeTxtText`): a leading
 * BOM character dropped, `\r\n` / `\r` → `\n` (a `\r` ending one range waits for the next).
 */
export async function* decodeRanges(
  range: RangeReader,
  start: number,
  encoding: string,
  options: { normalise?: boolean; ignoreBOM?: boolean; rangeBytes?: number } = {},
): AsyncGenerator<string> {
  const normalise = options.normalise ?? true
  const step = options.rangeBytes ?? TEXT_RANGE_BYTES
  const decoder = new TextDecoder(encoding, { ignoreBOM: options.ignoreBOM ?? false })
  let carryCr = false
  let first = true
  const emit = (raw: string, last: boolean): string => {
    let text = raw
    if (first && text.length > 0) {
      first = false
      if (normalise && text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    }
    if (!normalise) return text
    if (carryCr) text = '\r' + text
    carryCr = !last && text.endsWith('\r')
    if (carryCr) text = text.slice(0, -1)
    return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
  }
  for (let offset = start; offset < range.size; offset += step) {
    const length = Math.min(step, range.size - offset)
    const bytes = await range.read(offset, length)
    const text = emit(decoder.decode(bytes, { stream: true }), false)
    if (text) yield text
  }
  const tail = emit(decoder.decode(), true)
  if (tail) yield tail
}

async function openTxtSource(range: RangeReader): Promise<BookTextSource> {
  const head = await range.read(0, Math.min(range.size, TXT_SNIFF_BYTES))
  const { encoding, skip } = detectTxtEncoding(head, range.size <= TXT_SNIFF_BYTES)
  let total: number | null = Math.max(1, Math.ceil(range.size / PART_MAX_CHARS))
  return {
    partsTotal: () => total,
    async *parts(fromPart) {
      // Pass 1: is there a blank line anywhere (the computer decides on the whole text)? Stops at the first one.
      const detector = createBlankLineDetector()
      for await (const text of decodeRanges(range, skip, encoding)) if (detector.push(text)) break
      // Pass 2: paragraphs → parts.
      const splitter = createPlainTextSplitter(detector.found ? 'blank' : 'line')
      const planner = createPartPlanner()
      const ready = (paragraphs: TextParagraph[], final: boolean): TextPart[] => {
        const closed: TextPart[] = []
        for (const paragraph of paragraphs) closed.push(...planner.push(paragraph))
        if (final) closed.push(...planner.finish())
        total = final ? planner.partsOpened : Math.max(total ?? 0, planner.partsOpened)
        return closed.filter((p) => p.partIndex >= fromPart)
      }
      for await (const text of decodeRanges(range, skip, encoding)) {
        for (const part of ready(splitter.push(text), false)) yield { part: part.partIndex, chapterIndex: part.chapterIndex, paragraphs: part.paragraphs }
      }
      for (const part of ready(splitter.finish(), true)) yield { part: part.partIndex, chapterIndex: part.chapterIndex, paragraphs: part.paragraphs }
    },
    async close() {},
  }
}

async function openMdSource(range: RangeReader): Promise<BookTextSource> {
  // The computer reads the file as UTF-8 text as it is (`readFile(…, 'utf8')`): no normalisation, the BOM kept.
  let source = ''
  for await (const text of decodeRanges(range, 0, 'utf-8', { normalise: false, ignoreBOM: true })) source += text
  const parts = planParts(mdVisibleParagraphs(source))
  source = ''
  return {
    partsTotal: () => parts.length,
    async *parts(fromPart) {
      for (const part of parts) {
        if (part.partIndex >= fromPart) yield { part: part.partIndex, chapterIndex: part.chapterIndex, paragraphs: part.paragraphs }
      }
    },
    async close() {},
  }
}
