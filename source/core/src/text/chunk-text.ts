/**
 * Pure paragraph → chunk packer for the `book_chunks` table (FTS / RAG input).
 * No I/O, so it runs anywhere (Electron worker thread, React Native, Node).
 *
 * Words are counted by THE word rule (`words/word-rule.ts`, spec 020-5): each chunk carries its `wordCount` and the
 * same count per language (`wordLangs`). A chunk never crosses a chapter or a part (`planParts`, research R9).
 */
import { countWords, type LangSpan, type WordContext, type WordDictionaries } from './words/word-rule.js'

/** A chunk closes as soon as it reaches this many words. */
export const CHUNK_TARGET_WORDS = 400
/** A chunk never grows past this many words (paragraphs/sentences are split to honour it). */
export const CHUNK_MAX_WORDS = 500
/** Guard for scripts without spaces (CJK) where a "word" is an entire paragraph. */
const CHUNK_MAX_CHARS = 4000

export interface TextParagraph {
  /** Spine index for EPUB, always 0 for single-flow formats (txt/md). */
  chapterIndex: number
  /** Char offset of the paragraph inside the chapter's normalised text. */
  offset: number
  text: string
  /** Declared languages over `text` (EPUB `lang` / `xml:lang`, PDF `/Lang`); offsets into `text`. */
  langs?: readonly LangSpan[]
  /** The part that holds this paragraph (`planParts`); a chunk never crosses a part. Default 0. */
  partIndex?: number
}

export interface TextChunk {
  chunkIndex: number
  content: string
  /** `Location.toString()`-compatible JSON (`kind: 'text-offset'`). */
  locationStart: string
  locationEnd: string
  /** Words of `content` by the word rule. */
  wordCount: number
  /** `wordCount` per language (BCP 47 primary tag or `und-<Script>`); the values add up to `wordCount`. */
  wordLangs: Record<string, number>
  partIndex: number
}

export interface ChunkOptions {
  /** The book's language (`bookLang` of the word rule). */
  bookLang?: string
  /** Word lists, when loaded (the Vietnamese / Thai rule needs them). */
  dicts?: WordDictionaries
}

/** One part of a book's text (research R9): a chapter, or a piece of it, of at most `maxChars` characters. */
export interface TextPart {
  partIndex: number
  chapterIndex: number
  paragraphs: TextParagraph[]
}

/** A part never holds more characters than this (R9); a PDF part is one page. */
export const PART_MAX_CHARS = 200_000

interface Unit {
  start: number
  end: number
  words: number
}

/** Language spans of `[start, end)` of a paragraph, re-based to that slice. */
function sliceLangs(langs: readonly LangSpan[] | undefined, start: number, end: number): LangSpan[] | undefined {
  if (!langs) return undefined
  const out: LangSpan[] = []
  for (const span of langs) {
    const s = Math.max(span.start, start)
    const e = Math.min(span.end, end)
    if (e > s) out.push({ start: s - start, end: e - start, lang: span.lang })
  }
  return out
}

function slicedParagraph(paragraph: TextParagraph, start: number, end: number): TextParagraph | null {
  const raw = paragraph.text.slice(start, end)
  const lead = raw.length - raw.trimStart().length
  const text = raw.trim()
  if (!text) return null
  const piece: TextParagraph = { chapterIndex: paragraph.chapterIndex, offset: paragraph.offset + start + lead, text }
  const langs = sliceLangs(paragraph.langs, start + lead, start + lead + text.length)
  if (langs) piece.langs = langs
  if (paragraph.partIndex !== undefined) piece.partIndex = paragraph.partIndex
  return piece
}

function paragraphWords(paragraph: TextParagraph, options: ChunkOptions): { total: number; byLang: Record<string, number> } {
  const context: WordContext = {}
  if (paragraph.langs) context.declaredLangs = paragraph.langs
  if (options.bookLang) context.bookLang = options.bookLang
  return countWords(paragraph.text, context, options.dicts)
}

/** Words for sizing a sentence-ish unit (sizing only: the stored count is always the word rule's). */
function roughWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

/**
 * Same wire shape as the bookmark locators written by migration 017:
 * `TextOffsetLocation` JSON plus `chapterIndex` (used as the coarse jump fallback).
 * `blockId` is `spine:<n>` — real per-node CFIs need a DOM and only exist in the renderer.
 */
