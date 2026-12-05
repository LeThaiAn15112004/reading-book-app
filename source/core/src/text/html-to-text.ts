/** Minimal XHTML → paragraph text for EPUB spine documents (no DOM in the worker thread). */
import { parseAttributes } from '../epub/xml.js'
import type { LangSpan } from './words/word-rule.js'

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  copy: '©',
}

const BLOCK_TAGS =
  'p|div|h[1-6]|li|ul|ol|tr|table|blockquote|section|article|aside|header|footer|nav|pre|hr|figure|figcaption|dt|dd|dl|body'

function decodeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ' '
  try {
    return String.fromCodePoint(code)
  } catch {
    return ' '
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => decodeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => decodeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&amp;/gi, '&')
}

/** A paragraph of visible text with the declared language of each part (`lang` / `xml:lang`, else the book's). */
export interface LangParagraph {
  text: string
  langs: LangSpan[]
}

const BLOCK_TAG = new RegExp(`^(?:${BLOCK_TAGS})$`, 'i')
/** Elements whose content is never visible text. */
const SKIPPED_TAGS = new Set(['head', 'script', 'style', 'svg', 'math', 'template', 'noscript', 'rt', 'rp', 'title'])
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const HIDDEN_STYLE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i
const HIDDEN_ATTRIBUTE = /(?:^|\s)hidden(?=[\s/=]|$)/i
const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z][\w.:-]*)([^>]*)>/g

interface OpenElement {
  name: string
  lang: string | undefined
  hidden: boolean
}

/**
 * Visible text of an XHTML document, one entry per block-level paragraph, with language spans (spec 020-5, R5): the
 * innermost `lang` / `xml:lang` applies, else `bookLang`. Hidden content (`hidden`, inline `display:none` /
 * `visibility:hidden`), ruby annotations (`<rt>`, `<rp>`), `<head>`, scripts, styles and SVG are dropped, and attribute
 * text (`alt`, `title`) is never emitted. White space is collapsed; spans are offsets into the collapsed text.
 */
export function htmlToLangParagraphs(html: string, bookLang?: string): LangParagraph[] {
  const paragraphs: LangParagraph[] = []
  const stack: OpenElement[] = []
  let text = ''
  let langs: LangSpan[] = []

  const currentLang = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.lang) return stack[i]!.lang
    return bookLang || undefined
  }
  const hidden = () => stack.some((e) => e.hidden)
  const flush = () => {
    const trimmed = text.replace(/ $/, '')
    if (trimmed.length > 0) {
      paragraphs.push({
        text: trimmed,
        langs: langs
          .map((span) => ({ ...span, end: Math.min(span.end, trimmed.length) }))
          .filter((span) => span.end > span.start),
      })
    }
    text = ''
    langs = []
  }
  const append = (raw: string) => {
    if (hidden()) return
    const lang = currentLang()
    for (const char of decodeEntities(raw)) {
      const space = /\s/u.test(char)
      if (space && (text.length === 0 || text.endsWith(' '))) continue
      const start = text.length
      text += space ? ' ' : char
      if (!lang) continue
      const last = langs[langs.length - 1]
      if (last && last.lang === lang && last.end === start) last.end = text.length
      else langs.push({ start, end: text.length, lang })
    }
  }

  let cursor = 0
  for (const match of html.matchAll(TAG)) {
    append(html.slice(cursor, match.index))
    cursor = match.index + match[0].length
    const name = match[2]?.toLowerCase()
    if (!name) continue // comment, doctype, CDATA, processing instruction
    const local = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name
    const closing = match[1] === '/'
    const attrSource = match[3] ?? ''
    const selfClosing = attrSource.trimEnd().endsWith('/')

    if (closing) {
      const at = stack.map((e) => e.name).lastIndexOf(local)
      if (at >= 0) stack.length = at
      if (BLOCK_TAG.test(local)) flush()
      continue
    }
    if (BLOCK_TAG.test(local) || local === 'hr') flush()
    if (local === 'br') {
      append(' ')
      continue
    }
    if (VOID_TAGS.has(local) || selfClosing) continue
    const attrs = parseAttributes(attrSource)
    stack.push({
      name: local,
      lang: attrs['xml:lang'] || attrs.lang || undefined,
      hidden: SKIPPED_TAGS.has(local) || HIDDEN_ATTRIBUTE.test(attrSource.replace(/"[^"]*"|'[^']*'/g, '""')) || HIDDEN_STYLE.test(attrs.style ?? ''),
    })
  }
  append(html.slice(cursor))
  flush()
  return paragraphs
}

/** Visible text of an XHTML document, one string per block-level paragraph. */
export function htmlToParagraphs(html: string): string[] {
  return htmlToLangParagraphs(html).map((paragraph) => paragraph.text)
}
