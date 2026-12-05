import fsp from 'node:fs/promises'
import type { DocumentFormatDto } from '../ipc/api-types'
import { openEpubArchive } from '../adapters/epub.adapter'
import { epubReadingOrder, htmlToLangParagraphs, plainTextParagraphs, readEpubPackage, type TextParagraph } from '@core'
import { mdVisibleParagraphs } from '../../../components/reader/renderers/md/mdVisibleText'
import { pdfParagraphs } from './pdf-text'
import { decodeTxtBytes } from '../txt/txt-codec'

/**
 * Formats whose text we can pull out today. DOCX / DOC need a parser that is not a dependency yet
 * (G6), so they are reported as unsupported instead of failing every open. PDF uses its text layer
 * (pdf.js); scanned PDFs have none and end up with zero chunks ("no text"), not "unsupported".
 *
 * Spec 020-5 (research R5): both hosts index the SAME text — EPUB in reading order (core `epubReadingOrder`) with
 * its declared languages (`htmlToLangParagraphs`), PDF pages as the text layer builds them (core `pdfPageText`),
 * Markdown as the reader shows it (`mdVisibleParagraphs`), TXT through the reader's decoder.
 */
const CHUNKABLE_FORMATS: ReadonlySet<DocumentFormatDto> = new Set(['epub', 'txt', 'md', 'pdf'])

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

export function isChunkableFormat(format: string): format is DocumentFormatDto {
  return CHUNKABLE_FORMATS.has(format as DocumentFormatDto)
}

/** What the extractor learns about the whole book; set before the first paragraph is yielded. */
export interface BookTextMeta {
  /** The book's language: EPUB `dc:language`, PDF catalog `/Lang`. */
  bookLang?: string
}

/**
 * Split plain text on blank lines (else at every line break), tracking each paragraph's char offset — core
 * `plainTextParagraphs`, the rule the phone streams (spec 020-5, R13).
 */
function* txtParagraphs(text: string): Generator<TextParagraph> {
  const withoutBom = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text
  yield* plainTextParagraphs(withoutBom.replace(/\r\n?/g, '\n'))
}

async function* epubParagraphs(filePath: string, meta: BookTextMeta): AsyncGenerator<TextParagraph> {
  const { archive, close } = await openEpubArchive(filePath)
  try {
    const pkg = await readEpubPackage(archive)
    if (pkg.language) meta.bookLang = pkg.language
    for (const item of epubReadingOrder(pkg)) {
      const html = await archive.readText(item.path)
      if (html === null) continue // a missing entry is skipped, not fatal
      let offset = 0
      for (const paragraph of htmlToLangParagraphs(html, meta.bookLang)) {
        const out: TextParagraph = { chapterIndex: item.spineIndex, offset, text: paragraph.text }
        if (paragraph.langs.length > 0) out.langs = paragraph.langs
        yield out
        offset += paragraph.text.length + 2 // paragraphs are joined by a blank line in the chapter text
      }
    }
  } finally {
    await close()
  }
}

/** Stream a book's readable paragraphs in reading order. Throws for unsupported formats. */
export async function* extractBookParagraphs(
  filePath: string,
  format: DocumentFormatDto,
  meta: BookTextMeta = {},
): AsyncGenerator<TextParagraph> {
  switch (format) {
    case 'epub':
      yield* epubParagraphs(filePath, meta)
      return
    case 'txt':
      // The same decoder the reader opens the book with, so a chunk's `offset` is an offset into
      // the text on screen (BOM / UTF-16 / legacy encodings included). The service passes the
      // latest edited copy when the user edited the book (FR-006b).
      yield* txtParagraphs(decodeTxtBytes(await fsp.readFile(filePath)).text)
      return
    case 'md':
      yield* mdVisibleParagraphs(await fsp.readFile(filePath, 'utf8'))
      return
    case 'pdf':
      yield* pdfParagraphs(filePath, meta)
      return
    default:
      throw new Error(`Text extraction is not supported for format: ${format}`)
  }
}
