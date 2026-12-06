# Contract: the read-aloud surface of every text renderer (020-6, research R15 – R19)

One type, `ReadAloudSurfaceApi` in `source/app/components/reader/renderers/readAloud.ts`, is implemented by the EPUB,
PDF, TXT and Markdown renderers and is all that the computer's `readAloudStore` and the phone's read-aloud session ever
call. Neither store knows a format.

```ts
type ReadAloudMode = 'viewport' | 'fromPosition' | 'section'

interface ReadAloudSection {
  /** The read-aloud section index (EPUB spine item, PDF page 0-based, TXT block, Markdown piece). Name kept from EPUB. */
  spineIndex: number
  /** BCP-47 language of the section (research R16 table); may be empty → the store falls back. */
  lang: string
  /** Every sentence of the section, as core `segmentSectionText` split it. */
  segments: string[]
  /** First sentence to read (mode-dependent) and the exclusive end. */
  startIndex: number
  endIndex: number
}

interface ReadAloudSurfaceApi {
  getReadAloudSegments(mode: ReadAloudMode): ReadAloudSection | null
  getReadAloudSectionAt(index: number): Promise<ReadAloudSection | null>
  getReadAloudSectionCount(): number
  nextReadAloudSection(): Promise<void>
  setReadAloudCursor(cursor: { spineIndex: number; index: number } | null): Promise<void>
  isReadAloudCursorVisible(): boolean
}
```

## Rules every renderer keeps

- **Same text both ways**: `getReadAloudSectionAt(i)` and the displayed section `i` give the same sentences, in the same
  order and the same count. Where an off-screen read can differ (PDF text content vs the rendered text layer), the
  stores' R4 guard catches it once the section is displayed.
- **`fromPosition`** starts at the first sentence that is at least partly visible; `viewport` ends at the last visible
  one; `section` is the whole section.
- **`null` / empty**:
  - `getReadAloudSegments` answers `null` when nothing is displayed;
  - `getReadAloudSectionAt` answers `null` past the last section;
  - a section that has no text, or that cannot be read, answers `segments: []`, so readers skip it instead of ending.
- **`setReadAloudCursor`**:
  - marks the sentence without changing the document: CSS Custom Highlight for EPUB / PDF / Markdown, a transient
    backdrop range for TXT;
  - brings it into view: one page turn when it is just after the view, a jump otherwise;
  - `null` clears the mark and never moves the view;
  - the page turns it makes never reach the surface's "the reader moved" reporting.
- **`isReadAloudCursorVisible`** answers `true` when there is no cursor or the view cannot tell.
- **Nothing is stored** and nothing crosses IPC: it is all in the renderer.

## Per format

| | EPUB | PDF | TXT | Markdown |
|---|---|---|---|---|
| Section | spine item | page | `readAloudBlocks` range | `splitMdSource` piece |
| Off-screen text | off-DOM `section.load()` | `page.getTextContent()`, joined like the text layer | the canonical text | mount the pieces up to it, then the live DOM |
| Mark | Custom Highlight in the section document | Custom Highlight on the page's text layer | backdrop range | Custom Highlight in the piece |
| Follow | page turn / jump (CFI) | Page view: go to page; Scroll: scroll box into view | `scrollToOffset` | scroll box into view |
| `nextReadAloudSection` | `nextSection()` | next page (Page view) / scroll to it | scroll to the next block | scroll to the next piece |
| Language | section `lang`, book `dc:language` | `/Lang`, else recognised | recognised | recognised |
