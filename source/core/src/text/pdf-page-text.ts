/**
 * One PDF page's searchable text from pdf.js `getTextContent().items` (spec 020-5, research R5; moved from the Desktop
 * chunk worker so both hosts build the same text): every item's `str` in order, plus a line break after items flagged
 * `hasEOL`. Marked-content items have no `str` and are skipped. It is the text the PDF.js text layer paints, so a
 * match found in it lands on the same words in the reader.
 */
export interface PdfTextItemLike {
  str?: string
  hasEOL?: boolean
}

export function pdfPageText(items: readonly PdfTextItemLike[]): string {
  let text = ''
  for (const item of items) {
    if (typeof item.str !== 'string') continue
    text += item.str
    if (item.hasEOL) text += '\n'
  }
  return text
}