export function textOffsetLocationJson(chapterIndex: number, offset: number): string {
  return JSON.stringify({
    kind: 'text-offset',
    offset,
    blockId: `spine:${chapterIndex}`,
    chapterIndex,
  })
}

/** Sentence-ish units of a paragraph, each one hard-split to fit CHUNK_MAX_WORDS. */
function splitOversized(text: string): Unit[] {
  const units: Unit[] = []

  for (const match of text.matchAll(/[^.!?…。！？]+[.!?…。！？]*\s*/g)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const words = roughWords(match[0])
    if (words <= CHUNK_MAX_WORDS && match[0].length <= CHUNK_MAX_CHARS) {
      units.push({ start, end, words })
      continue
    }

    // A single sentence longer than a chunk: slice by word windows, then by chars.
    const wordMatches = [...match[0].matchAll(/\S+/g)]
    if (wordMatches.length > 1) {
      for (let i = 0; i < wordMatches.length; i += CHUNK_TARGET_WORDS) {
        const first = wordMatches[i]!
        const last = wordMatches[Math.min(i + CHUNK_TARGET_WORDS, wordMatches.length) - 1]!
        const s = start + (first.index ?? 0)
        const e = start + (last.index ?? 0) + last[0].length
        units.push({ start: s, end: e, words: Math.min(CHUNK_TARGET_WORDS, wordMatches.length - i) })
      }
    } else {
      for (let s = start; s < end; s += CHUNK_MAX_CHARS) {
        units.push({ start: s, end: Math.min(s + CHUNK_MAX_CHARS, end), words: 1 })
      }
    }
  }

  return units
}

/** Break a paragraph that is too large for one chunk into ≤ target-sized paragraphs. */
function splitParagraph(paragraph: TextParagraph): TextParagraph[] {
  const pieces: TextParagraph[] = []
  let pieceStart = -1
  let pieceEnd = 0
  let pieceWords = 0

  const flush = () => {
    if (pieceStart < 0) return
    const piece = slicedParagraph(paragraph, pieceStart, pieceEnd)
    if (piece) pieces.push(piece)
    pieceStart = -1
    pieceWords = 0
  }

  for (const unit of splitOversized(paragraph.text)) {
    const tooLong = pieceStart >= 0 && unit.end - pieceStart > CHUNK_MAX_CHARS
    if (pieceStart >= 0 && (pieceWords + unit.words > CHUNK_TARGET_WORDS || tooLong)) flush()
    if (pieceStart < 0) pieceStart = unit.start
    pieceEnd = unit.end
    pieceWords += unit.words
  }
  flush()

  return pieces
}

/**
 * Pack paragraphs into ~300–500 word chunks along paragraph boundaries.
 * A chunk never crosses a chapter boundary or a part, so `chapterIndex` in its location is exact.
 */
export function* chunkParagraphs(paragraphs: Iterable<TextParagraph>, options: ChunkOptions = {}): Generator<TextChunk> {
  let chunkIndex = 0
  let parts: TextParagraph[] = []
  let words = 0
  let wordLangs: Record<string, number> = {}

  const flush = (): TextChunk | null => {
    if (parts.length === 0) return null
    const first = parts[0]!
    const last = parts[parts.length - 1]!
    const chunk: TextChunk = {
      chunkIndex: chunkIndex++,
      content: parts.map((p) => p.text).join('\n\n'),
      locationStart: textOffsetLocationJson(first.chapterIndex, first.offset),
      locationEnd: textOffsetLocationJson(last.chapterIndex, last.offset + last.text.length),
      wordCount: words,
      wordLangs,
      partIndex: first.partIndex ?? 0,
    }
    parts = []
    words = 0
    wordLangs = {}
    return chunk
  }

  for (const raw of paragraphs) {
    const text = raw.text.trim()
    if (!text) continue

    const lead = raw.text.length - raw.text.trimStart().length
    const paragraph = lead > 0 || text.length !== raw.text.length ? slicedParagraph(raw, 0, raw.text.length)! : raw
    const candidates =
      roughWords(text) > CHUNK_MAX_WORDS || text.length > CHUNK_MAX_CHARS ? splitParagraph(paragraph) : [paragraph]

    for (const candidate of candidates) {
      const counted = paragraphWords(candidate, options)
      const boundary =
        parts.length > 0 &&
        (parts[0]!.chapterIndex !== candidate.chapterIndex || (parts[0]!.partIndex ?? 0) !== (candidate.partIndex ?? 0))

      if (boundary || (parts.length > 0 && words + counted.total > CHUNK_MAX_WORDS)) {
        const chunk = flush()
        if (chunk) yield chunk
      }

      parts.push(candidate)
      words += counted.total
      for (const [lang, n] of Object.entries(counted.byLang)) wordLangs[lang] = (wordLangs[lang] ?? 0) + n

      if (words >= CHUNK_TARGET_WORDS) {
        const chunk = flush()
        if (chunk) yield chunk
      }
    }
  }

  const tail = flush()
  if (tail) yield tail
}

