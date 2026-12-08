/**
 * The read-aloud surface of every text renderer (spec 020-6 research R15,
 * `specs/020-phone-reader-tools/020-6-read-aloud/contracts/read-aloud-surface.md`): the EPUB, PDF, TXT and Markdown
 * renderers implement it, and it is all the computer's `readAloudStore` and the phone's read-aloud session ever call —
 * neither store knows a format.
 *
 * Rules every renderer keeps:
 * - `getReadAloudSectionAt(i)` and the displayed section `i` give the same sentences (same order, same count); where an
 *   off-screen read can differ, the stores' R4 guard catches it once the section is displayed;
 * - `getReadAloudSegments` answers `null` when nothing is displayed; `getReadAloudSectionAt` `null` past the last
 *   section; a section with no text (or that cannot be read) answers `segments: []`, so readers skip it;
 * - `setReadAloudCursor` marks without changing the document and brings the sentence into view; `null` clears the mark
 *   and never moves the view; its own page turns never count as "the reader moved";
 * - `isReadAloudCursorVisible` answers true when there is no cursor or the view cannot tell;
 * - nothing is stored and nothing crosses IPC.
 */

/**
 * `viewport`: segments visible now. `fromPosition`: from the first visible segment to the end of the section.
 * `section`: the whole section.
 */
export type ReadAloudMode = 'viewport' | 'fromPosition' | 'section'

export type ReadAloudSection = {
  /**
   * The read-aloud section index (research R16): an EPUB spine item (real index, no synthetic cover), a PDF page
   * (0-based), a TXT block or a Markdown piece. The name is kept from EPUB.
   */
  spineIndex: number
  /** BCP-47 language of the section; may be empty (the stores fall back). */
  lang: string
  /** Every segment of the section; `startIndex`..`endIndex` (exclusive) is the requested span. */
  segments: string[]
  startIndex: number
  endIndex: number
}

export type ReadAloudCursor = { spineIndex: number; index: number }

export interface ReadAloudSurfaceApi {
  /** Speakable segments of the displayed section, bounded by `mode`; null when nothing is displayed. */
  getReadAloudSegments: (mode: ReadAloudMode) => ReadAloudSection | null
  /** Every segment of section `index`; null past the last section; an unreadable / empty one has `segments: []`. */
  getReadAloudSectionAt: (index: number) => Promise<ReadAloudSection | null>
  /** How many sections the book has. */
  getReadAloudSectionCount: () => number
  /** The computer's "read on": show the next section. */
  nextReadAloudSection: () => Promise<void>
  /** Mark the sentence and bring it into view; `null` clears the mark. */
  setReadAloudCursor: (cursor: ReadAloudCursor | null) => Promise<void>
  /** The marked sentence is on screen (true with no cursor, or when the view cannot tell). */
  isReadAloudCursorVisible: () => boolean
}