/** Split one paragraph larger than `maxChars` at sentence boundaries (a longer sentence is cut at `maxChars`). */
function splitForPart(paragraph: TextParagraph, maxChars: number): TextParagraph[] {
  const pieces: TextParagraph[] = []
  let start = -1
  let end = 0
  const flush = () => {
    if (start < 0) return
    const piece = slicedParagraph(paragraph, start, end)
    if (piece) pieces.push(piece)
    start = -1
  }
  for (const match of paragraph.text.matchAll(/[^.!?…。！？]+[.!?…。！？]*\s*/g)) {
    const s = match.index ?? 0
    const e = s + match[0].length
    if (start >= 0 && e - start > maxChars) flush()
    if (e - s > maxChars) {
      for (let cut = s; cut < e; cut += maxChars) {
        const piece = slicedParagraph(paragraph, cut, Math.min(cut + maxChars, e))
        if (piece) pieces.push(piece)
      }
      continue
    }
    if (start < 0) start = s
    end = e
  }
  flush()
  return pieces
}

/**
 * The parts of a book's text (research R9), numbered from `firstPartIndex`: one part per `chapterIndex`, split at
 * paragraph boundaries when it holds more than `maxChars` characters, and a single larger paragraph at sentence
 * boundaries. Each paragraph gets its `partIndex`.
 */
export function planParts(paragraphs: Iterable<TextParagraph>, maxChars = PART_MAX_CHARS, firstPartIndex = 0): TextPart[] {
  const planner = createPartPlanner(maxChars, firstPartIndex)
  const parts: TextPart[] = []
  for (const paragraph of paragraphs) parts.push(...planner.push(paragraph))
  parts.push(...planner.finish())
  return parts
}

/** `planParts` fed one paragraph at a time: the same parts, each handed out as soon as it can no longer grow. */
export interface PartPlanner {
  /** The parts this paragraph closed (none, usually). */
  push(paragraph: TextParagraph): TextPart[]
  /** The last part, if any. */
  finish(): TextPart[]
  /** Parts opened so far (closed + the one still open). */
  readonly partsOpened: number
}

/**
 * The streaming form of `planParts` (the phone reads a book one chapter / range at a time and never holds it whole,
 * research R9). Fed the same paragraphs in the same order, it yields exactly the parts `planParts` returns.
 */
export function createPartPlanner(maxChars = PART_MAX_CHARS, firstPartIndex = 0): PartPlanner {
  let opened = 0
  let current: TextPart | null = null
  let size = 0
  return {
    get partsOpened() {
      return opened
    },
    push(raw) {
      if (!raw.text.trim()) return []
      const closed: TextPart[] = []
      const pieces = raw.text.length > maxChars ? splitForPart(raw, maxChars) : [raw]
      for (const piece of pieces) {
        if (
          current &&
          (current.chapterIndex !== piece.chapterIndex || (current.paragraphs.length > 0 && size + piece.text.length > maxChars))
        ) {
          closed.push(current)
          current = null
        }
        if (!current) {
          current = { partIndex: firstPartIndex + opened, chapterIndex: piece.chapterIndex, paragraphs: [] }
          opened += 1
          size = 0
        }
        current.paragraphs.push({ ...piece, partIndex: current.partIndex })
        size += piece.text.length
      }
      return closed
    },
    finish() {
      const last = current
      current = null
      return last ? [last] : []
    },
  }
}
